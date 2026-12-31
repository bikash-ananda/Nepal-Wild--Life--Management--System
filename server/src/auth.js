import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { addAudit } from "./db.js";
import { roleMayCall } from "./camera-access.js";

// Public WLMS accounts expose least-privilege roles. Legacy operational roles remain
// accepted internally so existing permissions can be preserved during migration.
export const allowedRoles = new Set(["super_admin", "researcher", "farmer", "user", "camera_owner"]);
const legacyRoleFor = (role) => {
  if (role === "super_admin" || role === "admin") return "admin";
  if (role === "researcher") return "researcher";
  if (role === "farmer") return "farmer";
  if (role === "user") return "user";
  if (role === "camera_owner") return "camera_owner";
  return null;
};
const publicRoleFor = (role) => {
  if (role === "admin" || role === "super_admin") return "super_admin";
  if (role === "researcher" || role === "reviewer") return "researcher";
  if (role === "farmer") return "farmer";
  if (role === "camera_owner") return "camera_owner";
  return "user";
};

export function emailVerificationTokenHash(token) {
  return createHash("sha256").update(String(token || "")).digest("hex");
}

export function publicUser(row) {
  return {
    id: String(row.id), email: row.email, full_name: row.full_name, role: publicRoleFor(row.role),
    status: row.status, site_ids: row.site_ids || [], created_at: row.created_at,
    updated_at: row.updated_at, last_login_at: row.last_login_at,
    email_verified_at: row.email_verified_at || null,
  };
}

export async function requireAuth(request, reply) {
  const token = request.cookies?.nws_session;
  if (!token) return reply.code(401).send({ error: "Authentication required" });
  let claims;
  try {
    claims = request.server.jwt.verify(token);
  } catch {
    reply.clearCookie("nws_session", { path: "/" });
    return reply.code(401).send({ error: "Session expired" });
  }
  const result = await request.server.pg.query(
    "SELECT id, email, full_name, role, status, site_ids, session_version, email_verified_at, created_at, updated_at, last_login_at FROM app_users WHERE id = $1",
    [claims.sub]
  );
  const row = result.rows[0];
  if (!row || row.status !== "active" || Number(claims.sv || 0) !== Number(row.session_version || 0)) {
    reply.clearCookie("nws_session", { path: "/" });
    return reply.code(401).send({ error: "Account is not active" });
  }
  if (!roleMayCall(row.role, request.method, request.routeOptions?.url)) {
    return reply.code(403).send({ error: "This account can only use the camera app." });
  }
  request.user = { ...publicUser(row), role: row.role };
}

export function checkOrigin(request, reply) {
  const origin = request.headers.origin;
  const allowlist = request.server.allowedOrigins;
  if (origin && !allowlist.has(origin)) {
    reply.code(403).send({ error: "Request origin is not allowed" });
    return false;
  }
  return true;
}

function setSessionCookie(app, reply, user) {
  // Owners use an installed app and should not have to sign in every day.
  const owner = user.role === "camera_owner";
  const token = app.jwt.sign({ sub: String(user.id), role: user.role, sv: Number(user.session_version || 0) }, {
    expiresIn: owner ? "30d" : process.env.SESSION_TTL || "12h",
  });
  reply.setCookie("nws_session", token, {
    path: "/", httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "strict", maxAge: owner ? 30 * 24 * 60 * 60 : 12 * 60 * 60,
  });
}

/** Returns a one-time link path. Any earlier unused link for this account stops working. */
export async function createInvite(pool, userId, actorId) {
  const token = randomBytes(32).toString("hex");
  await pool.query("UPDATE password_reset_tokens SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL", [userId]);
  await pool.query(
    "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '7 days')",
    [createHash("sha256").update(token).digest("hex"), userId]
  );
  await addAudit(actorId, "user.invite", "User", String(userId));
  // The fragment is never sent to the server, so the token stays out of access logs.
  return `/my-camera/invite#${token}`;
}

export async function createUser(pool, payload, actorId = null, status = "active", { invited = false } = {}) {
  const email = String(payload.email || "").trim().toLowerCase();
  // Invited people choose their own password, so nobody knows this one.
  const password = invited ? randomBytes(32).toString("hex") : String(payload.password || "");
  const fullName = String(payload.full_name || payload.name || "").trim();
  const requestedRole = String(payload.role || "user");
  // Email-verified self-registration may request only Farmer/User or Researcher.
  // Privileged Super Admin accounts are created by the bootstrap or an admin.
  const role = status === "pending"
    ? (requestedRole === "researcher" ? "researcher" : requestedRole === "farmer" ? "farmer" : requestedRole === "user" ? "user" : null)
    : legacyRoleFor(requestedRole);
  if (!email.includes("@")) throw Object.assign(new Error("Enter a valid email address."), { statusCode: 400 });
  if (password.length < 12) throw Object.assign(new Error("Password must be at least 12 characters."), { statusCode: 400 });
  if (!role || !allowedRoles.has(requestedRole) || (status === "pending" && !["farmer", "user", "researcher"].includes(requestedRole))) throw Object.assign(new Error("Self-registration is available only for Farmer and Researcher accounts."), { statusCode: 400 });
  const passwordHash = await bcrypt.hash(password, 12);
  const siteIds = await validateSiteIds(pool, payload.site_ids);
  const result = await pool.query(
    "INSERT INTO app_users (email, password_hash, full_name, role, status, site_ids) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, email, full_name, role, status, site_ids, created_at, updated_at",
    [email, passwordHash, fullName, role, status, siteIds]
  );
  await addAudit(actorId, "user.create", "User", String(result.rows[0].id), { role, status });
  return publicUser(result.rows[0]);
}

async function validateSiteIds(pool, value) {
  const siteIds = Array.isArray(value) ? [...new Set(value.map(String))] : [];
  if (!siteIds.length) return siteIds;
  const result = await pool.query(
    "SELECT id FROM app_records WHERE entity = 'Site' AND id = ANY($1::text[])", [siteIds]
  );
  if (result.rowCount !== siteIds.length) {
    throw Object.assign(new Error("One or more selected sites no longer exist."), { statusCode: 400 });
  }
  return siteIds;
}

export async function seedAdmin(app, pool) {
  const primaryEmail = String(process.env.PRIMARY_SUPER_ADMIN_EMAIL || "bikashengineering100@gmail.com").trim().toLowerCase();
  const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || primaryEmail).trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || "";
  if (!email) return;

  // The configured primary account is promoted in place, preserving its password
  // and data. This also repairs an older account that was previously created as User.
  const existing = await pool.query("SELECT id, role, status FROM app_users WHERE email = $1", [email]);
  if (existing.rowCount) {
    if (existing.rows[0].role !== "admin" || existing.rows[0].status !== "active") {
      await pool.query(
        "UPDATE app_users SET role = 'admin', status = 'active', session_version = session_version + 1, updated_at = now() WHERE id = $1",
        [existing.rows[0].id]
      );
      await addAudit(null, "user.primary_super_admin_promoted", "User", String(existing.rows[0].id), { email });
      app.log.info("Promoted the configured primary WLMS Super Admin account.");
    }
    return;
  }

  if (!password) {
    app.log.warn("Primary Super Admin account does not exist and BOOTSTRAP_ADMIN_PASSWORD is not configured.");
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    "INSERT INTO app_users (email, password_hash, full_name, role, status) VALUES ($1, $2, $3, 'admin', 'active')",
    [email, passwordHash, process.env.BOOTSTRAP_ADMIN_NAME || "WLMS Primary Super Admin"]
  );
  app.log.info("Created the primary WLMS Super Admin account from deployment environment.");
}

function verificationMailConfig() {
  const host = String(process.env.SMTP_HOST || "").trim();
  const from = String(process.env.SMTP_FROM || process.env.SMTP_USER || "").trim();
  const appOrigin = String(process.env.APP_ORIGIN || "").split(",")[0].trim();
  if (!host || !from || !appOrigin) {
    throw Object.assign(new Error("Email verification is not configured. Ask a WLMS administrator to configure the existing SMTP settings."), { statusCode: 503 });
  }
  let origin;
  try {
    origin = new URL(appOrigin);
  } catch {
    throw Object.assign(new Error("Email verification is not configured correctly."), { statusCode: 503 });
  }
  if (process.env.NODE_ENV === "production" && origin.protocol !== "https:") {
    throw Object.assign(new Error("Email verification requires the HTTPS application address."), { statusCode: 503 });
  }
  return {
    origin: origin.origin,
    from,
    transport: nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || "" } : undefined,
    }),
  };
}

async function issueEmailVerification(pool, user, mailConfig) {
  const token = randomBytes(32).toString("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM app_users WHERE id = $1 FOR UPDATE", [user.id]);
    await client.query(
      "UPDATE email_verification_tokens SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL",
      [user.id]
    );
    await client.query(
      "INSERT INTO email_verification_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '24 hours')",
      [emailVerificationTokenHash(token), user.id]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  const link = `${mailConfig.origin}/verify-email?token=${encodeURIComponent(token)}`;
  await mailConfig.transport.sendMail({
    from: mailConfig.from,
    to: user.email,
    subject: "Verify your WLMS email / WLMS इमेल प्रमाणित गर्नुहोस्",
    text: [
      "Please verify your email address to activate your WLMS account. This link expires in 24 hours:",
      link,
      "",
      "आफ्नो WLMS खाता सक्रिय गर्न इमेल ठेगाना प्रमाणित गर्नुहोस्। यो लिंक २४ घण्टामा समाप्त हुनेछ:",
      link,
      "",
      "If you did not request this account, ignore this message.",
      "तपाईंले खाता अनुरोध गर्नुभएको होइन भने यो सन्देश बेवास्ता गर्नुहोस्।",
    ].join("\n"),
  });
}

export async function verifyEmailToken(pool, token, audit = addAudit) {
  const suppliedToken = String(token || "");
  if (!/^[a-f0-9]{64}$/i.test(suppliedToken)) return null;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT t.user_id, u.email, u.role, u.status
       FROM email_verification_tokens t
       JOIN app_users u ON u.id = t.user_id
       WHERE t.token_hash = $1 AND t.consumed_at IS NULL AND t.expires_at > now()
       FOR UPDATE OF t, u`,
      [emailVerificationTokenHash(suppliedToken)]
    );
    const row = found.rows[0];
    if (!row || row.status === "disabled") {
      await client.query("ROLLBACK");
      return null;
    }
    await client.query("UPDATE email_verification_tokens SET consumed_at = now() WHERE token_hash = $1", [emailVerificationTokenHash(suppliedToken)]);
    await client.query(
      "UPDATE app_users SET email_verified_at = COALESCE(email_verified_at, now()), status = 'active', updated_at = now() WHERE id = $1",
      [row.user_id]
    );
    await client.query("COMMIT");
    await audit(row.user_id, "auth.email_verified", "User", String(row.user_id), { role: row.role });
    return { email: row.email, role: publicRoleFor(row.role) };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export function registerAuthRoutes(app, pool) {
  app.post("/api/auth/login", { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const email = String(request.body?.email || "").trim().toLowerCase();
    const password = String(request.body?.password || "");
    const result = await pool.query(
      "SELECT id, email, password_hash, full_name, role, status, site_ids, session_version, email_verified_at, created_at, updated_at FROM app_users WHERE email = $1",
      [email]
    );
    const row = result.rows[0];
    if (!row || row.status !== "active" || !(await bcrypt.compare(password, row.password_hash))) {
      return reply.code(401).send({ error: "Email or password is incorrect." });
    }
    await pool.query("UPDATE app_users SET last_login_at = now(), updated_at = now() WHERE id = $1", [row.id]);
    setSessionCookie(app, reply, row);
    await addAudit(row.id, "auth.login");
    return { user: publicUser(row) };
  });

  app.get("/api/auth/me", { preHandler: requireAuth }, async (request) => ({ user: publicUser(request.user) }));

  app.post("/api/auth/logout", { preHandler: requireAuth }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    await addAudit(request.user.id, "auth.logout");
    reply.clearCookie("nws_session", { path: "/" });
    return { success: true };
  });

  app.post("/api/auth/register", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    if (process.env.ALLOW_SELF_REGISTRATION === "false") {
      return reply.code(403).send({ error: "Registration is closed. Ask an administrator to create your account." });
    }
    const requestedRole = String(request.body?.role || "user");
    if (!["farmer", "user", "researcher"].includes(requestedRole)) {
      return reply.code(400).send({ error: "Choose Farmer or Researcher. Super Admin accounts can only be created by an existing administrator." });
    }
    let mailConfig;
    try {
      mailConfig = verificationMailConfig();
    } catch (error) {
      return reply.code(error.statusCode || 503).send({ error: error.message });
    }
    const email = String(request.body?.email || "").trim().toLowerCase();
    const role = legacyRoleFor(requestedRole);
    const existing = await pool.query("SELECT id, email, role, status, email_verified_at FROM app_users WHERE email = $1", [email]);
    let user = existing.rows[0] || null;
    if (!user) {
      try {
        user = await createUser(pool, { ...(request.body || {}), role: requestedRole }, null, "pending");
      } catch (error) {
        if (error.code !== "23505") throw error;
        return reply.code(202).send({ verification_required: true });
      }
    }
    if (user.status === "pending" && !user.email_verified_at && user.role === role) {
      try {
        await issueEmailVerification(pool, user, mailConfig);
      } catch (error) {
        request.log.error({ code: error.code || "smtp_error" }, "WLMS account verification email could not be sent");
        return reply.code(503).send({ error: "The account is saved but the verification email could not be sent. Use Resend verification or contact a WLMS administrator." });
      }
    }
    return reply.code(202).send({ verification_required: true });
  });

  app.post("/api/auth/verify-email", {
    config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const result = await verifyEmailToken(pool, request.body?.token);
    if (!result) return reply.code(400).send({ error: "This verification link is invalid or expired. Request a new one." });
    return { verified: true, role: result.role };
  });

  app.post("/api/auth/resend-verification", {
    config: { rateLimit: { max: 3, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const email = String(request.body?.email || "").trim().toLowerCase();
    if (!email) return reply.code(400).send({ error: "Enter the email address used for registration." });
    let mailConfig;
    try {
      mailConfig = verificationMailConfig();
    } catch (error) {
      return reply.code(error.statusCode || 503).send({ error: error.message });
    }
    const result = await pool.query(
      "SELECT id, email, role, status, email_verified_at FROM app_users WHERE email = $1",
      [email]
    );
    const user = result.rows[0];
    if (user && user.status === "pending" && !user.email_verified_at && ["farmer", "user", "researcher"].includes(user.role)) {
      try {
        await issueEmailVerification(pool, user, mailConfig);
      } catch (error) {
        request.log.error({ code: error.code || "smtp_error" }, "WLMS account verification email could not be resent");
        return reply.code(503).send({ error: "The verification email could not be sent. Try again later or contact a WLMS administrator." });
      }
    }
    return { success: true };
  });

  app.post("/api/auth/request-password-reset", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const email = String(request.body?.email || "").trim().toLowerCase();
    const result = await pool.query("SELECT id FROM app_users WHERE email = $1 AND status = 'active'", [email]);
    if (result.rowCount && process.env.SMTP_HOST) {
      const token = randomBytes(32).toString("hex");
      const hash = createHash("sha256").update(token).digest("hex");
      await pool.query(
        "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '30 minutes')",
        [hash, result.rows[0].id]
      );
      const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "true",
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || "" } : undefined,
      });
      const link = (process.env.APP_ORIGIN || "http://localhost:5173").split(",")[0].trim() + "/reset-password?token=" + token;
      await transport.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: email, subject: "Reset your Nepal Wildlife Management System password",
        text: "Use this link within 30 minutes to reset your password: " + link,
      });
    }
    return reply.code(202).send({ success: true });
  });

  app.post("/api/auth/reset-password", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const token = String(request.body?.resetToken || request.body?.token || "");
    const password = String(request.body?.newPassword || "");
    if (password.length < 12) return reply.code(400).send({ error: "Password must be at least 12 characters." });
    const hash = createHash("sha256").update(token).digest("hex");
    const found = await pool.query(
      "SELECT user_id FROM password_reset_tokens WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now()",
      [hash]
    );
    if (!found.rowCount) return reply.code(400).send({ error: "This reset link is invalid or expired." });
    const passwordHash = await bcrypt.hash(password, 12);
    await pool.query("UPDATE app_users SET password_hash = $2, session_version = session_version + 1, updated_at = now() WHERE id = $1", [found.rows[0].user_id, passwordHash]);
    await pool.query("UPDATE password_reset_tokens SET consumed_at = now() WHERE token_hash = $1", [hash]);
    await addAudit(found.rows[0].user_id, "auth.password_reset");
    return { success: true };
  });

  app.post("/api/auth/accept-invite", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } } }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const password = String(request.body?.password || "");
    if (password.length < 12) return reply.code(400).send({ error: "Password must be at least 12 characters." });
    const hash = createHash("sha256").update(String(request.body?.token || "")).digest("hex");
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      `WITH used AS (
         UPDATE password_reset_tokens t SET consumed_at=now() FROM app_users u
         WHERE t.token_hash=$1 AND t.consumed_at IS NULL AND t.expires_at > now()
           AND u.id=t.user_id AND u.role='camera_owner' AND u.status='active'
         RETURNING t.user_id
       )
       UPDATE app_users SET password_hash=$2, session_version=session_version+1, last_login_at=now(), updated_at=now()
       WHERE id=(SELECT user_id FROM used) RETURNING *`,
      [hash, passwordHash]
    );
    if (!result.rowCount) return reply.code(400).send({ error: "This invite link is invalid or expired. Ask for a new one." });
    setSessionCookie(app, reply, result.rows[0]);
    await addAudit(result.rows[0].id, "auth.accept_invite");
    return { user: publicUser(result.rows[0]) };
  });

  app.get("/api/admin/users", { preHandler: requireAuth }, async (request, reply) => {
    if (request.user.role !== "admin") return reply.code(403).send({ error: "Administrator access required." });
    const result = await pool.query("SELECT id, email, full_name, role, status, site_ids, email_verified_at, created_at, updated_at, last_login_at FROM app_users ORDER BY created_at DESC");
    return result.rows.map(publicUser);
  });

  app.post("/api/admin/users", { preHandler: requireAuth }, async (request, reply) => {
    if (request.user.role !== "admin") return reply.code(403).send({ error: "Administrator access required." });
    if (!checkOrigin(request, reply)) return;
    const user = await createUser(pool, request.body || {}, request.user.id, request.body?.status === "pending" ? "pending" : "active");
    return reply.code(201).send(user);
  });

  app.patch("/api/admin/users/:id", { preHandler: requireAuth }, async (request, reply) => {
    if (request.user.role !== "admin") return reply.code(403).send({ error: "Administrator access required." });
    if (!checkOrigin(request, reply)) return;
    const body = request.body || {};
    if (String(request.params.id) === String(request.user.id) &&
      (body.status === "disabled" || (body.role && !["super_admin", "admin"].includes(body.role)))) {
      return reply.code(400).send({ error: "You cannot disable or demote your own administrator account." });
    }
    const fields = [];
    const values = [];
    const requestedRole = body.role == null ? null : String(body.role);
    const storedRole = requestedRole ? legacyRoleFor(requestedRole) : null;
    if (requestedRole && storedRole && allowedRoles.has(requestedRole)) {
      values.push(storedRole); fields.push("role = $" + values.length);
    }
    if (body.status && ["active", "pending", "disabled"].includes(String(body.status))) {
      values.push(String(body.status)); fields.push("status = $" + values.length);
    }
    if (Array.isArray(body.site_ids)) {
      values.push(await validateSiteIds(pool, body.site_ids)); fields.push("site_ids = $" + values.length);
    }
    if (!fields.length) return reply.code(400).send({ error: "No supported user fields were provided." });
    values.push(request.params.id);
    const client = await pool.connect();
    let result;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(716301)");
      const current = await client.query("SELECT id, email, role, status FROM app_users WHERE id = $1 FOR UPDATE", [request.params.id]);
      if (!current.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "User not found." });
      }
      const nextRole = requestedRole && storedRole && allowedRoles.has(requestedRole) ? storedRole : current.rows[0].role;
      const nextStatus = body.status && ["active", "pending", "disabled"].includes(String(body.status)) ? String(body.status) : current.rows[0].status;
      const primaryEmail = String(process.env.PRIMARY_SUPER_ADMIN_EMAIL || "bikashengineering100@gmail.com").trim().toLowerCase();
      if (String(current.rows[0].email).toLowerCase() === primaryEmail && (nextRole !== "admin" || nextStatus !== "active")) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The primary WLMS Super Admin account cannot be demoted or disabled." });
      }
      if (current.rows[0].role === "admin" && current.rows[0].status === "active" &&
        (nextRole !== "admin" || nextStatus !== "active")) {
        const admins = await client.query("SELECT count(*)::int AS count FROM app_users WHERE role = 'admin' AND status = 'active' AND id <> $1", [request.params.id]);
        if (admins.rows[0].count < 1) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "At least one active administrator account must remain." });
        }
      }
      result = await client.query(
        "UPDATE app_users SET " + fields.join(", ") + ", updated_at = now() WHERE id = $" + values.length +
        " RETURNING id, email, full_name, role, status, site_ids, created_at, updated_at, last_login_at", values
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await addAudit(request.user.id, "user.update", "User", request.params.id, body);
    return publicUser(result.rows[0]);
  });
}

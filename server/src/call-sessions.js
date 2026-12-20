import { createHash, randomBytes } from "node:crypto";

const OPERATOR_ROLES = new Set(["admin", "field_officer"]);
const TOPICS = new Set(["wildlife_sighting", "crop_or_livestock_damage", "safety_guidance", "other"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeCallTopic(value) {
  const topic = String(value || "").trim();
  return TOPICS.has(topic) ? topic : "other";
}

export function isTerminalCallStatus(status) {
  return ["ended", "missed", "failed", "expired"].includes(String(status));
}

function tokenHash(token) {
  return createHash("sha256").update(String(token || "")).digest("hex");
}

export function wlmsCallMediaPaths(callId) {
  const id = String(callId || "").toLowerCase();
  if (!UUID_RE.test(id)) return null;
  const prefix = `wlms-call-${id}`;
  return { caller: `${prefix}-caller`, operator: `${prefix}-operator` };
}

export function callMediaTicketTtl(expiresAt, nowMs = Date.now()) {
  const expiry = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiry) || expiry <= nowMs) return 0;
  return Math.min(45 * 60, Math.max(1, Math.floor((expiry - nowMs) / 1000)));
}

export function authorizeCallMediaRequest({ claims, action, protocol, path, call, nowMs = Date.now() }) {
  if (!claims || claims.purpose !== "wlms_app_call_media" || protocol !== "webrtc") return false;
  if (!call || String(call.status) !== "connected") return false;
  const expiry = new Date(call.expires_at).getTime();
  if (!Number.isFinite(expiry) || expiry <= nowMs) return false;

  const paths = wlmsCallMediaPaths(call.id);
  if (!paths || String(claims.call_id) !== String(call.id)) return false;
  if (claims.role === "caller") {
    if (String(claims.sub) !== String(call.id)) return false;
    if (action === "publish") return String(path) === paths.caller;
    if (action === "read") return String(path) === paths.operator;
    return false;
  }
  if (claims.role === "operator") {
    if (!claims.sub || String(claims.sub) !== String(call.operator_user_id || "")) return false;
    if (action === "publish") return String(path) === paths.operator;
    if (action === "read") return String(path) === paths.caller;
  }
  return false;
}

function publicCall(row) {
  return {
    id: String(row.id),
    status: row.status,
    topic: row.topic,
    language: row.language,
    created_at: row.created_at,
    expires_at: row.expires_at,
    operator_user_id: row.operator_user_id ? String(row.operator_user_id) : null,
  };
}

function validCallId(request, reply) {
  if (!UUID_RE.test(String(request.params?.id || ""))) {
    reply.code(404).send({ error: "This WLMS call is not available." });
    return false;
  }
  return true;
}

export function registerCallRoutes(app, pool, requireAuth, checkOrigin) {
  async function loadCall(callId) {
    const result = await pool.query(
      `SELECT id, caller_token_hash, status, topic, language, operator_user_id, created_at, expires_at
       FROM app_call_sessions WHERE id = $1 AND expires_at > now()`,
      [callId]
    );
    return result.rows[0] || null;
  }

  async function endCall(callId, reason, actorId = null) {
    const safeReason = String(reason || "ended").slice(0, 40);
    const result = await pool.query(
      `UPDATE app_call_sessions
       SET status = 'ended', ended_at = now(), updated_at = now(), end_reason = $2
       WHERE id = $1 AND status IN ('assistant', 'waiting_staff', 'connected')
       RETURNING id`,
      [callId, safeReason]
    );
    if (result.rowCount) {
      await pool.query(
        "INSERT INTO audit_events (actor_id, action, entity, record_id, metadata) VALUES ($1, 'call.ended', 'AppCall', $2, $3::jsonb)",
        [actorId, String(callId), JSON.stringify({ reason: safeReason })]
      );
    }
    return result.rowCount > 0;
  }

  function mediaTicket(request, reply, role, call) {
    const paths = wlmsCallMediaPaths(call.id);
    const expiresIn = callMediaTicketTtl(call.expires_at);
    if (!paths || expiresIn < 1) {
      return reply.code(410).send({ error: "This WLMS call has expired." });
    }
    const subject = role === "operator" ? String(request.user.id) : String(call.id);
    const token = request.server.jwt.sign({
      sub: subject,
      purpose: "wlms_app_call_media",
      call_id: String(call.id),
      role,
    }, { expiresIn });
    const publishPath = role === "caller" ? paths.caller : paths.operator;
    const readPath = role === "caller" ? paths.operator : paths.caller;
    reply.header("Cache-Control", "no-store");
    return {
      publish_url: `/media/${publishPath}/whip`,
      read_url: `/media/${readPath}/whep`,
      token,
      expires_in: expiresIn,
      audio_only: true,
    };
  }

  app.post("/api/public/calls", {
    config: { rateLimit: { max: 3, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const callerToken = randomBytes(32).toString("base64url");
    const language = ["ne", "en"].includes(String(request.body?.language || "ne")) ? String(request.body?.language || "ne") : "ne";
    const result = await pool.query(
      `INSERT INTO app_call_sessions (caller_token_hash, status, topic, language, expires_at)
       VALUES ($1, 'assistant', 'other', $2, now() + interval '45 minutes')
       RETURNING id, status, topic, language, created_at, expires_at`,
      [tokenHash(callerToken), language]
    );
    await pool.query(
      "INSERT INTO audit_events (action, entity, record_id, metadata) VALUES ('call.created', 'AppCall', $1, $2::jsonb)",
      [String(result.rows[0].id), JSON.stringify({ language })]
    );
    return reply.code(201).send({ call: publicCall(result.rows[0]), caller_token: callerToken });
  });

  app.post("/api/public/calls/:id/request-staff", {
    config: { rateLimit: { max: 3, timeWindow: "15 minutes" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    const token = String(request.body?.caller_token || "");
    const topic = normalizeCallTopic(request.body?.topic);
    const result = await pool.query(
      `UPDATE app_call_sessions
       SET status = 'waiting_staff', topic = $3, updated_at = now()
       WHERE id = $1 AND caller_token_hash = $2 AND status = 'assistant' AND expires_at > now()
       RETURNING id, status, topic, language, created_at, expires_at`,
      [request.params.id, tokenHash(token), topic]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This WLMS call is no longer available." });
    await pool.query(
      "INSERT INTO audit_events (action, entity, record_id, metadata) VALUES ('call.staff_requested', 'AppCall', $1, $2::jsonb)",
      [String(result.rows[0].id), JSON.stringify({ topic })]
    );
    return { call: publicCall(result.rows[0]) };
  });

  app.post("/api/public/calls/:id/status", {
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    if (!validCallId(request, reply)) return;
    const token = String(request.body?.caller_token || "");
    const result = await pool.query(
      `UPDATE app_call_sessions SET caller_heartbeat_at = now()
       WHERE id = $1 AND caller_token_hash = $2 AND expires_at > now()
       RETURNING id, status, topic, language, created_at, expires_at, operator_user_id`,
      [request.params.id, tokenHash(token)]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This WLMS call is no longer available." });
    return { call: publicCall(result.rows[0]) };
  });

  app.post("/api/public/calls/:id/media-ticket", {
    config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    const result = await pool.query(
      `SELECT id, caller_token_hash, status, expires_at
       FROM app_call_sessions
       WHERE id = $1 AND status = 'connected' AND expires_at > now()`,
      [request.params.id]
    );
    const call = result.rows[0];
    if (!call || tokenHash(request.body?.caller_token) !== call.caller_token_hash) {
      return reply.code(404).send({ error: "This WLMS call is no longer available." });
    }
    return mediaTicket(request, reply, "caller", call);
  });

  app.post("/api/public/calls/:id/end", async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    const token = String(request.body?.caller_token || "");
    const row = await pool.query(
      "SELECT id FROM app_call_sessions WHERE id = $1 AND caller_token_hash = $2",
      [request.params.id, tokenHash(token)]
    );
    if (!row.rowCount) return reply.code(404).send({ error: "This WLMS call is no longer available." });
    await endCall(request.params.id, "caller_hangup");
    return { ended: true };
  });

  app.get("/api/admin/calls", { preHandler: requireAuth }, async (request, reply) => {
    if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    const result = await pool.query(
      `SELECT id, status, topic, language, created_at, expires_at
       FROM app_call_sessions
       WHERE status IN ('waiting_staff', 'connected') AND expires_at > now()
       ORDER BY created_at ASC LIMIT 30`
    );
    return { calls: result.rows.map(publicCall) };
  });

  app.post("/api/admin/calls/:id/accept", { preHandler: requireAuth }, async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    const result = await pool.query(
      `UPDATE app_call_sessions
       SET status = 'connected', operator_user_id = $2, accepted_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'waiting_staff' AND expires_at > now()
       RETURNING id, status, topic, language, created_at, expires_at, operator_user_id`,
      [request.params.id, request.user.id]
    );
    if (!result.rowCount) return reply.code(409).send({ error: "This call was answered by another operator or has expired." });
    await pool.query(
      "INSERT INTO audit_events (actor_id, action, entity, record_id, metadata) VALUES ($1, 'call.accepted', 'AppCall', $2, '{}'::jsonb)",
      [request.user.id, String(result.rows[0].id)]
    );
    return { call: publicCall(result.rows[0]) };
  });

  app.post("/api/admin/calls/:id/status", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    if (!validCallId(request, reply)) return;
    if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    const result = await pool.query(
      `UPDATE app_call_sessions SET operator_heartbeat_at = now()
       WHERE id = $1 AND operator_user_id = $2 AND status = 'connected' AND expires_at > now()
       RETURNING id, status, topic, language, created_at, expires_at, operator_user_id`,
      [request.params.id, request.user.id]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This WLMS call is no longer available." });
    return { call: publicCall(result.rows[0]) };
  });

  app.post("/api/admin/calls/:id/media-ticket", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    const result = await pool.query(
      `SELECT id, status, operator_user_id, expires_at
       FROM app_call_sessions
       WHERE id = $1 AND operator_user_id = $2 AND status = 'connected' AND expires_at > now()`,
      [request.params.id, request.user.id]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This WLMS call is not assigned to your account." });
    return mediaTicket(request, reply, "operator", result.rows[0]);
  });

  app.post("/api/admin/calls/:id/end", { preHandler: requireAuth }, async (request, reply) => {
    if (!checkOrigin(request, reply) || !validCallId(request, reply)) return;
    if (!OPERATOR_ROLES.has(request.user.role)) return reply.code(403).send({ error: "WLMS call operator access is required." });
    const result = await pool.query(
      "SELECT id FROM app_call_sessions WHERE id = $1 AND operator_user_id = $2 AND status = 'connected'",
      [request.params.id, request.user.id]
    );
    if (!result.rowCount) return reply.code(404).send({ error: "This call is not assigned to your account." });
    await endCall(request.params.id, "operator_hangup", request.user.id);
    return { ended: true };
  });

  const expiryTimer = setInterval(() => {
    void Promise.all([
      pool.query("UPDATE app_call_sessions SET status = 'waiting_staff', operator_user_id = NULL, accepted_at = NULL, operator_heartbeat_at = NULL, updated_at = now() WHERE status = 'connected' AND expires_at > now() AND COALESCE(operator_heartbeat_at, accepted_at, updated_at) < now() - interval '60 seconds'"),
      pool.query("UPDATE app_call_sessions SET status = 'ended', ended_at = now(), updated_at = now(), end_reason = 'caller_disconnected' WHERE status IN ('waiting_staff', 'connected') AND expires_at > now() AND COALESCE(caller_heartbeat_at, updated_at) < now() - interval '90 seconds'"),
      pool.query("UPDATE app_call_sessions SET status = $expired$, ended_at = COALESCE(ended_at, now()), updated_at = now(), end_reason = $ttl_expired$ WHERE status IN ($assistant$, $waiting_staff$, $connected$) AND expires_at <= now()"),
    ])
      .catch((error) => app.log.warn({ err: error }, "Could not expire old WLMS call sessions"));
  }, 15 * 1000);
  expiryTimer.unref?.();
  app.addHook("onClose", async () => clearInterval(expiryTimer));
}

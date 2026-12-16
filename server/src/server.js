import Fastify from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import nodemailer from "nodemailer";
import { addAudit, migrate, pool } from "./db.js";
import { checkOrigin, registerAuthRoutes, requireAuth, seedAdmin } from "./auth.js";
import { registerFunctionRoutes } from "./functions.js";
import { registerMediaRoutes } from "./media.js";
import { processPushOutbox, registerNotificationRoutes } from "./notifications.js";
import { registerRecordRoutes } from "./records.js";
import { registerCameraRoutes, startCameraEngine } from "./cameras.js";
import { registerAiRoutes } from "./ai.js";
import { registerPublicRoutes } from "./public.js";
import { registerAlertSubscriptionRoutes } from "./alert-subscriptions.js";
import { registerWhatsAppAgentRoutes } from "./whatsapp-agent.js";
import { registerResearchRoutes } from "./research.js";
import { listAgents, routeAgentRequest } from "./agents.js";

const production = process.env.NODE_ENV === "production";
const jwtSecret = process.env.JWT_SECRET || (!production ? "local-development-secret-change-before-deploy" : "");
if (production && (!jwtSecret || jwtSecret.length < 48)) {
  throw new Error("JWT_SECRET must be at least 48 characters in production.");
}
if (production && !process.env.PGPASSWORD) {
  throw new Error("PGPASSWORD must be set in production.");
}
if (production && Buffer.from(String(process.env.CAMERA_ENCRYPTION_KEY || "").trim(), "base64").length !== 32) {
  throw new Error("CAMERA_ENCRYPTION_KEY must be a base64-encoded 32-byte key in production.");
}
if (production && (!process.env.MEDIAMTX_API_USER || String(process.env.MEDIAMTX_API_PASSWORD || "").length < 32)) {
  throw new Error("MEDIAMTX_API_USER and a MEDIAMTX_API_PASSWORD of at least 32 characters are required in production.");
}

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL || (production ? "info" : "debug"), redact: ["req.headers.cookie", "req.headers.authorization", "req.headers.x-camera-webhook-token", "req.body.password", "req.body.connection.password", "req.body.token"] },
  trustProxy: true,
  bodyLimit: 2 * 1024 * 1024,
});
app.decorate("pg", pool);
const origins = (process.env.APP_ORIGIN || "http://localhost:5173")
  .split(",").map((origin) => origin.trim()).filter(Boolean);
if (!production) origins.push("http://127.0.0.1:5173", "http://localhost:4173");
app.decorate("allowedOrigins", new Set(origins));

await app.register(cookie);
await app.register(cors, {
  credentials: true,
  origin(origin, callback) {
    if (!origin || app.allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error("Request origin is not allowed."), false);
  },
});
await app.register(helmet, { contentSecurityPolicy: false });
await app.register(jwt, { secret: jwtSecret });
await app.register(rateLimit, { max: 180, timeWindow: "1 minute" });
await app.register(websocket, { options: { maxPayload: 64 * 1024, perMessageDeflate: false } });
await app.register(multipart, {
  limits: { fileSize: Number(process.env.MAX_UPLOAD_BYTES || 20 * 1024 * 1024), files: 1, fields: 12 },
});

app.setErrorHandler((error, request, reply) => {
  if (error.statusCode === 413 || error.code === "FST_REQ_FILE_TOO_LARGE") {
    return reply.code(413).send({ error: "File exceeds the 20 MB upload limit." });
  }
  const status = Number(error.statusCode) >= 400 && Number(error.statusCode) < 600 ? error.statusCode : 500;
  if (status >= 500) request.log.error({ err: error }, "Request failed");
  return reply.code(status).send({ error: status === 500 ? "The server could not complete this request." : error.message });
});

app.get("/api/health", async (_request, reply) => {
  try {
    await pool.query("SELECT 1");
    return { status: "ok", database: "ready", version: process.env.APP_VERSION || "1.0.0" };
  } catch {
    return reply.code(503).send({ status: "degraded", database: "unavailable" });
  }
});

await migrate();
await pool.query("UPDATE notification_deliveries SET status = 'queued' WHERE status = 'sending'");
await seedAdmin(app, pool);
registerAuthRoutes(app, pool);
registerRecordRoutes(app, pool, requireAuth, checkOrigin);
registerMediaRoutes(app, pool, requireAuth, checkOrigin);
registerNotificationRoutes(app, pool, requireAuth, checkOrigin);
registerFunctionRoutes(app, pool, requireAuth, checkOrigin);
registerCameraRoutes(app, pool, requireAuth, checkOrigin);
registerAiRoutes(app, pool, requireAuth, checkOrigin);
registerPublicRoutes(app, pool, requireAuth, checkOrigin);
registerAlertSubscriptionRoutes(app, pool, requireAuth, checkOrigin);
registerWhatsAppAgentRoutes(app, pool, requireAuth, checkOrigin);
registerResearchRoutes(app, pool);

// Phase 1: authenticated, read-only agent registry and deterministic routing preview.
app.get("/api/agents", { preHandler: requireAuth }, async () => ({ agents: listAgents() }));
app.post("/api/agents/route", { preHandler: requireAuth }, async (request, reply) => {
  if (!checkOrigin(request, reply)) return;
  const prompt = String(request.body?.message || "").trim();
  if (!prompt || prompt.length > 2000) {
    return reply.code(400).send({ error: "A message between 1 and 2000 characters is required." });
  }
  const routing = routeAgentRequest(prompt);
  await addAudit(request.user.id, "ai.agent.route_preview", "Agent", routing.agent_id, {
    reason: routing.reason,
    message_length: prompt.length,
    execution: "not_started",
  });
  return { ...routing, message: "Routing preview only. No agent, external tool, notification, or device action was executed." };
});

// Software Engineering Agent: durable proposals and explicit human approval.
// This stage records scoped authorization only; it deliberately has no code executor.
const engineeringAdmin = (request, reply) => {
  if (request.user.role !== "admin") {
    reply.code(403).send({ error: "Administrator access required." });
    return false;
  }
  return true;
};

app.get("/api/engineering/tasks", { preHandler: requireAuth }, async (request, reply) => {
  if (!engineeringAdmin(request, reply)) return;
  await pool.query("UPDATE engineering_tasks SET status = 'expired', updated_at = now() WHERE status = 'approved' AND approval_expires_at <= now()");
  const result = await pool.query(
    `SELECT id, title, objective, scope_files, implementation_plan, risk_assessment,
            test_plan, base_commit, status, created_by, approved_by, approved_at,
            approval_expires_at, decision_note, created_at, updated_at
       FROM engineering_tasks
      ORDER BY created_at DESC
      LIMIT 100`
  );
  return { tasks: result.rows };
});

app.post("/api/engineering/tasks", { preHandler: requireAuth }, async (request, reply) => {
  if (!engineeringAdmin(request, reply)) return;
  if (!checkOrigin(request, reply)) return;
  const body = request.body || {};
  const title = String(body.title || "").trim();
  const objective = String(body.objective || "").trim();
  const plan = String(body.implementation_plan || "").trim();
  const risks = String(body.risk_assessment || "").trim();
  const testPlan = String(body.test_plan || "").trim();
  const files = Array.isArray(body.scope_files) ? [...new Set(body.scope_files.map((item) => String(item).trim()))] : [];
  const baseCommit = String(body.base_commit || "").trim();
  if (title.length < 3 || title.length > 160 || objective.length < 10 || objective.length > 5000 ||
      plan.length < 10 || plan.length > 12000 || testPlan.length < 5 || testPlan.length > 5000 ||
      risks.length > 5000 || files.length < 1 || files.length > 30 ||
      files.some((file) => !file || file.length > 240 || file.startsWith("/") || file.split("/").includes("..") ||
        /(^|\/)(\.env|secrets?|node_modules)(\/|$)/i.test(file)) ||
      (baseCommit && !/^[a-f0-9]{40}$/i.test(baseCommit))) {
    return reply.code(400).send({ error: "Provide a valid proposal, 1–30 safe repository paths, a test plan, and an optional 40-character base commit." });
  }
  const result = await pool.query(
    `INSERT INTO engineering_tasks
      (title, objective, scope_files, implementation_plan, risk_assessment, test_plan, base_commit, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, title, objective, scope_files, implementation_plan, risk_assessment,
               test_plan, base_commit, status, created_at`,
    [title, objective, files, plan, risks, testPlan, baseCommit, request.user.id]
  );
  const task = result.rows[0];
  await addAudit(request.user.id, "engineering.task.proposed", "EngineeringTask", task.id, {
    scope_files: files, base_commit: baseCommit, status: "proposed",
  });
  return reply.code(201).send({ task, execution: "not_started" });
});

app.post("/api/engineering/tasks/:id/approve", { preHandler: requireAuth }, async (request, reply) => {
  if (!engineeringAdmin(request, reply)) return;
  if (!checkOrigin(request, reply)) return;
  const client = await pool.connect();
  let task;
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT id, status, scope_files, title, objective, implementation_plan, risk_assessment, test_plan, base_commit FROM engineering_tasks WHERE id = $1 FOR UPDATE",
      [request.params.id]
    );
    if (!found.rowCount) {
      await client.query("ROLLBACK");
      return reply.code(404).send({ error: "Engineering task not found." });
    }
    if (found.rows[0].status !== "proposed") {
      await client.query("ROLLBACK");
      return reply.code(409).send({ error: "Only a proposed task can be approved." });
    }
    const current = found.rows[0];
    const scopePayload = JSON.stringify({
      title: current.title, objective: current.objective, scope_files: current.scope_files,
      implementation_plan: current.implementation_plan, risk_assessment: current.risk_assessment,
      test_plan: current.test_plan, base_commit: current.base_commit,
    });
    const updated = await client.query(
      `UPDATE engineering_tasks
          SET status = 'approved', approved_by = $2, approved_at = now(),
              approval_expires_at = now() + interval '72 hours',
              approval_scope_hash = encode(digest($3, 'sha256'), 'hex'),
              updated_at = now()
        WHERE id = $1
        RETURNING id, title, scope_files, base_commit, status, approved_at, approval_expires_at`,
      [request.params.id, request.user.id, scopePayload]
    );
    task = updated.rows[0];
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await addAudit(request.user.id, "engineering.task.approved", "EngineeringTask", task.id, {
    scope_files: task.scope_files, approval_expires_at: task.approval_expires_at,
    execution: "not_started",
  });
  return { task, execution: "not_started", message: "Approval recorded for this exact scope for 72 hours. No code has been changed or deployed." };
});

app.post("/api/engineering/tasks/:id/reject", { preHandler: requireAuth }, async (request, reply) => {
  if (!engineeringAdmin(request, reply)) return;
  if (!checkOrigin(request, reply)) return;
  const note = String(request.body?.note || "").trim().slice(0, 2000);
  const result = await pool.query(
    `UPDATE engineering_tasks
        SET status = 'rejected', decision_note = $2, updated_at = now()
      WHERE id = $1 AND status = 'proposed'
      RETURNING id, status, decision_note`,
    [request.params.id, note]
  );
  if (!result.rowCount) return reply.code(409).send({ error: "Task not found or no longer awaiting a decision." });
  await addAudit(request.user.id, "engineering.task.rejected", "EngineeringTask", request.params.id, { note });
  return { task: result.rows[0] };
});

app.post("/api/integrations/send-email", { preHandler: requireAuth, config: { rateLimit: { max: 10, timeWindow: "1 hour" } } }, async (request, reply) => {
  if (!checkOrigin(request, reply)) return;
  if (!["admin", "researcher"].includes(request.user.role)) return reply.code(403).send({ error: "Researcher access is required." });
  if (!process.env.SMTP_HOST) return reply.code(503).send({ error: "Email delivery is not configured on this server." });
  const { to, subject, body } = request.body || {};
  const recipient = String(to || "").trim();
  const title = String(subject || "").trim().slice(0, 180);
  const message = String(body || "").trim().slice(0, 20000);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || !title || !message) {
    return reply.code(400).send({ error: "A valid recipient, subject, and message are required." });
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || "" } : undefined,
  });
  await transport.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: recipient, subject: title, text: message });
  await addAudit(request.user.id, "integration.email.sent", null, null, { recipient_domain: recipient.split("@")[1] });
  return { success: true };
});

let pushWorker;
let stopCameraEngine = () => {};
const shutdown = async (signal) => {
  app.log.info({ signal }, "Shutting down API");
  clearInterval(pushWorker);
  await stopCameraEngine();
  await app.close();
  await pool.end();
  process.exit(0);
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

const port = Number(process.env.PORT || 3000);
await app.listen({ port, host: "0.0.0.0" });

stopCameraEngine = startCameraEngine(app, pool);

pushWorker = setInterval(() => {
  processPushOutbox(pool, app.log).catch((error) => app.log.error({ err: error }, "Push worker iteration failed"));
}, 5000);
pushWorker.unref();

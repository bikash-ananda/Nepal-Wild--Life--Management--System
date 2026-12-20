import assert from "node:assert/strict";
import test, { after, before } from "node:test";

const callId = "123e4567-e89b-42d3-a456-426614174000";
const operatorId = "5d3b0918-fd2c-4c3e-9f0a-17e44b7e9150";
let app;
let activeCall;

before(async () => {
  const { default: Fastify } = await import("fastify");
  const { default: jwt } = await import("@fastify/jwt");
  const { default: websocket } = await import("@fastify/websocket");
  const { registerCameraRoutes } = await import("../src/cameras.js");
  const pool = {
    async query(sql) {
      if (sql.includes("FROM app_call_sessions")) return { rows: activeCall ? [activeCall] : [] };
      return { rows: [], rowCount: 0 };
    },
  };
  app = Fastify();
  app.decorate("allowedOrigins", new Set());
  await app.register(jwt, { secret: "test-wlms-call-media-secret-with-sufficient-length" });
  await app.register(websocket);
  registerCameraRoutes(app, pool, async () => {}, () => true);
  await app.ready();
  activeCall = {
    id: callId,
    status: "connected",
    operator_user_id: operatorId,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
  };
});

after(async () => app?.close());

function token(role, sub = role === "caller" ? callId : operatorId) {
  return app.jwt.sign({ purpose: "wlms_app_call_media", call_id: callId, role, sub }, { expiresIn: "5m" });
}

test("MediaMTX call auth allows each participant only its assigned audio paths", async () => {
  const callerPublish = await app.inject({
    method: "POST",
    url: "/api/cameras/media-auth",
    payload: { action: "publish", protocol: "webrtc", path: `wlms-call-${callId}-caller`, token: token("caller") },
  });
  assert.equal(callerPublish.statusCode, 200, callerPublish.body);
  assert.equal(callerPublish.json().status, "ok");

  const operatorRead = await app.inject({
    method: "POST",
    url: "/api/cameras/media-auth",
    payload: { action: "read", protocol: "webrtc", path: `wlms-call-${callId}-caller`, token: token("operator") },
  });
  assert.equal(operatorRead.statusCode, 200, operatorRead.body);
});

test("MediaMTX call auth rejects cross-role paths, wrong operator, ended calls and other protocols", async () => {
  const cases = [
    { action: "publish", protocol: "webrtc", path: `wlms-call-${callId}-operator`, token: token("caller") },
    { action: "read", protocol: "webrtc", path: `wlms-call-${callId}-caller`, token: token("caller") },
    { action: "publish", protocol: "webrtc", path: `wlms-call-${callId}-operator`, token: token("operator", "8e8ec8fc-74f1-4555-a0b0-230682e5d002") },
    { action: "publish", protocol: "rtmp", path: `wlms-call-${callId}-caller`, token: token("caller") },
  ];
  for (const payload of cases) {
    const response = await app.inject({ method: "POST", url: "/api/cameras/media-auth", payload });
    assert.equal(response.statusCode, 401, response.body);
  }

  activeCall = { ...activeCall, status: "ended" };
  const ended = await app.inject({
    method: "POST",
    url: "/api/cameras/media-auth",
    payload: { action: "publish", protocol: "webrtc", path: `wlms-call-${callId}-caller`, token: token("caller") },
  });
  assert.equal(ended.statusCode, 401, ended.body);
  activeCall = { ...activeCall, status: "connected" };
});

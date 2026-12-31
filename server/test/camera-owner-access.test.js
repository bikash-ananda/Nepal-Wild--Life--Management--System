import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import jwt from "@fastify/jwt";
import websocket from "@fastify/websocket";
import { registerAuthRoutes, requireAuth } from "../src/auth.js";
import { canAccessCamera, roleMayCall } from "../src/camera-access.js";
import { registerCameraRoutes } from "../src/cameras.js";
import { canReadRecord, registerRecordRoutes } from "../src/records.js";

const OWNER = "11111111-1111-4111-8111-111111111111";
const FARMER = "22222222-2222-4222-8222-222222222222";
const users = {
  [OWNER]: { id: OWNER, email: "o@example.org", role: "camera_owner", status: "active", site_ids: ["s1"], session_version: 0 },
  [FARMER]: { id: FARMER, email: "f@example.org", role: "farmer", status: "active", site_ids: ["s1"], session_version: 0 },
};
const cameras = { mine: { site_id: "s1", name: "Mine" }, other: { site_id: "s1", name: "Other" }, found: { name: "Found" } };
const assigned = new Set([`mine:${OWNER}`]);

const rows = (list) => ({ rows: list, rowCount: list.length });
const pool = {
  async query(sql, params = []) {
    if (sql.includes("FROM app_users u")) { // media-auth
      const user = users[params[0]];
      return rows(user && params[2] === `path_${params[1]}` ? [{ ...user, path_name: params[2], enabled: true, state: "configured" }] : []);
    }
    if (sql.includes("FROM app_users WHERE id")) return rows(users[params[0]] ? [users[params[0]]] : []);
    if (sql.includes("FROM camera_owners WHERE")) return rows(assigned.has(`${params[0]}:${params[1]}`) ? [{}] : []);
    if (sql.includes("FROM app_records WHERE entity = $1 AND id")) return rows(cameras[params[1]] ? [{ id: params[1], data: cameras[params[1]] }] : []);
    if (sql.includes("FROM camera_publish_credentials")) return rows([{ path_name: `path_${params[0]}`, is_dolynk: false }]);
    return rows([]);
  },
};

async function build() {
  const app = Fastify();
  app.decorate("pg", pool);
  app.decorate("allowedOrigins", new Set(["http://localhost"]));
  await app.register(cookie);
  await app.register(jwt, { secret: "test-secret" });
  await app.register(websocket);
  const allow = () => true;
  registerAuthRoutes(app, pool);
  registerRecordRoutes(app, pool, requireAuth, allow);
  registerCameraRoutes(app, pool, requireAuth, allow);
  app.get("/api/added-later", { preHandler: requireAuth }, async () => ({ secret: true }));
  await app.ready();
  const as = (id) => ({ nws_session: app.jwt.sign({ sub: id, sv: 0 }) });
  return { app, call: (id, method, url, payload) => app.inject({ method, url, cookies: as(id), ...(payload ? { payload } : {}) }) };
}

test("an owner can open only an assigned camera, even on a shared site", async () => {
  const { app, call } = await build();
  assert.equal((await call(OWNER, "POST", "/api/cameras/mine/view-token")).statusCode, 200);
  for (const id of ["other", "found"]) {
    assert.equal((await call(OWNER, "POST", `/api/cameras/${id}/view-token`)).statusCode, 403);
    assert.equal((await call(OWNER, "GET", `/api/cameras/${id}/stream`)).statusCode, 403);
    assert.equal((await call(OWNER, "POST", `/api/cameras/${id}/control/dolynk-ptz`, { direction: "Up" })).statusCode, 403);
  }
  await app.close();
});

test("an owner is refused every other endpoint, including ones added later", async () => {
  const { app, call } = await build();
  assert.equal((await call(OWNER, "GET", "/api/auth/me")).json().user.role, "camera_owner");
  for (const [method, url] of [
    ["GET", "/api/added-later"], ["GET", "/api/entities/Camera"], ["GET", "/api/entities/Site"], ["POST", "/api/entities/Incident"],
    ["GET", "/api/admin/users"], ["GET", "/api/admin/camera-owners"], ["GET", "/api/cameras/mine/events"], ["GET", "/api/cameras/dolynk/devices"],
    ["POST", "/api/cameras/dolynk/sync"], ["PUT", `/api/cameras/other/owners/${OWNER}`],
  ]) assert.equal((await call(OWNER, method, url)).statusCode, 403, `${method} ${url}`);
  assert.equal((await call(FARMER, "GET", "/api/added-later")).statusCode, 200);
  await app.close();
});

test("the media relay stops accepting an owner's token once the camera is unassigned", async () => {
  const { app } = await build();
  const read = (camera) => app.inject({ method: "POST", url: "/api/cameras/media-auth", payload: {
    action: "read", protocol: "webrtc", path: `path_${camera}`,
    token: app.jwt.sign({ sub: OWNER, purpose: "camera_stream", camera_id: camera, path_name: `path_${camera}` }, { expiresIn: "30m" }),
  } });
  assert.equal((await read("mine")).statusCode, 200);
  assert.equal((await read("other")).statusCode, 401);
  assigned.delete(`mine:${OWNER}`);
  assert.equal((await read("mine")).statusCode, 401);
  assigned.add(`mine:${OWNER}`);
  await app.close();
});

test("cameras without a site are visible to administrators only", async () => {
  for (const role of ["researcher", "reviewer", "technician", "farmer", "user", "camera_owner"]) {
    const user = { id: "x", role, site_ids: ["s1"] };
    assert.equal(await canAccessCamera(pool, user, { id: "found" }), false, role);
    assert.equal(canReadRecord(user, "Camera", { id: "found" }), false, role);
  }
  assert.equal(await canAccessCamera(pool, { id: "x", role: "admin" }, { id: "found" }), true);
  assert.equal(canReadRecord({ id: "x", role: "admin" }, "Camera", { id: "found" }), true);
  assert.equal(await canAccessCamera(pool, users[FARMER], { id: "mine", site_id: "s1" }), true);
});

test("the owner allowlist is matched by method", () => {
  assert.equal(roleMayCall("camera_owner", "GET", "/api/my-cameras"), true);
  assert.equal(roleMayCall("camera_owner", "DELETE", "/api/my-cameras"), false);
  assert.equal(roleMayCall("camera_owner", "GET", undefined), false);
  assert.equal(roleMayCall("farmer", "GET", "/anything"), true);
});

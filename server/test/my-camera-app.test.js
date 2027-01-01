import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import Fastify from "fastify";

const mediaRoot = await mkdtemp(path.join(tmpdir(), "wlms-snapshots-"));
after(() => rm(mediaRoot, { recursive: true }));
Object.assign(process.env, { DOLYNK_PRODUCT_ID: "p", DOLYNK_ACCESS_KEY: "a", DOLYNK_SECRET_ACCESS_KEY: "s" });
const moves = [];
globalThis.fetch = async (url, options) => {
  if (String(url).endsWith("controlMovePTZ")) moves.push(JSON.parse(options.body));
  return Response.json({ success: true, code: "200", data: { appAccessToken: "t" } });
};
const { createCameraSnapshots } = await import("../src/camera-snapshots.js");
const { registerCameraRoutes } = await import("../src/cameras.js");
const { registerMyCameraAppRoutes } = await import("../src/my-camera-app.js");
const snapshots = createCameraSnapshots(mediaRoot);

const rows = (list) => ({ rows: list, rowCount: list.length });
let settings = null;
const pool = {
  async query(sql, params = []) {
    if (sql.includes("INSERT INTO app_records") && sql.includes("AppSettings")) { settings = JSON.parse(params[0]); return rows([]); }
    if (sql.includes("'AppSettings'")) return rows(settings ? [settings] : []);
    if (sql.includes("FROM app_records WHERE entity = $1 AND id")) return rows([{ id: params[1], data: { name: "Gate" } }]);
    if (sql.includes("FROM camera_owners WHERE")) return rows(params[0] === "mine" ? [{}] : []);
    if (sql.includes("SELECT device_id FROM dolynk_camera_profiles")) return rows([{ device_id: "DEVICE1" }]);
    return rows([]);
  },
};

async function build(role) {
  const app = Fastify();
  await app.register((await import("@fastify/websocket")).default);
  const auth = async (request) => { request.user = { id: "u1", role }; };
  registerCameraRoutes(app, pool, auth, () => true, { snapshots });
  registerMyCameraAppRoutes(app, pool, auth, () => true);
  return app;
}

test("only people with access to a camera can see its last picture", async () => {
  const app = await build("camera_owner");
  const get = (id) => app.inject({ url: `/api/cameras/${id}/snapshot` });
  assert.equal((await get("mine")).statusCode, 404);
  await writeFile(snapshots.target("mine"), "picture");
  await writeFile(snapshots.target("other"), "secret");
  const response = await get("mine");
  assert.equal(response.body, "picture");
  assert.equal(response.headers["content-type"], "image/jpeg");
  assert.equal((await get("other")).statusCode, 403);
  assert.ok(await snapshots.time("mine") > 0);
  await snapshots.prune(["mine"]);
  assert.deepEqual(await readdir(path.join(mediaRoot, "camera-snapshots")), ["mine.jpg"]);
  await app.close();
});

test("a tap nudges the camera, and holding moves it until release", async () => {
  const app = await build("camera_owner");
  const move = (payload) => app.inject({ method: "POST", url: "/api/cameras/mine/control/dolynk-ptz", payload });
  for (const action of [undefined, "start", "stop"]) assert.equal((await move({ direction: "Left", action })).statusCode, 200);
  assert.deepEqual(moves.map((item) => [item.operation, item.duration]), [["2", 500], ["2", 5000], ["10", 500]]);
  assert.equal((await move({ direction: "Left", action: "spin" })).statusCode, 400);
  assert.equal(moves.length, 3);
  await app.close();
});

test("an administrator names the app, and it installs under that name", async () => {
  const owner = await build("camera_owner");
  const manifest = async () => (await owner.inject({ url: "/api/my-camera-app/manifest.json" })).json();
  const rename = (app, name) => app.inject({ method: "PUT", url: "/api/admin/my-camera-app", payload: { name } });
  assert.equal((await manifest()).name, "My Camera");
  assert.equal((await rename(owner, "Mine")).statusCode, 403);
  const admin = await build("admin");
  assert.deepEqual((await rename(admin, "  Farm \n Watch ")).json(), { name: "Farm Watch" });
  assert.equal((await manifest()).short_name, "Farm Watch");
  assert.equal((await manifest()).id, "/my-camera");
  assert.equal((await rename(admin, "x".repeat(31))).statusCode, 400);
  await rename(admin, "");
  assert.equal((await manifest()).name, "My Camera");
  await owner.close(); await admin.close();
});

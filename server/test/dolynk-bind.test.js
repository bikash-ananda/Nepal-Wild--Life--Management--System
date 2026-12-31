import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { bindDoLynkCamera } from "../src/cameras.js";

process.env.CAMERA_ENCRYPTION_KEY = randomBytes(32).toString("base64");
const request = { deviceId: "SERIAL00000001", password: "p", model: "", name: "Gate", actorId: null };

function setup({ status = { exists: true, bound: false }, registered = false, devices = [] } = {}) {
  const queries = [];
  const added = [];
  const query = async (sql, params) => {
    queries.push(sql);
    return sql.startsWith("SELECT camera_id") && registered ? { rows: [{ camera_id: "x" }], rowCount: 1 } : { rows: [], rowCount: 0 };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const client = { bindStatus: async () => status, addDevice: async (device) => { added.push(device); }, listDevices: async () => devices };
  return { added, queries, run: () => bindDoLynkCamera(pool, client, request) };
}

test("a new camera is added to DoLynk and then to WLMS", async () => {
  const { added, queries, run } = setup();
  assert.equal((await run()).name, "Gate");
  assert.equal(added.length, 1);
  assert.ok(queries.some((sql) => sql.startsWith("INSERT INTO dolynk_camera_profiles")));
  assert.ok(queries.some((sql) => sql.startsWith("DELETE FROM dolynk_ignored_devices")));
});

test("cameras that cannot be added never reach the password check", async () => {
  for (const [options, message] of [
    [{ registered: true }, /already in WLMS/],
    [{ status: { exists: false, bound: false } }, /does not know/],
    [{ status: { exists: true, bound: true } }, /another account/],
  ]) {
    const { added, run } = setup(options);
    await assert.rejects(run(), message);
    assert.equal(added.length, 0);
  }
});

test("a camera already on our account is only registered", async () => {
  const { added, run } = setup({ status: { exists: true, bound: true }, devices: [{ device_id: request.deviceId }] });
  await run();
  assert.equal(added.length, 0);
});

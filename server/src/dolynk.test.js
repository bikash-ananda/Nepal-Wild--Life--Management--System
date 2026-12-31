import test from "node:test";
import assert from "node:assert/strict";
import { createDoLynkClient, dolynkConfigured } from "./dolynk.js";

const env = { DOLYNK_PRODUCT_ID: "product", DOLYNK_ACCESS_KEY: "access", DOLYNK_SECRET_ACCESS_KEY: "secret" };

test("DoLynk control is unavailable without server credentials", async () => {
  assert.equal(dolynkConfigured({}), false);
  await assert.rejects(createDoLynkClient({}).move("camera1", "0"), /credentials are not configured/);
});

test("DoLynk movement uses the selected device and a bounded duration", async () => {
  const requests = [];
  const send = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, json: async () => ({ success: true, code: "200", data: requests.length === 1 ? { appAccessToken: "private-token", validitySeconds: 3600 } : {} }) };
  };
  const client = createDoLynkClient(env, send);
  await client.move("Camera123", "2", 500);
  assert.equal(requests.length, 2);
  assert.deepEqual(JSON.parse(requests[1].options.body), { deviceId: "Camera123", channelId: "0", operation: "2", duration: 500 });
  assert.equal(requests[1].options.headers.AppAccessToken, "private-token");
  await assert.rejects(client.move("Camera123", "2", 2001), /Invalid/);
  assert.equal(requests.length, 2);
});

test("a rejected movement is not retried", async () => {
  let calls = 0;
  const client = createDoLynkClient(env, async () => {
    calls++;
    return { ok: true, json: async () => calls === 1
      ? { success: true, code: "200", data: { appAccessToken: "token" } }
      : { success: false, code: "500" } };
  });
  await assert.rejects(client.move("Camera123", "0"), /rejected/);
  assert.equal(calls, 2);
});

test("the device list covers every page and drops provider-only fields", async () => {
  const bodies = [];
  const client = createDoLynkClient(env, async (_url, options) => {
    if (!options.body) return { ok: true, json: async () => ({ success: true, code: "200", data: { appAccessToken: "token" } }) };
    const body = JSON.parse(options.body);
    bodies.push(body);
    const device = body.pageNum === "1"
      ? { deviceId: "CAM1", deviceName: "Gate", deviceModel: "DH-1", deviceStatus: "online", playInfo: "private" }
      : { deviceId: "CAM2", deviceModel: "DH-2", deviceStatus: "offline" };
    return { ok: true, json: async () => ({ success: true, code: "200", data: { totalPage: 2, pageData: [{ count: 1, deviceList: [device] }] } }) };
  });
  assert.deepEqual(await client.listDevices(), [
    { device_id: "CAM1", name: "Gate", model: "DH-1", online: true },
    { device_id: "CAM2", name: "DH-2", model: "DH-2", online: false },
  ]);
  assert.deepEqual(bodies.map((body) => body.pageNum), ["1", "2"]);
});

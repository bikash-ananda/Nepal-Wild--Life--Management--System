import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";

const base = "https://open-api-sg.dolynkcloud.com";
const tokenPath = "/open-api/api-base/auth/getAppAccessToken";

export function dolynkConfigured(env = process.env) {
  return Boolean(env.DOLYNK_PRODUCT_ID && env.DOLYNK_ACCESS_KEY && env.DOLYNK_SECRET_ACCESS_KEY);
}

export function createDoLynkClient(env = process.env, send = fetch) {
  let cachedToken = "";
  let expiresAt = 0;
  let tokenRequest;
  async function call(path, body, token = "") {
    if (!dolynkConfigured(env)) throw Object.assign(new Error("DoLynk Developer credentials are not configured on the server."), { statusCode: 503 });
    const payload = body === undefined ? null : JSON.stringify(body);
    const timestamp = String(Date.now());
    const nonce = randomBytes(16).toString("hex");
    const material = env.DOLYNK_ACCESS_KEY + token + timestamp + nonce + "POST" + (payload === null ? "" : `\n${createHash("sha512").update(payload).digest("hex")}`);
    const headers = {
      "Content-Type": "application/json", "Accept-Language": "en-US", Version: "v1",
      AccessKey: env.DOLYNK_ACCESS_KEY, ProductId: env.DOLYNK_PRODUCT_ID,
      Timestamp: timestamp, Nonce: nonce, "X-TraceId-Header": randomUUID(),
      Sign: createHmac("sha512", env.DOLYNK_SECRET_ACCESS_KEY).update(material).digest("hex").toUpperCase(),
      ...(token ? { AppAccessToken: token } : {}),
    };
    let response;
    try {
      response = await send(base + path, { method: "POST", headers, body: payload, signal: AbortSignal.timeout(15000), redirect: "error" });
    } catch {
      throw Object.assign(new Error("DoLynk could not be reached."), { statusCode: 502 });
    }
    if (!response.ok) throw Object.assign(new Error(`DoLynk returned HTTP ${response.status}.`), { statusCode: 502 });
    let data;
    try { data = await response.json(); } catch { throw Object.assign(new Error("DoLynk returned an invalid response."), { statusCode: 502 }); }
    if (data?.success !== true || String(data.code) !== "200") throw Object.assign(new Error("DoLynk rejected the request. Check the device and Developer account permissions."), { statusCode: 502 });
    return data.data;
  }
  async function token() {
    if (cachedToken && Date.now() + 60000 < expiresAt) return cachedToken;
    if (!tokenRequest) tokenRequest = call(tokenPath).then((result) => {
      if (!result?.appAccessToken) throw Object.assign(new Error("DoLynk returned no access token."), { statusCode: 502 });
      cachedToken = result.appAccessToken;
      expiresAt = Date.now() + (Number(result.validitySeconds) > 0 ? Number(result.validitySeconds) : 7200) * 1000;
      return cachedToken;
    }).finally(() => { tokenRequest = null; });
    return tokenRequest;
  }
  return {
    async listDevices() {
      const devices = new Map();
      let pages = 1;
      for (let page = 1; page <= pages && page <= 20; page++) {
        const result = await call("/open-api/api-iot/device/getDeviceList", { pageNum: String(page), pageSize: "100" }, await token());
        pages = Number(result?.totalPage) || 1;
        for (const entry of result?.pageData || []) {
          for (const device of entry.deviceList || [entry]) {
            const id = String(device.deviceId || "");
            if (!/^[A-Za-z0-9]{1,120}$/.test(id)) continue;
            devices.set(id, {
              device_id: id,
              name: String(device.deviceName || device.deviceModel || id),
              model: String(device.deviceModel || ""),
              online: device.deviceStatus === "online",
            });
          }
        }
      }
      return [...devices.values()];
    },
    async move(deviceId, operation, duration = 500) {
      if (!/^[A-Za-z0-9]+$/.test(deviceId) || !["0", "1", "2", "3", "10"].includes(operation) || !Number.isInteger(duration) || duration < 1 || duration > 2000) {
        throw Object.assign(new Error("Invalid camera movement request."), { statusCode: 400 });
      }
      return call("/open-api/api-iot/device/controlMovePTZ", { deviceId, channelId: "0", operation, duration }, await token());
    },
  };
}

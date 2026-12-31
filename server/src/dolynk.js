import { createCipheriv, createHash, createHmac, randomBytes, randomUUID } from "node:crypto";

const base = "https://open-api-sg.dolynkcloud.com";
const tokenPath = "/open-api/api-base/auth/getAppAccessToken";

export function dolynkConfigured(env = process.env) {
  return Boolean(env.DOLYNK_PRODUCT_ID && env.DOLYNK_ACCESS_KEY && env.DOLYNK_SECRET_ACCESS_KEY);
}

// Safe explanations for the codes DoLynk returns when adding a camera.
const bindErrors = {
  IDV001: [404, "DoLynk does not know this serial number. Check it, and make sure the camera has been set up and is online."],
  IDV002: [409, "The camera is offline. Check its power and internet connection, then try again."],
  IDV004: [409, "This camera is still on another account. Delete it from DMSS first, then try again."],
  IDV006: [400, "The camera password is wrong. Check it carefully: too many wrong attempts lock the camera."],
  IDV007: [429, "This camera has been added too many times. Contact Dahua support."],
  IDV0011: [429, "The camera is locked after too many wrong passwords. Wait before trying again."],
  IDV0022: [422, "DoLynk does not support this camera model yet. Ask Dahua to enable it."],
  IDV0040: [409, "The camera has not been set up yet. Set it up in the DMSS app first."],
};
Object.assign(bindErrors, { IDV003: bindErrors.IDV0022, IDV0015: bindErrors.IDV0022, IDV0034: bindErrors.IDV006, PRM0137: bindErrors.IDV004 });

/** DoLynk's documented AES-256-CBC format for camera passwords, with its fixed IV. */
export function encryptDevicePassword(password, secretKey) {
  const key = createHash("md5").update(secretKey.toUpperCase()).digest("hex").toUpperCase();
  const cipher = createCipheriv("aes-256-cbc", key, "86E2DB6D77B5E9CD");
  return cipher.update(password, "utf8", "base64") + cipher.final("base64");
}

const modelKey = (model) => String(model).trim().toUpperCase().replace(/^DH-/, "");

export function createDoLynkClient(env = process.env, send = fetch) {
  let cachedToken = "";
  let expiresAt = 0;
  let tokenRequest;
  async function call(path, body, token = "", timeoutMs = 15000) {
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
      response = await send(base + path, { method: "POST", headers, body: payload, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
    } catch {
      throw Object.assign(new Error("DoLynk could not be reached."), { statusCode: 502 });
    }
    if (!response.ok) throw Object.assign(new Error(`DoLynk returned HTTP ${response.status}.`), { statusCode: 502 });
    let data;
    try { data = await response.json(); } catch { throw Object.assign(new Error("DoLynk returned an invalid response."), { statusCode: 502 }); }
    if (data?.success !== true || String(data.code) !== "200") throw Object.assign(new Error("DoLynk rejected the request. Check the device and Developer account permissions."), { statusCode: 502, providerCode: String(data?.code || "") });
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
    /** Whether a camera is known to DoLynk and already on an account, possibly someone else's. */
    async bindStatus(deviceId) {
      const result = await call("/open-api/api-iot/device/checkDeviceBindInfo", { deviceId }, await token());
      return { exists: result?.deviceExist === "exist", bound: result?.bindStatus === "bind" };
    },
    /** Adds a camera to the account. Never retried: repeated wrong passwords lock the camera. */
    async addDevice({ deviceId, password, model = "" }) {
      let categoryCode = "IPC";
      if (model) {
        const categories = await call("/open-api/api-iot/device/getCategory", {}, await token());
        const match = (categories?.categoryList || []).find((category) => (category.deviceModel || []).some((item) => modelKey(item) === modelKey(model)));
        if (match) categoryCode = match.secondCategoryCode;
      }
      try {
        await call("/open-api/api-iot/device/addDevice", { deviceId, categoryCode, devCode: encryptDevicePassword(password, env.DOLYNK_SECRET_ACCESS_KEY) }, await token(), 30000);
      } catch (error) {
        if (error.providerCode === "IDV005") return; // Already on this account.
        const [statusCode, message] = bindErrors[error.providerCode] || [];
        if (message) throw Object.assign(new Error(message), { statusCode, providerCode: error.providerCode });
        if (error.providerCode) throw Object.assign(new Error(`DoLynk could not add this camera (${error.providerCode}).`), { statusCode: 502, providerCode: error.providerCode });
        throw error;
      }
    },
    async move(deviceId, operation, duration = 500) {
      if (!/^[A-Za-z0-9]+$/.test(deviceId) || !["0", "1", "2", "3", "10"].includes(operation) || !Number.isInteger(duration) || duration < 1 || duration > 2000) {
        throw Object.assign(new Error("Invalid camera movement request."), { statusCode: 400 });
      }
      return call("/open-api/api-iot/device/controlMovePTZ", { deviceId, channelId: "0", operation, duration }, await token());
    },
  };
}

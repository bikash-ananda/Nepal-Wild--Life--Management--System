import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { addAudit, mediaRoot } from "./db.js";
import { canReadRecord, updateRecord, createRecord, getRecord } from "./records.js";
import { deleteCameraSnapshot, saveCameraSnapshot } from "./media.js";
import { authorizeCallMediaRequest } from "./call-sessions.js";
import { audioEvidenceEnabled, cameraAudioAvailable, dolynkAudioEnabled } from "./audio-policy.js";
import { deterrenceAllowed, normalizeTunnelProfile, p2pEnabled, p2pTarget, parsePortRange, privateControlRoute } from "./p2p-tunnel.js";
import { createDoLynkClient, dolynkConfigured } from "./dolynk.js";
import { createTalkRelay } from "./camera-talk.js";
import { canAccessCamera } from "./camera-access.js";
import { createStreamSupervisor } from "./dolynk-streams.js";
import { createDiscovery } from "./dolynk-discovery.js";
import { createCameraSnapshots } from "./camera-snapshots.js";
import { registerCameraOwnerRoutes } from "./camera-owners.js";

const managerRoles = new Set(["admin"]);
const farmOperatorRoles = new Set(["admin", "user", "farmer", "camera_owner"]);
const viewerRoles = new Set(["admin", "researcher", "reviewer", "technician", "user", "farmer", "camera_owner"]);
const mediaApiBase = () => process.env.MEDIAMTX_API_URL || "http://mediamtx:9997";
const dolynk = createDoLynkClient();
const talkRelay = createTalkRelay();
const savedSnapshots = createCameraSnapshots(mediaRoot);
const dolynkPublisher = fileURLToPath(new URL("../camera/dolynk/publish_mediamtx.py", import.meta.url));
export const mediaPathOnline = (path) => path?.ready === true || path?.online === true;

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function requireManager(user) {
  if (!managerRoles.has(user.role)) throw httpError(403, "Super Admin access is required for camera configuration.");
}

function requireFarmOperator(user) {
  if (!farmOperatorRoles.has(user.role) && !managerRoles.has(user.role)) {
    throw httpError(403, "Only an authorized farm user can operate this device.");
  }
}

function requireSupportedPtzAdapter(camera, enabled) {
  if (enabled && !/dahua/i.test(`${camera?.brand || ""} ${camera?.model || ""}`)) {
    throw httpError(400, "This manual PTZ adapter currently supports Dahua cameras only. Keep controls off for other manufacturers.");
  }
}

function requireSupportedDahuaCamera(camera, enabled, feature) {
  if (enabled && !/dahua/i.test(`${camera?.brand || ""} ${camera?.model || ""}`)) {
    throw httpError(400, `The ${feature} adapter currently supports Dahua cameras only.`);
  }
}

function encryptionKey() {
  const value = String(process.env.CAMERA_ENCRYPTION_KEY || "").trim();
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) throw httpError(503, "Camera setup is unavailable until the server encryption key is configured.");
  return key;
}

function encryptPassword(password) {
  const iv = randomUUID().replaceAll("-", "").slice(0, 24);
  const ivBuffer = Buffer.from(iv, "hex");
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), ivBuffer);
  const ciphertext = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv, tag: cipher.getAuthTag().toString("base64") };
}

function decryptPassword(row) {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(row.password_iv, "hex"));
  decipher.setAuthTag(Buffer.from(row.password_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.password_ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function normalizeHost(value) {
  let host = String(value || "").trim();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (!host || host.length > 253 || /[\s/@?#\\]/.test(host)) throw httpError(400, "Enter a public IP/DDNS host or a VPN-routed camera address.");
  const ipVersion = net.isIP(host);
  if (!ipVersion && (!host.includes(".") || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host))) {
    throw httpError(400, "Enter a valid IP address or fully qualified hostname.");
  }
  const lowered = host.toLowerCase();
  if (["localhost", "metadata.google.internal"].includes(lowered) || lowered.endsWith(".localhost") || lowered.endsWith(".local") || lowered.endsWith(".internal")) {
    throw httpError(400, "That hostname cannot be used as a camera address.");
  }
  return host;
}

function ip4Number(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inCidrV4(ip, cidr) {
  const [network, rawPrefix] = String(cidr).split("/");
  const ipNumber = ip4Number(ip);
  const networkNumber = ip4Number(network);
  const prefix = rawPrefix === undefined ? 32 : Number(rawPrefix);
  if (ipNumber === null || networkNumber === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipNumber & mask) === (networkNumber & mask);
}

function isPublicV4(ip) {
  const denied = [
    "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
    "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16",
    "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
  ];
  return ip4Number(ip) !== null && !denied.some((cidr) => inCidrV4(ip, cidr));
}

function isPublicV6(ip) {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") || lower.startsWith("ff")) return false;
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice(7);
    return net.isIP(mapped) === 4 && isPublicV4(mapped);
  }
  const first = Number.parseInt(lower.split(":")[0] || "0", 16);
  return first >= 0x2000 && first <= 0x3fff && !lower.startsWith("2001:db8:");
}

async function validateNetworkTarget(connection) {
  const host = normalizeHost(connection.host);
  let addresses;
  try {
    addresses = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw httpError(400, "The camera host could not be resolved. Check the address/DDNS name and try again.");
  }
  if (!addresses.length) throw httpError(400, "The camera host has no reachable address.");

  if (connection.network_mode === "public_forward") {
    if (addresses.some(({ address, family }) => !(family === 4 ? isPublicV4(address) : isPublicV6(address)))) {
      throw httpError(400, "Public/DDNS mode must resolve to public internet addresses. Select VPN route for a private camera address.");
    }
    return host;
  }

  const allowedCidrs = String(process.env.CAMERA_VPN_CIDRS || "").split(",").map((entry) => entry.trim()).filter(Boolean);
  if (!allowedCidrs.length) throw httpError(503, "VPN camera routes are not enabled on the server. Ask the administrator to add this farm network to CAMERA_VPN_CIDRS.");
  if (addresses.some(({ address, family }) => family !== 4 || !allowedCidrs.some((cidr) => inCidrV4(address, cidr)))) {
    throw httpError(400, "The camera address is outside the VPN networks configured on the server.");
  }
  return host;
}

function normalizeConnection(value) {
  const input = value && typeof value === "object" ? value : {};
  const networkMode = String(input.network_mode || "");
  if (!new Set(["public_forward", "vpn_routed"]).has(networkMode)) {
    throw httpError(400, "Choose public/DDNS port forwarding or a VPN-routed camera connection.");
  }
  const protocol = String(input.protocol || "rtsp").toLowerCase();
  if (!new Set(["rtsp", "rtsps", "http", "https"]).has(protocol)) throw httpError(400, "Choose RTSP, RTSPS, HLS over HTTP, or HLS over HTTPS.");
  const port = Number(input.port || 554);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || (port < 1024 && ![80, 443, 554, 322].includes(port))) {
    throw httpError(400, "Enter a valid camera or forwarded stream port (554 RTSP, 80 HTTP, 443 HTTPS are common defaults).");
  }
  const streamPath = String(input.stream_path || "").trim();
  if (!streamPath.startsWith("/") || streamPath.startsWith("//") || streamPath.length > 512 || /[\s\\#]/.test(streamPath)) {
    throw httpError(400, "Enter the camera's stream path beginning with /, without a host or credentials. Query parameters are allowed.");
  }
  if (/[\r\n]/.test(streamPath)) throw httpError(400, "The stream path contains an invalid character.");
  const username = String(input.username || "");
  const password = String(input.password || "");
  if (username.length > 128 || password.length > 256 || /[\r\n]/.test(username + password)) {
    throw httpError(400, "Camera username or password is too long or contains invalid characters.");
  }
  const transport = String(input.rtsp_transport || "tcp").toLowerCase();
  if (!new Set(["tcp", "udp"]).has(transport)) throw httpError(400, "Choose TCP or UDP transport.");
  const ptzEnabled = input.ptz_enabled === true;
  const eventListenerEnabled = input.event_listener_enabled === true;
  const sirenControlEnabled = input.siren_control_enabled === true;
  const lightControlEnabled = input.light_control_enabled === true;
  if (sirenControlEnabled || lightControlEnabled) throw httpError(403, "Siren and light controls are disabled during the research pilot.");
  const audioEnabled = input.audio_enabled === true;
  if (audioEnabled && !audioEvidenceEnabled()) throw httpError(409, "Camera audio is disabled for the current image-only pilot.");
  const controlPort = Number(input.control_port || 80);
  if (controlPort !== 80) {
    throw httpError(400, "Dahua camera control currently uses private HTTP port 80 through the VPN route.");
  }
  if ((ptzEnabled || eventListenerEnabled || sirenControlEnabled || lightControlEnabled) && networkMode !== "vpn_routed") {
    throw httpError(400, "Camera controls and event listening require a private VPN route. Do not expose the camera control service to the public internet.");
  }
  const networkLabel = String(input.network_label || "").trim();
  if (!networkLabel || networkLabel.length > 120) throw httpError(400, "Name this camera's router or network route (for example, Farm North / Router 1).");

  return {
    network_mode: networkMode,
    network_label: networkLabel,
    protocol,
    host: normalizeHost(input.host),
    port,
    stream_path: streamPath,
    username,
    password,
    allow_no_auth: input.allow_no_auth === true,
    rtsp_transport: transport,
    ptz_enabled: ptzEnabled,
    event_listener_enabled: eventListenerEnabled,
    audio_enabled: audioEnabled,
    siren_control_enabled: sirenControlEnabled,
    light_control_enabled: lightControlEnabled,
    control_port: controlPort,
  };
}

function sourceUrl(connection) {
  const host = net.isIPv6(connection.host) ? `[${connection.host}]` : connection.host;
  const url = new URL(`${connection.protocol}://${host}:${connection.port}${connection.stream_path}`);
  url.username = connection.username;
  url.password = connection.password;
  return url.toString();
}

async function mediaRequest(path, options = {}, timeoutMs = 2500) {
  const serviceUser = String(process.env.MEDIAMTX_API_USER || "");
  const servicePassword = String(process.env.MEDIAMTX_API_PASSWORD || "");
  if (!serviceUser || servicePassword.length < 32) throw httpError(503, "The private camera service credentials are not configured on the server.");
  try {
    return await fetch(new URL(path, mediaApiBase()), {
      ...options,
      headers: {
        Authorization: `Basic ${Buffer.from(`${serviceUser}:${servicePassword}`).toString("base64")}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw httpError(503, "The camera streaming service is unavailable. Start or check the MediaMTX service on the VPS.");
  }
}

async function writeMediaPath(pathName, connection, onDemand) {
  const body = {
    source: sourceUrl(connection),
    sourceOnDemand: onDemand,
    sourceOnDemandStartTimeout: "12s",
    sourceOnDemandCloseAfter: "30s",
  };
  if (["rtsp", "rtsps"].includes(connection.protocol)) body.rtspTransport = connection.rtsp_transport;
  const encodedName = encodeURIComponent(pathName);
  const current = await mediaRequest(`/v3/config/paths/get/${encodedName}`);
  const action = current.ok ? "replace" : "add";
  const response = await mediaRequest(`/v3/config/paths/${action}/${encodedName}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!response.ok) throw httpError(502, "MediaMTX could not apply this camera path. Check its service status and camera stream details.");
}

async function deleteMediaPath(pathName) {
  const response = await mediaRequest(`/v3/config/paths/delete/${encodeURIComponent(pathName)}`, { method: "DELETE" });
  if (!response.ok && response.status !== 404) throw httpError(502, "MediaMTX could not remove the camera path.");
}

async function probeWithMediaMTX(connection) {
  await validateNetworkTarget(connection);
  const testName = `probe_${randomUUID().replaceAll("-", "")}`;
  let applied = false;
  try {
    await writeMediaPath(testName, connection, false);
    applied = true;
    const deadline = Date.now() + Math.max(5000, Math.min(15000, Number(process.env.CAMERA_TEST_TIMEOUT_MS || 10000)));
    while (Date.now() < deadline) {
      const response = await mediaRequest(`/v3/paths/get/${encodeURIComponent(testName)}`);
      if (response.ok) {
        const status = await response.json().catch(() => ({}));
        if (mediaPathOnline(status)) {
          return { success: true, message: "The VPS received camera media. This confirms the source route; browser playback is checked after activation.", tracks: status.tracks2?.length || status.tracks?.length || 0 };
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw httpError(502, "The VPS could not read this camera stream yet. Check the router route, port, credentials, stream path, and codec.");
  } finally {
    if (applied) await deleteMediaPath(testName).catch(() => {});
  }
}

function parseDigestChallenge(header) {
  if (!header || !/^Digest\s/i.test(header)) return null;
  const values = {};
  const body = header.replace(/^Digest\s+/i, "");
  const pattern = /([a-z0-9_-]+)=(?:"((?:\\.|[^"])*)"|([^,\s]+))/gi;
  for (const match of body.matchAll(pattern)) values[match[1].toLowerCase()] = (match[2] ?? match[3] ?? "").replace(/\\([\\"])/g, "$1");
  return values.realm && values.nonce ? values : null;
}

function md5(value) {
  return createHash("md5").update(value).digest("hex");
}

function digestAuthorization(challenge, method, requestTarget, username, password) {
  const algorithm = String(challenge.algorithm || "MD5").toUpperCase();
  if (!new Set(["MD5", "MD5-SESS"]).has(algorithm)) throw httpError(502, "This camera uses an unsupported HTTP digest algorithm for pan/tilt control.");
  const offeredQop = String(challenge.qop || "").split(",").map((value) => value.trim().toLowerCase());
  if (offeredQop.length && !offeredQop.includes("auth")) throw httpError(502, "This camera's digest challenge does not support the required authentication mode.");
  const qop = offeredQop.length ? "auth" : "";
  const cnonce = randomUUID().replaceAll("-", "");
  const nc = "00000001";
  const baseHa1 = md5(`${username}:${challenge.realm}:${password}`);
  const ha1 = algorithm === "MD5-SESS" ? md5(`${baseHa1}:${challenge.nonce}:${cnonce}`) : baseHa1;
  const ha2 = md5(`${method}:${requestTarget}`);
  const response = qop
    ? md5(`${ha1}:${challenge.nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : md5(`${ha1}:${challenge.nonce}:${ha2}`);
  const quote = (value) => `"${String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  return `Digest username=${quote(username)}, realm=${quote(challenge.realm)}, nonce=${quote(challenge.nonce)}, uri=${quote(requestTarget)}, response=${quote(response)}, algorithm=${algorithm}${qop ? `, qop=${qop}, nc=${nc}, cnonce=${quote(cnonce)}` : ""}${challenge.opaque ? `, opaque=${quote(challenge.opaque)}` : ""}`;
}

async function cameraPtzRequest(connection, password, action, direction, speed) {
  const path = `/cgi-bin/ptz.cgi?action=${action}&channel=0&code=${encodeURIComponent(direction)}&arg1=0&arg2=${speed}&arg3=0&arg4=0`;
  const response = await dahuaGet(connection, password, path, 2500);
  const responseText = await response.text().catch(() => "");
  if (!response.ok || /(^|\b)(error|failed|failure)(\b|$)/i.test(responseText)) {
    throw httpError(502, "The camera did not accept the pan/tilt command. Check its firmware, PTZ permission, and control port.");
  }
  return { success: true };
}

async function cameraPresetRequest(connection, password, presetId) {
  const requestPath = `/cgi-bin/ptz.cgi?action=start&channel=0&code=GotoPreset&arg1=0&arg2=${presetId}&arg3=0`;
  const response = await dahuaGet(connection, password, requestPath, 3000);
  const responseText = await response.text().catch(() => "");
  if (/(^|\b)(error|failed|failure)(\b|$)/i.test(responseText)) {
    throw httpError(502, "The camera did not accept the preset command. Save the preset on the camera and verify firmware support.");
  }
  return { success: true };
}

async function dahuaGet(connection, password, requestPath, timeoutMs = 5000, signal = undefined, accept = "*/*") {
  // P2P tunnel cameras are reached through the fixed dh-fwd bridge service; everything else must be inside the VPN CIDRs.
  const viaTunnel = connection.network_mode === "p2p_tunnel";
  const target = viaTunnel
    ? p2pTarget(connection.control_port)
    : { host: await validatedVpnCameraAddress(connection.host), port: connection.control_port || 80 };
  const urlHost = net.isIPv6(target.host) ? `[${target.host}]` : target.host;
  const url = new URL(requestPath, `http://${urlHost}:${target.port}`);
  const timeoutController = new AbortController();
  const requestSignal = signal ? AbortSignal.any([signal, timeoutController.signal]) : timeoutController.signal;
  // Digest auth needs two round trips and the Dahua cloud relay adds latency.
  const timeout = setTimeout(() => timeoutController.abort(), viaTunnel ? Math.max(timeoutMs, 8000) : timeoutMs);
  const request = (authorization = "") => fetch(url, {
    method: "GET",
    redirect: "manual",
    headers: { Accept: accept, ...(authorization ? { Authorization: authorization } : {}) },
      signal: requestSignal,
  });

  let response;
  try {
    response = await request();
    if (response.status === 401) {
      const challenge = parseDigestChallenge(response.headers.get("www-authenticate"));
      await response.body?.cancel().catch(() => {});
      if (!challenge || !connection.username || !password) throw httpError(502, "The camera rejected access. Check the dedicated camera account and its permissions.");
      response = await request(digestAuthorization(challenge, "GET", `${url.pathname}${url.search}`, connection.username, password));
    }
  } catch (error) {
    clearTimeout(timeout);
    if (error.statusCode) throw error;
    throw httpError(502, "The VPS could not reach the camera service over its private control route.");
  }
  clearTimeout(timeout);
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {});
    throw httpError(502, "The camera redirected the control request; HTTP camera redirects are disabled for security.");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw httpError(502, "The camera rejected the request. Check its firmware, account permissions, and enabled services.");
  }
  return response;
}

async function validatedVpnCameraAddress(host) {
  const normalized = normalizeHost(host);
  let addresses;
  try {
    addresses = net.isIP(normalized) ? [{ address: normalized, family: net.isIP(normalized) }] : await dns.lookup(normalized, { all: true, verbatim: true });
  } catch {
    throw httpError(502, "The camera control host could not be resolved through the VPN route.");
  }
  const allowedCidrs = String(process.env.CAMERA_VPN_CIDRS || "").split(",").map((entry) => entry.trim()).filter(Boolean);
  if (!addresses.length || !allowedCidrs.length || addresses.some(({ address, family }) => family !== 4 || !allowedCidrs.some((cidr) => inCidrV4(address, cidr)))) {
    throw httpError(403, "Camera control is allowed only for camera addresses inside the server's configured VPN networks.");
  }
  return addresses[0].address;
}

const cameraEventSubscribers = new Map();
const cameraEventWebSocketSubscribers = new Map();
const cameraEventState = new Map();
const eventWorkers = new Map();
const lastEventCaptureAt = new Map();

function publishCameraEvent(cameraId, event) {
  publishCameraWebSocket(cameraId, "camera-event", event);
  const subscribers = cameraEventSubscribers.get(String(cameraId));
  if (!subscribers) return;
  const message = `event: camera-event\ndata: ${JSON.stringify(event)}\n\n`;
  for (const response of subscribers) {
    try { response.write(message); } catch { subscribers.delete(response); }
  }
}

function publishCameraWebSocket(cameraId, type, data) {
  const subscribers = cameraEventWebSocketSubscribers.get(String(cameraId));
  if (!subscribers) return;
  const message = JSON.stringify({ type, data });
  for (const socket of subscribers) {
    if (socket.readyState !== 1) {
      subscribers.delete(socket);
      continue;
    }
    try { socket.send(message); } catch { subscribers.delete(socket); }
  }
  if (!subscribers.size) cameraEventWebSocketSubscribers.delete(String(cameraId));
}

function setCameraEventStatus(cameraId, nextState) {
  const key = String(cameraId);
  const value = { ...cameraEventState.get(key), ...nextState };
  cameraEventState.set(key, value);
  publishCameraWebSocket(key, "camera-status", value);
  const subscribers = cameraEventSubscribers.get(key);
  if (subscribers) {
    const message = `event: camera-status\ndata: ${JSON.stringify(value)}\n\n`;
    for (const response of subscribers) {
      try { response.write(message); } catch { subscribers.delete(response); }
    }
  }
}

async function readBoundedBody(response, limit = 8 * 1024 * 1024) {
  const expected = Number(response.headers.get("content-length") || 0);
  if (expected > limit) throw httpError(502, "The camera snapshot exceeded the 8 MB safety limit.");
  const reader = response.body?.getReader();
  if (!reader) throw httpError(502, "The camera did not return a snapshot body.");
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw httpError(502, "The camera snapshot exceeded the 8 MB safety limit.");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

async function recordCameraEvent(app, pool, camera, connection, code) {
  const key = String(camera.id);
  const now = Date.now();
  if (now - (lastEventCaptureAt.get(key) || 0) < 30000) return;
  lastEventCaptureAt.set(key, now);
  let snapshot = null;
  let snapshotError = "";
  try {
    const response = await dahuaGet(connection, decryptPassword(connection), "/cgi-bin/snapshot.cgi?channel=0", 7000, undefined, "image/jpeg");
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("image/jpeg") && !contentType.includes("image/jpg")) throw httpError(502, "The camera snapshot endpoint did not return a JPEG image.");
    snapshot = await saveCameraSnapshot(pool, await readBoundedBody(response));
  } catch (error) {
    snapshotError = String(error.message || "Snapshot unavailable").slice(0, 200);
  }
  let event;
  try {
    event = await createRecord(pool, "CameraEvent", {
      camera_id: String(camera.id),
      camera_name: String(camera.name || camera.camera_id || "Camera").slice(0, 120),
      site_id: String(camera.site_id),
      site_name: String(camera.site_name || "Research site").slice(0, 120),
      event_code: code,
      event_source: "dahua_camera",
      detection_type: code === "SmartMotionHuman" ? "camera_person" : code === "SmartMotionVehicle" ? "camera_vehicle" : "motion",
      species: "unclassified",
      status: "pending_review",
      detected_at: new Date(now).toISOString(),
      photo_uri: snapshot?.file_uri || null,
      image_uri: snapshot?.file_uri || null,
      photo_url: snapshot?.file_url || null,
      snapshot_asset_id: snapshot?.id || null,
      snapshot_error: snapshotError,
      confidence: null,
      automated_deterrence_triggered: false,
    });
  } catch (error) {
    if (snapshot?.id) await deleteCameraSnapshot(pool, snapshot.id).catch(() => {});
    throw error;
  }
  setCameraEventStatus(camera.id, { status: "streaming", last_event_at: event.detected_at, last_error: "" });
  publishCameraEvent(camera.id, event);
  app.log.info({ cameraId: camera.id, eventId: event.id, eventCode: code, snapshotSaved: Boolean(snapshot) }, "Camera event received");
}

function parseCameraEventPart(part) {
  const code = part.match(/(?:^|[;\r\n])\s*Code\s*=\s*([^;\r\n]+)/i)?.[1]?.trim();
  const action = part.match(/(?:^|[;\r\n])\s*action\s*=\s*([^;\r\n]+)/i)?.[1]?.trim().toLowerCase();
  if (code && action === "start" && ["VideoMotion", "SmartMotionHuman", "SmartMotionVehicle"].includes(code)) return code;
  return null;
}

function waitForStreamRead(reader, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Camera event stream heartbeat timed out.")), timeoutMs);
    const abort = () => reject(signal.reason || new Error("Camera event listener stopped."));
    signal.addEventListener("abort", abort, { once: true });
    reader.read().then(resolve, reject).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    });
  });
}

async function runCameraEventListener(app, pool, camera, savedConnection, signal) {
  const cameraId = String(camera.id);
  const connection = { ...savedConnection, password: decryptPassword(savedConnection) };
  while (!signal.aborted) {
    let reader;
    let requestController;
    let abortRequest;
    try {
      setCameraEventStatus(cameraId, { status: "connecting", last_event_at: cameraEventState.get(cameraId)?.last_event_at || null, last_error: "" });
      requestController = new AbortController();
      abortRequest = () => requestController.abort();
      signal.addEventListener("abort", abortRequest, { once: true });
      const url = new URL("/cgi-bin/eventManager.cgi", `http://${net.isIPv6(connection.host) ? `[${connection.host}]` : connection.host}:${connection.control_port || 80}`);
      url.searchParams.set("action", "attach");
      url.searchParams.set("codes", "[VideoMotion,SmartMotionHuman,SmartMotionVehicle]");
      url.searchParams.set("heartbeat", "5");
      const response = await dahuaGet(connection, connection.password, `${url.pathname}${url.search}`, 10000, requestController.signal, "multipart/x-mixed-replace, */*");
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.toLowerCase().includes("multipart")) throw new Error("Camera event API did not return a multipart event stream. Check CGI/event support in its firmware.");
      const boundary = (contentType.match(/boundary\s*=\s*"?([^;"\s]+)"?/i)?.[1] || "myboundary").replace(/^--/, "");
      if (!response.body) throw new Error("Camera event stream returned an empty response.");
      reader = response.body.getReader();
      setCameraEventStatus(cameraId, { status: "streaming", last_event_at: cameraEventState.get(cameraId)?.last_event_at || null, last_error: "" });
      let buffer = "";
      const delimiter = `--${boundary}`;
      const decoder = new TextDecoder();
      while (!signal.aborted) {
        const { done, value } = await waitForStreamRead(reader, 40000, signal);
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let delimiterAt = buffer.indexOf(delimiter);
        while (delimiterAt >= 0) {
          const nextDelimiterAt = buffer.indexOf(delimiter, delimiterAt + delimiter.length);
          if (nextDelimiterAt < 0) {
            buffer = buffer.slice(delimiterAt);
            break;
          }
          const part = buffer.slice(delimiterAt + delimiter.length, nextDelimiterAt);
          const eventCode = parseCameraEventPart(part);
          if (eventCode) await recordCameraEvent(app, pool, camera, connection, eventCode);
          buffer = buffer.slice(nextDelimiterAt);
          delimiterAt = buffer.indexOf(delimiter, delimiter.length);
        }
        if (buffer.length > 64 * 1024) buffer = buffer.slice(-16 * 1024);
      }
      signal.removeEventListener("abort", abortRequest);
      if (!signal.aborted) throw new Error("Camera event stream closed; reconnecting.");
    } catch (error) {
      if (requestController) requestController.abort();
      if (!signal.aborted) {
        setCameraEventStatus(cameraId, { status: "reconnecting", last_event_at: cameraEventState.get(cameraId)?.last_event_at || null, last_error: String(error.message || "Camera event connection failed").slice(0, 200) });
        app.log.warn({ cameraId, message: String(error.message || "Camera event connection failed").slice(0, 200) }, "Camera event listener will reconnect");
        await new Promise((resolve) => {
          const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", finish); resolve(); };
          const timer = setTimeout(finish, 5000);
          timer.unref?.();
          signal.addEventListener("abort", finish, { once: true });
        });
      }
    } finally {
      if (abortRequest) signal.removeEventListener("abort", abortRequest);
      await reader?.cancel().catch(() => {});
      reader?.releaseLock();
    }
  }
  setCameraEventStatus(cameraId, { status: "stopped", last_event_at: cameraEventState.get(cameraId)?.last_event_at || null, last_error: "" });
}

function safeConnection(row, online = null) {
  return {
    configured: Boolean(row),
    network_mode: row?.network_mode || null,
    network_label: row?.network_label || "",
    host: row?.host || "",
    port: row?.port || null,
    protocol: row?.protocol || "",
    stream_path: row?.stream_path || "",
    username: row?.username || "",
    rtsp_transport: row?.rtsp_transport || "tcp",
    ptz_enabled: row?.ptz_enabled === true,
    event_listener_enabled: row?.event_listener_enabled === true,
    audio_enabled: cameraAudioAvailable(row),
    siren_control_enabled: row?.siren_control_enabled === true,
    light_control_enabled: row?.light_control_enabled === true,
    control_port: row?.control_port || 80,
    has_password: Boolean(row?.password_ciphertext),
    state: row?.state || "not_configured",
    last_test_status: row?.last_test_status || "never",
    last_test_at: row?.last_test_at || null,
    last_applied_at: row?.last_applied_at || null,
    last_error: row?.last_error || "",
    path_name: row?.path_name || "",
    whep_url: row ? `/media/${row.path_name}/whep` : "",
    online,
  };
}

async function authorizedCamera(pool, user, cameraId) {
  const camera = await getRecord(pool, "Camera", cameraId);
  if (!camera) throw httpError(404, "Camera not found.");
  if (!(await canAccessCamera(pool, user, camera))) throw httpError(403, "You do not have access to this camera.");
  return camera;
}

async function connectionFor(pool, cameraId) {
  const result = await pool.query("SELECT * FROM camera_connections WHERE camera_id = $1", [cameraId]);
  return result.rows[0] || null;
}

async function tunnelFor(pool, cameraId) {
  const result = await pool.query("SELECT * FROM camera_control_tunnels WHERE camera_id = $1", [cameraId]);
  return result.rows[0] || null;
}

// Presents a tunnel profile with the same fields the control routes already expect.
function tunnelAsConnection(row) {
  return { ...row, network_mode: "p2p_tunnel", host: "", enabled: true, state: "configured", control_port: row.bridge_port };
}

// Controls prefer the P2P tunnel profile when one exists; otherwise the VPN-routed stream connection is used.
async function controlProfileFor(pool, cameraId) {
  const tunnel = await tunnelFor(pool, cameraId);
  return tunnel ? tunnelAsConnection(tunnel) : connectionFor(pool, cameraId);
}

function safeTunnel(row) {
  return {
    control_route: "p2p_tunnel",
    network_mode: "p2p_tunnel",
    configured: true,
    state: "configured",
    bridge_port: row.bridge_port,
    username: row.username,
    has_password: Boolean(row.password_ciphertext),
    ptz_enabled: row.ptz_enabled === true,
    siren_control_enabled: row.siren_control_enabled === true,
    light_control_enabled: row.light_control_enabled === true,
    updated_at: row.updated_at,
  };
}

function makePathName(cameraId) {
  return `cam_${String(cameraId).replace(/[^a-z0-9]/gi, "").slice(0, 36)}`;
}

function createOneTimeSecret() {
  return randomBytes(32).toString("base64url");
}

function hashOneTimeSecret(secret) {
  return createHash("sha256").update(String(secret)).digest("hex");
}

function matchesOneTimeSecret(secret, expectedHash) {
  const supplied = String(secret || "");
  if (!supplied || supplied.length > 128 || !/^[a-f0-9]{64}$/i.test(String(expectedHash || ""))) return false;
  return timingSafeEqual(Buffer.from(hashOneTimeSecret(supplied), "hex"), Buffer.from(expectedHash, "hex"));
}

async function readCameraWebhookPayload(request) {
  const fields = {};
  let snapshot = null;
  if (request.isMultipart()) {
    for await (const part of request.parts({ limits: { fileSize: 8 * 1024 * 1024, files: 1 } })) {
      if (part.type === "file") {
        if (snapshot) {
          part.file.resume();
          throw httpError(400, "Send one JPEG snapshot per camera event.");
        }
        snapshot = await part.toBuffer();
      } else {
        fields[part.fieldname] = part.value;
      }
    }
    return { fields, snapshot };
  }

  const contentType = String(request.headers["content-type"] || "").toLowerCase();
  if (!contentType.startsWith("application/json")) throw httpError(415, "Send a multipart form or JSON camera event.");
  Object.assign(fields, request.body && typeof request.body === "object" ? request.body : {});
  let encoded = fields.snapshot_base64 || fields.image_base64 || fields.snapshot;
  if (typeof encoded === "string") {
    encoded = encoded.replace(/^data:image\/jpe?g;base64,/i, "").replace(/-/g, "+").replace(/_/g, "/");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw httpError(400, "The JSON snapshot must be base64-encoded JPEG data.");
    snapshot = Buffer.from(encoded, "base64");
  }
  return { fields, snapshot };
}

function cameraWebhookCredentials(request) {
  let cameraId = String(request.headers["x-camera-id"] || "").trim();
  let secret = String(request.headers["x-camera-webhook-token"] || "");
  const authorization = String(request.headers.authorization || "");
  if (/^Bearer\s+/i.test(authorization)) {
    secret = authorization.replace(/^Bearer\s+/i, "").trim();
  } else if (/^Basic\s+/i.test(authorization)) {
    try {
      const decoded = Buffer.from(authorization.replace(/^Basic\s+/i, "").trim(), "base64").toString("utf8");
      const separator = decoded.indexOf(":");
      if (separator > 0) {
        cameraId = decoded.slice(0, separator).trim();
        secret = decoded.slice(separator + 1);
      }
    } catch {
      return { cameraId: "", secret: "" };
    }
  }
  return { cameraId, secret };
}

const activePtzMoves = new Map();

async function saveConnection(pool, camera, connection, userId, previous = null) {
  const password = connection.allow_no_auth ? "" : (connection.password || (previous ? decryptPassword(previous) : ""));
  const encrypted = encryptPassword(password);
  const pathName = previous?.path_name || makePathName(camera.id);
  const result = await pool.query(
    `INSERT INTO camera_connections (
       camera_id, site_id, path_name, network_mode, network_label, protocol, host, port, stream_path,
       username, password_ciphertext, password_iv, password_tag, rtsp_transport, ptz_enabled, control_port,
       event_listener_enabled, audio_enabled, siren_control_enabled, light_control_enabled, state,
       last_test_status, last_test_at, configured_by, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'configured','passed',now(),$21,now(),now())
     ON CONFLICT (camera_id) DO UPDATE SET site_id=EXCLUDED.site_id, network_mode=EXCLUDED.network_mode,
       network_label=EXCLUDED.network_label, protocol=EXCLUDED.protocol, host=EXCLUDED.host, port=EXCLUDED.port,
       stream_path=EXCLUDED.stream_path, username=EXCLUDED.username, password_ciphertext=EXCLUDED.password_ciphertext,
       password_iv=EXCLUDED.password_iv, password_tag=EXCLUDED.password_tag, rtsp_transport=EXCLUDED.rtsp_transport,
       ptz_enabled=EXCLUDED.ptz_enabled, control_port=EXCLUDED.control_port,
       event_listener_enabled=EXCLUDED.event_listener_enabled, audio_enabled=EXCLUDED.audio_enabled,
       siren_control_enabled=EXCLUDED.siren_control_enabled, light_control_enabled=EXCLUDED.light_control_enabled,
       enabled=true, state='configured', last_test_status='passed', last_test_at=now(), last_error='',
       configured_by=EXCLUDED.configured_by, updated_at=now()
     RETURNING *`,
    [camera.id, String(camera.site_id), pathName, connection.network_mode, connection.network_label,
      connection.protocol, connection.host, connection.port, connection.stream_path, connection.username,
      encrypted.ciphertext, encrypted.iv, encrypted.tag, connection.rtsp_transport,
      connection.ptz_enabled, connection.control_port, connection.event_listener_enabled, connection.audio_enabled,
      connection.siren_control_enabled, connection.light_control_enabled, userId]
  );
  return result.rows[0];
}

async function markApply(pool, cameraId, state, message = "") {
  await pool.query(
    "UPDATE camera_connections SET state=$2, last_error=$3, last_applied_at=CASE WHEN $2='configured' THEN now() ELSE last_applied_at END, updated_at=now() WHERE camera_id=$1",
    [cameraId, state, String(message).slice(0, 300)]
  );
}

async function applyStoredConnection(pool, row) {
  const connection = {
    ...row,
    password: decryptPassword(row),
  };
  await writeMediaPath(row.path_name, connection, true);
  await markApply(pool, row.camera_id, "configured", "");
}

async function registerDoLynkCamera(pool, { deviceId, name, site = null, actorId = null }) {
  const id = randomUUID();
  const secret = createOneTimeSecret();
  const encrypted = encryptPassword(secret);
  const camera = {
    id, name, camera_id: `CAM-${id.slice(0, 8).toUpperCase()}`, brand: "Dahua", model: "DoLynk camera",
    ...(site ? { site_id: String(site.id), site_name: String(site.name || ""), ward: String(site.ward || "") } : {}),
    inventory_status: "configured", online_status: "unknown", stream_status: "configured", ai_status: "disabled",
    recording_enabled: false, audio_enabled: dolynkAudioEnabled(), is_demo: false,
  };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO app_records (entity,id,data,created_by,updated_by) VALUES ('Camera',$1,$2::jsonb,$3,$3)", [id, JSON.stringify(camera), actorId]);
    await client.query("INSERT INTO camera_publish_credentials (camera_id,path_name,token_hash,created_by) VALUES ($1,$2,$3,$4)", [id, `${makePathName(id)}_rtmp`, hashOneTimeSecret(secret), actorId]);
    await client.query("INSERT INTO dolynk_camera_profiles (camera_id,device_id,password_ciphertext,password_iv,password_tag) VALUES ($1,$2,$3,$4,$5)", [id, deviceId, encrypted.ciphertext, encrypted.iv, encrypted.tag]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
  await addAudit(actorId, "camera.dolynk.create", "Camera", id, { site_id: site ? String(site.id) : null, automatic: !actorId }).catch(() => {});
  return camera;
}

export async function bindDoLynkCamera(pool, client, { deviceId, password, model, name, actorId }) {
  const registered = () => pool.query("SELECT camera_id FROM dolynk_camera_profiles WHERE device_id=$1", [deviceId]);
  if ((await registered()).rowCount) throw httpError(409, "This camera is already in WLMS.");
  const status = await client.bindStatus(deviceId);
  if (!status.exists) throw httpError(404, "DoLynk does not know this serial number. Check it, and make sure the camera has been set up and is online.");
  if (!status.bound) await client.addDevice({ deviceId, password, model });
  else if (!(await client.listDevices()).some((device) => device.device_id === deviceId)) {
    throw httpError(409, "This camera is still on another account. Delete it from DMSS first, then try again.");
  }
  await addAudit(actorId, "camera.dolynk.bind", "Camera", null, { device: deviceId.slice(-4) }).catch(() => {});
  let camera;
  try {
    camera = await registerDoLynkCamera(pool, { deviceId, name, actorId });
  } catch (error) {
    // Automatic discovery can register the camera first; keep the name the administrator chose.
    if (error.code !== "23505") throw error;
    camera = await updateRecord(pool, "Camera", (await registered()).rows[0].camera_id, { name }, actorId);
  }
  await pool.query("DELETE FROM dolynk_ignored_devices WHERE device_id=$1", [deviceId]);
  return { id: camera.id, name: camera.name };
}

let discovery = null;
function getDiscovery(pool) {
  discovery ||= createDiscovery({ listDevices: () => dolynk.listDevices(), pool, register: (device) => registerDoLynkCamera(pool, device) });
  return discovery;
}

async function relayPaths() {
  const response = await mediaRequest("/v3/paths/list?itemsPerPage=1000").catch(() => null);
  if (!response?.ok) return null;
  const payload = await response.json().catch(() => null);
  return payload && new Map((payload.items || []).map((path) => [path.name, { ready: mediaPathOnline(path), readers: path.readers?.length || 0 }]));
}

let streams = null;
let reconcileStreams = async () => {};

/** Ends current viewing and talking on one camera. Viewers who still have access can reconnect. */
async function disconnectCamera(pool, cameraId) {
  talkRelay.close(cameraId);
  const credentials = await pool.query("SELECT path_name FROM camera_publish_credentials WHERE camera_id=$1", [cameraId]);
  const pathName = credentials.rows[0]?.path_name;
  const response = pathName && await mediaRequest("/v3/webrtcsessions/list?itemsPerPage=1000").catch(() => null);
  const sessions = response?.ok ? (await response.json().catch(() => ({}))).items || [] : [];
  await Promise.all(sessions.filter((session) => session.path === pathName && session.state === "read")
    .map((session) => mediaRequest(`/v3/webrtcsessions/kick/${encodeURIComponent(session.id)}`, { method: "POST" }).catch(() => {})));
}

async function listCameraStatuses(app, pool, user) {
  const cameras = await pool.query(
    `SELECT r.id, r.data, COALESCE(p.path_name,c.path_name) AS path_name,
       CASE WHEN p.camera_id IS NOT NULL THEN 'configured' ELSE c.state END AS state,
       CASE WHEN d.camera_id IS NOT NULL THEN 'DoLynk cloud' WHEN p.camera_id IS NOT NULL THEN 'RTMP publisher' ELSE c.network_label END AS network_label,
       c.last_test_status, c.last_test_at, c.last_applied_at, c.last_error, d.device_id
     FROM app_records r LEFT JOIN camera_connections c ON c.camera_id = r.id
     LEFT JOIN camera_publish_credentials p ON p.camera_id = r.id
     LEFT JOIN dolynk_camera_profiles d ON d.camera_id = r.id
     WHERE r.entity='Camera' ORDER BY r.created_at DESC LIMIT 1000`
  );
  const access = await Promise.all(cameras.rows.map((row) => canAccessCamera(pool, user, { ...row.data, id: row.id })));
  const visible = cameras.rows.filter((_row, index) => access[index]);
  let onlinePaths = new Set();
  const pathResponse = await mediaRequest("/v3/paths/list?itemsPerPage=1000").catch(() => null);
  if (pathResponse?.ok) {
    const payload = await pathResponse.json().catch(() => ({}));
    onlinePaths = new Set((payload.items || []).filter(mediaPathOnline).map((path) => path.name));
  }
  return Promise.all(visible.map(async (row) => ({
    camera_id: row.id,
    configured: Boolean(row.path_name),
    network_label: row.network_label || "",
    state: row.state || "not_configured",
    // DoLynk video runs only while watched, so these report the camera itself. null means not checked yet.
    online: row.device_id ? discovery?.isOnline(row.device_id) ?? null : row.path_name ? onlinePaths.has(row.path_name) : false,
    dolynk: Boolean(row.device_id),
    streaming: row.path_name ? onlinePaths.has(row.path_name) : false,
    last_test_status: row.last_test_status || "never",
    last_test_at: row.last_test_at,
    last_applied_at: row.last_applied_at,
    last_error: row.device_id ? streams?.error(row.id) || "" : row.last_error || "",
    media_service_available: Boolean(pathResponse?.ok),
    snapshot_at: row.device_id ? await savedSnapshots.time(row.id) : null,
  })));
}

export function registerCameraRoutes(app, pool, requireAuth, checkOrigin, { snapshots = savedSnapshots } = {}) {
  app.post("/api/v1/camera/events", {
    bodyLimit: 12 * 1024 * 1024,
    config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    const { cameraId, secret } = cameraWebhookCredentials(request);
    if (!cameraId || !secret) return reply.code(401).send({ error: "Camera webhook authentication failed." });
    const credentials = await pool.query(
      "SELECT token_hash FROM camera_event_webhook_credentials WHERE camera_id=$1",
      [cameraId]
    );
    if (!credentials.rowCount || !matchesOneTimeSecret(secret, credentials.rows[0].token_hash)) {
      return reply.code(401).send({ error: "Camera webhook authentication failed." });
    }
    const camera = await getRecord(pool, "Camera", cameraId);
    if (!camera) return reply.code(401).send({ error: "Camera webhook authentication failed." });

    let payload;
    try {
      payload = await readCameraWebhookPayload(request);
    } catch (error) {
      if (error.code === "FST_REQ_FILE_TOO_LARGE") return reply.code(413).send({ error: "Camera snapshot exceeds the 8 MB limit." });
      if (error.code === "FST_FILES_LIMIT") return reply.code(400).send({ error: "Send one JPEG snapshot per camera event." });
      throw error;
    }
    const { fields, snapshot } = payload;
    if (!Buffer.isBuffer(snapshot)) return reply.code(400).send({ error: "One JPEG snapshot is required for each camera event." });
    if (snapshot.length < 4 || snapshot.length > 8 * 1024 * 1024 || snapshot[0] !== 0xff || snapshot[1] !== 0xd8 || snapshot[2] !== 0xff) {
      return reply.code(415).send({ error: "The camera event snapshot must be a JPEG up to 8 MB." });
    }

    const rawTimestamp = fields.timestamp || fields.detected_at || fields.time || Date.now();
    const detectedAt = new Date(rawTimestamp);
    if (!Number.isFinite(detectedAt.getTime())) return reply.code(400).send({ error: "The event timestamp is invalid." });
    const eventType = String(fields.event_type || fields.eventType || fields.code || fields.event || "camera_alarm").trim().slice(0, 120);
    await pool.query("UPDATE camera_event_webhook_credentials SET last_used_at=now() WHERE camera_id=$1", [cameraId]);

    const saved = await saveCameraSnapshot(pool, snapshot);
    try {
      const event = await createRecord(pool, "CameraEvent", {
        camera_id: cameraId,
        camera_name: String(camera.name || camera.camera_id || "Camera").slice(0, 120),
        site_id: String(camera.site_id || ""),
        site_name: String(camera.site_name || "Research site").slice(0, 120),
        event_code: eventType,
        event_type: eventType,
        event_source: "http_alarm_center",
        detection_type: "camera_alarm",
        species: "unclassified",
        status: "pending_review",
        detected_at: detectedAt.toISOString(),
        external_event_id: String(fields.event_id || fields.id || "").slice(0, 160),
        photo_uri: saved.file_uri,
        image_uri: saved.file_uri,
        photo_url: saved.file_url,
        snapshot_asset_id: saved.id,
        snapshot_error: "",
        confidence: null,
        automated_deterrence_triggered: false,
      });
      publishCameraEvent(cameraId, event);
      reply.header("Cache-Control", "no-store");
      return reply.code(201).send({ success: true, event_id: event.id, image_path: saved.file_uri, detected_at: detectedAt.toISOString() });
    } catch (error) {
      await deleteCameraSnapshot(pool, saved.id).catch(() => {});
      throw error;
    }
  });

  app.get("/api/cameras/status", { preHandler: requireAuth }, async (request) => ({ cameras: await listCameraStatuses(app, pool, request.user) }));

  app.get("/api/cameras/:id/connection", { preHandler: requireAuth }, async (request, reply) => {
    requireFarmOperator(request.user);
    reply.header("Cache-Control", "no-store");
    await authorizedCamera(pool, request.user, request.params.id);
    const row = await connectionFor(pool, request.params.id);
    const tunnel = await tunnelFor(pool, request.params.id);
    const control = tunnel ? { control: safeTunnel(tunnel) } : {};
    if (!row) return { connection: safeConnection(null), ...control };
    const status = await mediaRequest(`/v3/paths/get/${encodeURIComponent(row.path_name)}`).catch(() => null);
    const pathStatus = status?.ok ? await status.json().catch(() => ({})) : {};
    return { connection: safeConnection(row, mediaPathOnline(pathStatus)), ...control };
  });

  app.get("/api/cameras/:id/events", { preHandler: requireAuth }, async (request, reply) => {
    if (!viewerRoles.has(request.user.role)) return reply.code(403).send({ error: "Your role cannot view camera events." });
    await authorizedCamera(pool, request.user, request.params.id);
    const requestedLimit = Number(request.query.limit || 30);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(100, requestedLimit) : 30;
    const result = await pool.query(
      `SELECT id,data,created_at,updated_at FROM app_records
       WHERE entity='CameraEvent' AND data->>'camera_id'=$1
       ORDER BY created_at DESC LIMIT $2`, [String(request.params.id), limit]
    );
    return result.rows.map((row) => ({ ...row.data, id: row.id, created_date: row.created_at, updated_date: row.updated_at }));
  });

  app.get("/api/cameras/:id/events/status", { preHandler: requireAuth }, async (request, reply) => {
    if (!viewerRoles.has(request.user.role)) return reply.code(403).send({ error: "Your role cannot view camera events." });
    await authorizedCamera(pool, request.user, request.params.id);
    return cameraEventState.get(String(request.params.id)) || { status: "not_configured", last_event_at: null, last_error: "" };
  });

  app.get("/api/cameras/:id/events/ws", {
    websocket: true,
    config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    preHandler: [requireAuth, async (request, reply) => {
      if (!request.headers.origin) return reply.code(403).send({ error: "Camera event WebSocket connections require an approved browser origin." });
      if (!checkOrigin(request, reply)) return;
      if (!viewerRoles.has(request.user.role)) return reply.code(403).send({ error: "Your role cannot view camera events." });
      request.cameraRecord = await authorizedCamera(pool, request.user, request.params.id);
    }],
  }, (socket, request) => {
    const cameraId = String(request.params.id);
    const camera = request.cameraRecord;
    const sessionToken = request.cookies?.nws_session || "";
    const subscribers = cameraEventWebSocketSubscribers.get(cameraId) || new Set();
    subscribers.add(socket);
    cameraEventWebSocketSubscribers.set(cameraId, subscribers);
    socket.send(JSON.stringify({ type: "ready", data: { camera_id: cameraId, status: cameraEventState.get(cameraId)?.status || "unknown" } }));

    let checkingSession = false;
    const cleanup = () => {
      clearInterval(heartbeat);
      subscribers.delete(socket);
      if (!subscribers.size) cameraEventWebSocketSubscribers.delete(cameraId);
    };
    const heartbeat = setInterval(async () => {
      if (checkingSession) return;
      checkingSession = true;
      try {
        const claims = request.server.jwt.verify(sessionToken);
        const current = await pool.query("SELECT id,role,status,site_ids,session_version FROM app_users WHERE id=$1", [request.user.id]);
        const row = current.rows[0];
        const user = row ? { ...request.user, ...row } : null;
        if (String(claims.sub) !== String(request.user.id) || !row || row.status !== "active" || Number(claims.sv || 0) !== Number(row.session_version || 0) || !viewerRoles.has(row.role) || !(await canAccessCamera(pool, user, camera))) {
          socket.close(1008, "Session or camera access expired");
          cleanup();
          return;
        }
        if (socket.readyState === 1) socket.ping();
      } catch {
        socket.close(1008, "Session validation failed");
        cleanup();
      } finally {
        checkingSession = false;
      }
    }, 20000);
    socket.on("close", cleanup);
    socket.on("error", cleanup);
  });

  app.get("/api/cameras/:id/events/live", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    if (!viewerRoles.has(request.user.role)) return reply.code(403).send({ error: "Your role cannot view camera events." });
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const cameraId = String(request.params.id);
    const sessionToken = request.cookies?.nws_session || "";
    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    });
    response.write(`event: ready\ndata: ${JSON.stringify({ camera_id: cameraId, status: cameraEventState.get(cameraId)?.status || "unknown" })}\n\n`);
    const subscribers = cameraEventSubscribers.get(cameraId) || new Set();
    subscribers.add(response);
    cameraEventSubscribers.set(cameraId, subscribers);
    let checkingSession = false;
    const cleanup = () => {
      clearInterval(heartbeat);
      subscribers.delete(response);
      if (!subscribers.size) cameraEventSubscribers.delete(cameraId);
    };
    const heartbeat = setInterval(async () => {
      if (checkingSession) return;
      checkingSession = true;
      try {
        const claims = request.server.jwt.verify(sessionToken);
        const current = await pool.query("SELECT id,role,status,site_ids,session_version FROM app_users WHERE id=$1", [request.user.id]);
        const row = current.rows[0];
        const user = row ? { ...request.user, ...row } : null;
        if (!claims || String(claims.sub) !== String(request.user.id) || !row || row.status !== "active" || Number(claims.sv || 0) !== Number(row.session_version || 0) || !viewerRoles.has(row.role) || !(await canAccessCamera(pool, user, camera))) {
          cleanup();
          response.end();
          return;
        }
        response.write(": keep-alive\n\n");
      } catch {
        cleanup();
        response.end();
      } finally {
        checkingSession = false;
      }
    }, 20000);
    response.once("close", cleanup);
    response.once("error", cleanup);
  });

  app.get("/api/cameras/dolynk/devices", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 30, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    const [devices, registered] = await Promise.all([
      dolynk.listDevices(),
      pool.query("SELECT device_id FROM dolynk_camera_profiles"),
    ]);
    const added = new Set(registered.rows.map((row) => row.device_id));
    reply.header("Cache-Control", "no-store");
    return devices.map((device) => ({ ...device, added: added.has(device.device_id) }));
  });

  app.post("/api/cameras/dolynk", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 8, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    if (!dolynkConfigured()) throw httpError(503, "DoLynk Developer credentials are not configured on the server.");
    const name = String(request.body?.name || "").trim();
    const siteId = String(request.body?.site_id || "");
    const deviceId = String(request.body?.device_id || "").trim();
    if (!name || name.length > 120 || !/^[A-Za-z0-9]{1,120}$/.test(deviceId)) throw httpError(400, "Enter a camera name and an alphanumeric DoLynk device ID.");
    const site = siteId ? await getRecord(pool, "Site", siteId) : null;
    if (siteId && !site) throw httpError(400, "This research site no longer exists.");
    try {
      const camera = await registerDoLynkCamera(pool, { deviceId, name, site, actorId: request.user.id });
      await pool.query("DELETE FROM dolynk_ignored_devices WHERE device_id=$1", [deviceId]);
      return reply.code(201).send({ camera });
    } catch (error) {
      if (error.code === "23505") throw httpError(409, "This DoLynk device is already registered.");
      throw error;
    }
  });

  // Adds a set-up camera to the DoLynk account using the serial number on its sticker.
  app.post("/api/cameras/dolynk/bind", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 5, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    if (!dolynkConfigured()) throw httpError(503, "DoLynk Developer credentials are not configured on the server.");
    const deviceId = String(request.body?.device_id || "").trim().toUpperCase();
    const name = String(request.body?.name || "").trim();
    const model = String(request.body?.model || "").trim().slice(0, 80);
    const password = String(request.body?.password || "");
    if (!/^[A-Z0-9]{6,120}$/.test(deviceId)) throw httpError(400, "Enter the serial number (SN) printed on the camera sticker.");
    if (!name || name.length > 120) throw httpError(400, "Enter a name for the camera.");
    if (!password || password.length > 128) throw httpError(400, "Enter the camera password.");
    const camera = await bindDoLynkCamera(pool, dolynk, { deviceId, password, model, name, actorId: request.user.id });
    getDiscovery(pool).sync().catch(() => {}); // Refreshes the online state.
    return reply.code(201).send({ camera });
  });

  app.post("/api/cameras/dolynk/sync", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    if (!dolynkConfigured()) throw httpError(503, "DoLynk Developer credentials are not configured on the server.");
    return getDiscovery(pool).sync();
  });

  app.post("/api/cameras/test-connection", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 8, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const body = request.body || {};
    const site = await getRecord(pool, "Site", String(body.site_id || ""));
    if (!site) return reply.code(400).send({ error: "Select an existing research site first." });
    if (!canReadRecord(request.user, "Site", site)) return reply.code(403).send({ error: "You do not have access to this site's camera network." });
    const connection = normalizeConnection(body.connection);
    const existingCamera = body.camera_id ? await authorizedCamera(pool, request.user, String(body.camera_id)) : null;
    if (existingCamera && String(existingCamera.site_id) !== String(site.id)) return reply.code(400).send({ error: "The selected site must match this camera's site." });
    const previous = existingCamera ? await connectionFor(pool, existingCamera.id) : null;
    if (!connection.password && previous && !connection.allow_no_auth) connection.password = decryptPassword(previous);
    else if (!connection.password && !connection.allow_no_auth) return reply.code(400).send({ error: "Enter the camera password or confirm that this stream has no password." });
    let result;
    try {
      result = await probeWithMediaMTX(connection);
    } catch (error) {
      if (previous) {
        await pool.query("UPDATE camera_connections SET last_test_status='failed',last_test_at=now(),last_error=$2,updated_at=now() WHERE camera_id=$1", [existingCamera.id, String(error.message || "Connection test failed").slice(0, 300)]).catch(() => {});
      }
      await addAudit(request.user.id, "camera.connection.test", "Camera", existingCamera?.id || null, {
        site_id: String(site.id), network_mode: connection.network_mode, protocol: connection.protocol,
        network_label: connection.network_label, result: "failed",
      }).catch(() => {});
      throw error;
    }
    if (previous) await pool.query("UPDATE camera_connections SET last_test_status='passed',last_test_at=now(),last_error='',updated_at=now() WHERE camera_id=$1", [existingCamera.id]);
    await addAudit(request.user.id, "camera.connection.test", "Camera", null, {
      site_id: String(site.id), network_mode: connection.network_mode, protocol: connection.protocol,
      network_label: connection.network_label, result: "passed",
    });
    return result;
  });

  app.post("/api/cameras/setup", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 8, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const body = request.body || {};
    const metadata = body.camera && typeof body.camera === "object" ? body.camera : {};
    const name = String(metadata.name || "").trim();
    const siteId = String(metadata.site_id || "");
    const site = await getRecord(pool, "Site", siteId);
    if (!name || !site) return reply.code(400).send({ error: "Camera name and an existing research site are required." });
    if (!canReadRecord(request.user, "Site", site)) return reply.code(403).send({ error: "You do not have access to this site's camera network." });
    const requestedLabel = String(metadata.camera_id || "").trim();
    const cameraLabel = (requestedLabel || `CAM-${randomUUID().slice(0, 8).toUpperCase()}`).slice(0, 80);
    const duplicateLabel = await pool.query("SELECT 1 FROM app_records WHERE entity='Camera' AND data->>'camera_id'=$1 LIMIT 1", [cameraLabel]);
    if (duplicateLabel.rowCount) return reply.code(409).send({ error: "That camera label is already in use. Choose a unique label." });
    encryptionKey();
    const connection = normalizeConnection(body.connection);
    requireSupportedPtzAdapter(metadata, connection.ptz_enabled);
    requireSupportedDahuaCamera(metadata, connection.event_listener_enabled, "event listener");
    requireSupportedDahuaCamera(metadata, connection.siren_control_enabled, "manual siren");
    requireSupportedDahuaCamera(metadata, connection.light_control_enabled, "manual warning light");
    if (!connection.password && !connection.allow_no_auth) return reply.code(400).send({ error: "Enter the camera password or confirm that this stream has no password." });
    const test = await probeWithMediaMTX(connection);

    const id = randomUUID();
    const now = new Date().toISOString();
    const data = {
      id,
      name: name.slice(0, 120),
      camera_id: cameraLabel,
      brand: String(metadata.brand || "Generic").trim().slice(0, 80),
      model: String(metadata.model || "").trim().slice(0, 120),
      serial_number: String(metadata.serial_number || "").trim().slice(0, 120),
      site_id: siteId,
      site_name: String(site.name || "").slice(0, 120),
      ward: String(metadata.ward || site.ward || "").slice(0, 40),
      municipality: String(metadata.municipality || "Pokhara").slice(0, 80),
      district: String(metadata.district || "Kaski").slice(0, 80),
      latitude: metadata.latitude == null || metadata.latitude === "" ? null : Number(metadata.latitude),
      longitude: metadata.longitude == null || metadata.longitude === "" ? null : Number(metadata.longitude),
      installation_description: String(metadata.installation_description || "").trim().slice(0, 500),
      inventory_status: "configured",
      online_status: "unknown",
      stream_status: "configured",
      ai_status: "disabled",
      recording_enabled: false,
      audio_enabled: false,
      is_demo: false,
      created_date: now,
      created_at: now,
      updated_date: now,
      updated_at: now,
    };
    if ((data.latitude !== null && (!Number.isFinite(data.latitude) || Math.abs(data.latitude) > 90)) ||
      (data.longitude !== null && (!Number.isFinite(data.longitude) || Math.abs(data.longitude) > 180))) {
      return reply.code(400).send({ error: "Enter valid latitude and longitude values." });
    }

    const encrypted = encryptPassword(connection.password);
    const client = await pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO app_records (entity,id,data,created_by,updated_by) VALUES ('Camera',$1,$2::jsonb,$3,$3)",
        [id, JSON.stringify(data), request.user.id]
      );
      const pathName = makePathName(id);
      await client.query(
        `INSERT INTO camera_connections (camera_id,site_id,path_name,network_mode,network_label,protocol,host,port,stream_path,username,password_ciphertext,password_iv,password_tag,rtsp_transport,ptz_enabled,control_port,event_listener_enabled,audio_enabled,siren_control_enabled,light_control_enabled,state,last_test_status,last_test_at,configured_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'configured','passed',now(),$21)`,
        [id, siteId, pathName, connection.network_mode, connection.network_label, connection.protocol,
          connection.host, connection.port, connection.stream_path, connection.username,
          encrypted.ciphertext, encrypted.iv, encrypted.tag, connection.rtsp_transport,
          connection.ptz_enabled, connection.control_port, connection.event_listener_enabled, connection.audio_enabled,
          connection.siren_control_enabled, connection.light_control_enabled, request.user.id]
      );
      await client.query("COMMIT");
      committed = true;
      await addAudit(request.user.id, "camera.setup.create", "Camera", id, {
        site_id: siteId, network_mode: connection.network_mode, network_label: connection.network_label,
        protocol: connection.protocol, test: test.success ? "passed" : "failed",
      }).catch((error) => request.log.error({ err: error, cameraId: id }, "Camera setup audit write failed"));
      const stored = await connectionFor(pool, id);
      try {
        await applyStoredConnection(pool, stored);
      } catch {
        await markApply(pool, id, "apply_failed", "Camera tested successfully but MediaMTX did not accept the saved path. Retry apply from camera setup.").catch(() => {});
      }
      const record = await getRecord(pool, "Camera", id);
      const finalConnection = await connectionFor(pool, id);
      const pathStatusResponse = await mediaRequest(`/v3/paths/get/${encodeURIComponent(finalConnection.path_name)}`).catch(() => null);
      const pathStatus = pathStatusResponse?.ok ? await pathStatusResponse.json().catch(() => ({})) : {};
      return reply.code(201).send({ camera: record, connection: safeConnection(finalConnection, mediaPathOnline(pathStatus)) });
    } catch (error) {
      if (!committed) await client.query("ROLLBACK").catch(() => {});
      if (error.code === "23505") return reply.code(409).send({ error: "This camera ID or connection already exists." });
      throw error;
    } finally {
      client.release();
    }
  });

  app.put("/api/cameras/:id/connection", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 8, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const previous = await connectionFor(pool, camera.id);
    encryptionKey();
    const connection = normalizeConnection(request.body || {});
    requireSupportedPtzAdapter(camera, connection.ptz_enabled);
    requireSupportedDahuaCamera(camera, connection.event_listener_enabled, "event listener");
    requireSupportedDahuaCamera(camera, connection.siren_control_enabled, "manual siren");
    requireSupportedDahuaCamera(camera, connection.light_control_enabled, "manual warning light");
    if (!connection.password && !previous && !connection.allow_no_auth) throw httpError(400, "Enter the camera password or confirm that this stream has no password.");
    if (!connection.password && previous && !connection.allow_no_auth) connection.password = decryptPassword(previous);
    await probeWithMediaMTX(connection);
    const saved = await saveConnection(pool, camera, connection, request.user.id, previous);
    try {
      await applyStoredConnection(pool, saved);
    } catch {
      await markApply(pool, camera.id, "apply_failed", "Camera test passed, but the streaming service could not apply the path. Retry apply from this page.").catch(() => {});
    }
    await addAudit(request.user.id, "camera.connection.update", "Camera", camera.id, {
      network_mode: connection.network_mode, network_label: connection.network_label, protocol: connection.protocol,
    });
    const finalRow = await connectionFor(pool, camera.id);
    return { connection: safeConnection(finalRow) };
  });

  app.post("/api/cameras/:id/connection/apply", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 20, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const row = await connectionFor(pool, camera.id);
    if (!row) return reply.code(404).send({ error: "This camera has no connection profile yet." });
    try {
      await applyStoredConnection(pool, row);
    } catch (error) {
      await markApply(pool, camera.id, "apply_failed", "MediaMTX could not apply the saved stream path.").catch(() => {});
      throw error;
    }
    await addAudit(request.user.id, "camera.connection.apply", "Camera", camera.id);
    return { connection: safeConnection(await connectionFor(pool, camera.id)) };
  });

  app.get("/api/cameras/:id/dolynk", { preHandler: requireAuth }, async (request, reply) => {
    if (!viewerRoles.has(request.user.role)) return reply.code(403).send({ error: "Your role cannot view cameras." });
    await authorizedCamera(pool, request.user, request.params.id);
    const result = await pool.query("SELECT 1 FROM dolynk_camera_profiles WHERE camera_id=$1", [request.params.id]);
    reply.header("Cache-Control", "no-store");
    return { configured: result.rowCount > 0, talk: result.rowCount > 0 && dolynkAudioEnabled() };
  });

  app.get("/api/my-cameras", { preHandler: requireAuth }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const result = await pool.query(
      `SELECT r.id,r.data->>'name' AS name,d.device_id FROM camera_owners o
       JOIN app_records r ON r.entity='Camera' AND r.id=o.camera_id
       LEFT JOIN dolynk_camera_profiles d ON d.camera_id=r.id
       WHERE o.user_id=$1 ORDER BY name,r.id`, [request.user.id]
    );
    return Promise.all(result.rows.map(async (row) => ({
      id: row.id, name: row.name, snapshot_at: row.device_id ? await snapshots.time(row.id) : null, online: row.device_id ? discovery?.isOnline(row.device_id) ?? null : null,
      controls: Boolean(row.device_id), talk: Boolean(row.device_id) && dolynkAudioEnabled(),
    })));
  });

  // The last picture from a DoLynk camera, shown while its video starts.
  app.get("/api/cameras/:id/snapshot", { preHandler: requireAuth }, async (request, reply) => {
    if (!viewerRoles.has(request.user.role)) return reply.code(403).send({ error: "Your role cannot view cameras." });
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const picture = await snapshots.read(camera.id);
    reply.header("Cache-Control", "no-store");
    if (!picture) return reply.code(404).send({ error: "This camera has no picture yet." });
    return reply.type("image/jpeg").send(picture);
  });

  // Polled by the player after requesting a viewing token, until video is flowing.
  app.get("/api/cameras/:id/stream", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    if (!viewerRoles.has(request.user.role)) return reply.code(403).send({ error: "Your role cannot view live camera streams." });
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    reply.header("Cache-Control", "no-store");
    const publisher = await pool.query("SELECT path_name FROM camera_publish_credentials WHERE camera_id=$1", [camera.id]);
    const paths = publisher.rowCount ? await relayPaths() : null;
    return { ready: paths?.get(publisher.rows[0]?.path_name)?.ready === true, error: streams?.error(camera.id) || "" };
  });

  registerCameraOwnerRoutes(app, pool, requireAuth, checkOrigin, { onAccessRemoved: (cameraId) => disconnectCamera(pool, cameraId) });

  app.get("/api/cameras/:id/talk", {
    websocket: true,
    config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    preHandler: [requireAuth, async (request, reply) => {
      if (!request.headers.origin) return reply.code(403).send({ error: "Talking requires an approved browser origin." });
      if (!checkOrigin(request, reply)) return;
      requireFarmOperator(request.user);
      if (!dolynkConfigured() || !dolynkAudioEnabled()) throw httpError(503, "Camera audio is not enabled on this server.");
      const camera = await authorizedCamera(pool, request.user, request.params.id);
      const profile = await pool.query("SELECT device_id FROM dolynk_camera_profiles WHERE camera_id=$1", [camera.id]);
      if (!profile.rowCount) throw httpError(409, "This camera does not support talking.");
      request.talkDevice = { cameraId: String(camera.id), deviceId: profile.rows[0].device_id };
    }],
  }, (socket, request) => {
    if (talkRelay.connect(socket, { ...request.talkDevice, log: (message) => request.log.info({ cameraId: request.talkDevice.cameraId, message }, "Camera talk") })) {
      addAudit(request.user.id, "camera.dolynk.talk", "Camera", request.talkDevice.cameraId).catch(() => {});
    }
  });

  // "step" nudges the camera. "start" keeps it moving while a button is held, and "stop" ends that.
  // Each movement ends by itself, so a lost "stop" cannot leave the camera turning.
  app.post("/api/cameras/:id/control/dolynk-ptz", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    requireFarmOperator(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const result = await pool.query("SELECT device_id FROM dolynk_camera_profiles WHERE camera_id=$1", [camera.id]);
    if (!result.rowCount) throw httpError(409, "This camera has no DoLynk control profile.");
    const direction = String(request.body?.direction || "");
    const operation = { Up: "0", Down: "1", Left: "2", Right: "3" }[direction];
    if (!operation) throw httpError(400, "Choose up, down, left, or right.");
    const action = String(request.body?.action || "step");
    const duration = { step: 500, start: 5000, stop: 500 }[action];
    if (!duration) throw httpError(400, "Choose step, start, or stop.");
    await dolynk.move(result.rows[0].device_id, action === "stop" ? "10" : operation, duration);
    if (action !== "stop") await addAudit(request.user.id, "camera.dolynk.ptz", "Camera", camera.id, { direction, action, duration_ms: duration }).catch(() => {});
    return { success: true, direction, action };
  });

  app.post("/api/cameras/:id/control/ptz", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    requireFarmOperator(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const connection = await controlProfileFor(pool, camera.id);
    if (!connection || !connection.enabled || connection.state !== "configured") throw httpError(409, "Apply a working camera stream route before using controls.");
    if (connection.ptz_enabled !== true) throw httpError(409, "Manual pan/tilt is not enabled for this camera. Configure it in camera setup first.");
    requireSupportedPtzAdapter(camera, true);
    if (!privateControlRoute(connection)) throw httpError(409, "Camera controls require a private VPN route or the P2P control tunnel. Public camera control ports are not allowed.");

    const body = request.body || {};
    const action = String(body.action || "").toLowerCase();
    const direction = String(body.direction || "");
    const directions = new Set(["Up", "Down", "Left", "Right", "LeftUp", "RightUp", "LeftDown", "RightDown"]);
    if (action === "preset") {
      const presetId = Number(body.preset_id || 1);
      if (!Number.isInteger(presetId) || presetId < 1 || presetId > 255) return reply.code(400).send({ error: "Preset ID must be between 1 and 255." });
      const previous = activePtzMoves.get(camera.id);
      if (previous) {
        clearTimeout(previous.timer);
        activePtzMoves.delete(camera.id);
        await cameraPtzRequest(connection, connection.password_ciphertext ? decryptPassword(connection) : "", "stop", previous.direction, previous.speed).catch(() => {});
      }
      await cameraPresetRequest(connection, connection.password_ciphertext ? decryptPassword(connection) : "", presetId);
      await addAudit(request.user.id, "camera.ptz.preset", "Camera", camera.id, { preset_id: presetId });
      return { success: true, action, preset_id: presetId };
    }
    if (!new Set(["start", "stop"]).has(action) || !directions.has(direction)) {
      return reply.code(400).send({ error: "Choose a valid pan/tilt direction and start or stop action." });
    }
    const speed = Number(body.speed || 3);
    if (!Number.isInteger(speed) || speed < 1 || speed > 5) return reply.code(400).send({ error: "Pan/tilt speed must be between 1 and 5." });
    const password = connection.password_ciphertext ? decryptPassword(connection) : "";
    const previous = activePtzMoves.get(camera.id);

    if (action === "start" && previous) {
      clearTimeout(previous.timer);
      activePtzMoves.delete(camera.id);
      await cameraPtzRequest(connection, password, "stop", previous.direction, previous.speed).catch(() => {});
    }

    await cameraPtzRequest(connection, password, action, direction, speed);
    if (action === "start") {
      const timer = setTimeout(() => {
        activePtzMoves.delete(camera.id);
        cameraPtzRequest(connection, password, "stop", direction, speed)
          .catch(() => request.log.warn({ cameraId: camera.id }, "Camera PTZ safety stop failed"));
      }, 850);
      timer.unref();
      activePtzMoves.set(camera.id, { timer, direction, speed });
    } else if (previous) {
      clearTimeout(previous.timer);
      activePtzMoves.delete(camera.id);
    }
    await addAudit(request.user.id, `camera.ptz.${action}`, "Camera", camera.id, { direction, speed });
    return { success: true, action, direction, safety_stop_ms: action === "start" ? 850 : 0 };
  });

  app.post("/api/cameras/:id/control/deterrence", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 12, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    requireFarmOperator(request.user);
    if (!checkOrigin(request, reply)) return;
    await authorizedCamera(pool, request.user, request.params.id);
    return reply.code(403).send({ error: "Siren and light controls are disabled during the research pilot." });
  });

  app.get("/api/cameras/:id/control-tunnel", { preHandler: requireAuth }, async (request, reply) => {
    requireManager(request.user);
    reply.header("Cache-Control", "no-store");
    await authorizedCamera(pool, request.user, request.params.id);
    const tunnel = await tunnelFor(pool, request.params.id);
    const range = parsePortRange(process.env.CAMERA_P2P_PORT_RANGE);
    return { enabled: p2pEnabled(), port_range: range, deterrence_allowed: deterrenceAllowed(), tunnel: tunnel ? safeTunnel(tunnel) : null };
  });

  app.put("/api/cameras/:id/control-tunnel", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 8, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    requireSupportedDahuaCamera(camera, true, "P2P control tunnel");
    encryptionKey();
    const profile = normalizeTunnelProfile(request.body || {});
    const previous = await tunnelFor(pool, camera.id);
    const password = profile.password || (previous ? decryptPassword(previous) : "");
    if (!password) throw httpError(400, "Enter the camera control account password.");
    const encrypted = encryptPassword(password);
    let row;
    try {
      const result = await pool.query(
        `INSERT INTO camera_control_tunnels (camera_id,bridge_port,username,password_ciphertext,password_iv,password_tag,ptz_enabled,siren_control_enabled,light_control_enabled,configured_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (camera_id) DO UPDATE SET bridge_port=EXCLUDED.bridge_port, username=EXCLUDED.username,
           password_ciphertext=EXCLUDED.password_ciphertext, password_iv=EXCLUDED.password_iv, password_tag=EXCLUDED.password_tag,
           ptz_enabled=EXCLUDED.ptz_enabled, siren_control_enabled=EXCLUDED.siren_control_enabled,
           light_control_enabled=EXCLUDED.light_control_enabled, configured_by=EXCLUDED.configured_by, updated_at=now()
         RETURNING *`,
        [camera.id, profile.bridge_port, profile.username, encrypted.ciphertext, encrypted.iv, encrypted.tag,
          profile.ptz_enabled, profile.siren_control_enabled, profile.light_control_enabled, request.user.id]
      );
      row = result.rows[0];
    } catch (error) {
      if (error.code === "23505") throw httpError(409, "That tunnel port is already assigned to another camera.");
      throw error;
    }
    await addAudit(request.user.id, "camera.control_tunnel.update", "Camera", camera.id, {
      bridge_port: profile.bridge_port, ptz: profile.ptz_enabled, siren: profile.siren_control_enabled, light: profile.light_control_enabled,
    });
    return { tunnel: safeTunnel(row) };
  });

  app.post("/api/cameras/:id/control-tunnel/test", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const tunnel = await tunnelFor(pool, camera.id);
    if (!tunnel) throw httpError(404, "This camera has no P2P control tunnel profile yet.");
    // Read-only identity query: confirms the tunnel, the camera account and Digest auth without moving anything.
    const response = await dahuaGet(tunnelAsConnection(tunnel), decryptPassword(tunnel), "/cgi-bin/magicBox.cgi?action=getDeviceType", 8000);
    const text = (await response.text().catch(() => "")).trim().slice(0, 120);
    await addAudit(request.user.id, "camera.control_tunnel.test", "Camera", camera.id, { result: "passed" });
    return { success: true, device: text };
  });

  app.delete("/api/cameras/:id/control-tunnel", { preHandler: requireAuth }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    await pool.query("DELETE FROM camera_control_tunnels WHERE camera_id=$1", [camera.id]);
    await addAudit(request.user.id, "camera.control_tunnel.delete", "Camera", camera.id);
    return reply.code(204).send();
  });

  app.delete("/api/cameras/:id/connection", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const row = await connectionFor(pool, camera.id);
    if (row) await deleteMediaPath(row.path_name);
    await pool.query("DELETE FROM camera_connections WHERE camera_id=$1", [camera.id]);
    await addAudit(request.user.id, "camera.connection.remove", "Camera", camera.id);
    return { success: true };
  });

  app.post("/api/cameras/:id/events/webhook-credentials", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 5, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const secret = createOneTimeSecret();
    await pool.query(
      `INSERT INTO camera_event_webhook_credentials (camera_id,token_hash,created_by,created_at,last_used_at)
       VALUES ($1,$2,$3,now(),NULL)
       ON CONFLICT (camera_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,created_by=EXCLUDED.created_by,created_at=now(),last_used_at=NULL`,
      [camera.id, hashOneTimeSecret(secret), request.user.id]
    );
    const origin = String(process.env.APP_ORIGIN || "").split(",")[0].trim().replace(/\/$/, "");
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send({
      endpoint: `${origin}/api/v1/camera/events`,
      auth: "HTTP Basic",
      username: camera.id,
      password: secret,
      note: "This password is shown once. Rotate it here if it is lost or exposed.",
    });
  });

  app.post("/api/cameras/:id/rtmp-credentials", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 5, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    requireManager(request.user);
    if (!checkOrigin(request, reply)) return;
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const cloud = await pool.query("SELECT 1 FROM dolynk_camera_profiles WHERE camera_id=$1", [camera.id]);
    if (cloud.rowCount) throw httpError(409, "This DoLynk camera uses a managed publisher; its credentials cannot be rotated here.");
    const secret = createOneTimeSecret();
    await pool.query(
      `INSERT INTO camera_publish_credentials (camera_id,path_name,token_hash,created_by,created_at)
       VALUES ($1,$2,$3,$4,now())
       ON CONFLICT (camera_id) DO UPDATE SET path_name=EXCLUDED.path_name,token_hash=EXCLUDED.token_hash,created_by=EXCLUDED.created_by,created_at=now()`,
      [camera.id, `${makePathName(camera.id)}_rtmp`, hashOneTimeSecret(secret), request.user.id]
    );
    const pathName = `${makePathName(camera.id)}_rtmp`;
    const host = String(process.env.CAMERA_RTMP_PUBLIC_HOST || "wildlifemanagement.nicnepal.org").trim();
    const publishUrl = `rtmp://${host}:1935/${pathName}?user=${encodeURIComponent(camera.id)}&pass=${encodeURIComponent(secret)}`;
    reply.header("Cache-Control", "no-store");
    return reply.code(201).send({
      path: pathName,
      username: camera.id,
      password: secret,
      publish_url: publishUrl,
      note: "This password is shown once. Standard RTMP on port 1935 is unencrypted; use only on a trusted VPN or where the camera supports RTMPS.",
    });
  });

  app.post("/api/cameras/:id/view-token", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 30, timeWindow: "10 minutes" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    if (!viewerRoles.has(request.user.role)) return reply.code(403).send({ error: "Your role cannot view live camera streams." });
    const camera = await authorizedCamera(pool, request.user, request.params.id);
    const connection = await connectionFor(pool, camera.id);
    const publisher = await pool.query("SELECT p.path_name, d.camera_id IS NOT NULL AS is_dolynk FROM camera_publish_credentials p LEFT JOIN dolynk_camera_profiles d ON d.camera_id=p.camera_id WHERE p.camera_id=$1", [camera.id]);
    const pathName = publisher.rows[0]?.path_name || connection?.path_name;
    if (!pathName || (!publisher.rowCount && (connection.state !== "configured" || !connection.enabled))) {
      return reply.code(409).send({ error: "This camera stream has not been applied to the server." });
    }
    const onDemand = publisher.rows[0]?.is_dolynk === true;
    if (onDemand) {
      if (!streams) throw httpError(503, "The camera streaming service is starting. Try again shortly.");
      streams.want(String(camera.id));
      void reconcileStreams();
    }
    const token = request.server.jwt.sign({
      sub: String(request.user.id), purpose: "camera_stream", camera_id: camera.id, path_name: pathName,
    }, { expiresIn: "30m" });
    reply.header("Cache-Control", "no-store");
    return {
      whep_url: `/media/${pathName}/whep`,
      hls_url: `/hls/${pathName}/index.m3u8`,
      token,
      expires_in: 1800,
      on_demand: onDemand,
      audio_enabled: publisher.rowCount ? publisher.rows[0].is_dolynk && dolynkAudioEnabled() : cameraAudioAvailable(connection),
    };
  });

  app.post("/api/cameras/media-auth", async (request, reply) => {
    const body = request.body || {};
    if (body.action === "api") {
      const expectedUser = Buffer.from(String(process.env.MEDIAMTX_API_USER || ""));
      const expectedPassword = Buffer.from(String(process.env.MEDIAMTX_API_PASSWORD || ""));
      const suppliedUser = Buffer.from(String(body.user || ""));
      const suppliedPassword = Buffer.from(String(body.password || ""));
      const userMatches = expectedUser.length > 0 && suppliedUser.length === expectedUser.length && timingSafeEqual(suppliedUser, expectedUser);
      const passwordMatches = expectedPassword.length >= 32 && suppliedPassword.length === expectedPassword.length && timingSafeEqual(suppliedPassword, expectedPassword);
      if (userMatches && passwordMatches) return reply.code(200).send({ status: "ok" });
      return reply.code(401).send({ status: "error" });
    }
    if (body.action === "publish" && body.protocol === "rtmp") {
      const cameraId = String(body.user || "");
      const credentials = await pool.query("SELECT token_hash,path_name FROM camera_publish_credentials WHERE camera_id=$1", [cameraId]);
      const camera = credentials.rowCount ? await getRecord(pool, "Camera", cameraId) : null;
      const expectedPath = credentials.rows[0]?.path_name || "";
      if (!camera || String(body.path || "") !== expectedPath || !matchesOneTimeSecret(body.password, credentials.rows[0].token_hash)) {
        return reply.code(401).send({ status: "error" });
      }
      return reply.code(200).send({ status: "ok" });
    }
    const streamToken = body.token;
    if (streamToken && ["publish", "read"].includes(body.action)) {
      let claims;
      try { claims = request.server.jwt.verify(String(streamToken)); } catch { return reply.code(401).send({ status: "error" }); }
      if (claims.purpose === "wlms_app_call_media") {
        if (body.protocol !== "webrtc") return reply.code(401).send({ status: "error" });
        const callResult = await pool.query(
          "SELECT id, status, operator_user_id, expires_at FROM app_call_sessions WHERE id = $1",
          [claims.call_id]
        );
        const call = callResult.rows[0];
        if (!authorizeCallMediaRequest({
          claims,
          action: String(body.action || ""),
          protocol: String(body.protocol || ""),
          path: String(body.path || ""),
          call,
        })) return reply.code(401).send({ status: "error" });
        return reply.code(200).send({ status: "ok", expireAt: new Date(Number(claims.exp) * 1000).toISOString() });
      }
    }
    if (!streamToken || body.action !== "read" || !["webrtc", "hls"].includes(body.protocol)) return reply.code(401).send({ status: "error" });
    let claims;
    try { claims = request.server.jwt.verify(String(streamToken)); } catch { return reply.code(401).send({ status: "error" }); }
    if (claims.purpose !== "camera_stream" || claims.path_name !== body.path) return reply.code(401).send({ status: "error" });
    const camera = await getRecord(pool, "Camera", String(claims.camera_id || ""));
    const result = await pool.query(
      `SELECT u.id,u.role,u.status,u.site_ids,COALESCE(c.path_name,p.path_name) AS path_name,
         COALESCE(c.enabled,p.camera_id IS NOT NULL,false) AS enabled,
         COALESCE(c.state,'configured') AS state
       FROM app_users u
       LEFT JOIN camera_connections c ON c.camera_id=$2 AND c.path_name=$3
       LEFT JOIN camera_publish_credentials p ON p.camera_id=$2 AND p.path_name=$3
       WHERE u.id=$1 AND (c.camera_id IS NOT NULL OR p.camera_id IS NOT NULL)`,
      [claims.sub, String(claims.camera_id || ""), String(body.path || "")]
    );
    if (!camera || !result.rowCount) return reply.code(401).send({ status: "error" });
    const user = result.rows[0];
    if (user.status !== "active" || !viewerRoles.has(user.role) || !user.enabled || user.state !== "configured" ||
      user.path_name !== body.path || !(await canAccessCamera(pool, user, camera))) {
      return reply.code(401).send({ status: "error" });
    }
    return reply.code(200).send({ status: "ok", expireAt: new Date(Number(claims.exp) * 1000).toISOString() });
  });
}

let reconcilePromise = null;
export function startCameraEngine(app, pool) {
  streams = createStreamSupervisor({
    maxStreams: Math.max(1, Number(process.env.DOLYNK_MAX_STREAMS) || 4),
    getPaths: relayPaths,
    deletePath: deleteMediaPath,
    onError: (cameraId) => app.log.warn({ cameraId }, "DoLynk publisher could not start; check media relay and server configuration"),
    async ensurePath(pathName) {
      const path = encodeURIComponent(pathName);
      const current = await mediaRequest(`/v3/config/paths/get/${path}`);
      if (current.ok) return;
      const created = await mediaRequest(`/v3/config/paths/add/${path}`, { method: "POST", body: JSON.stringify({ source: "publisher" }) });
      if (!created.ok) throw new Error("Could not configure publisher path.");
    },
    startWorker: (row) => spawn("python3", [dolynkPublisher], {
      stdio: ["ignore", "ignore", "pipe"],
      env: {
        PATH: process.env.PATH || "", PYTHONUNBUFFERED: "1",
        DOLYNK_PRODUCT_ID: process.env.DOLYNK_PRODUCT_ID,
        DOLYNK_ACCESS_KEY: process.env.DOLYNK_ACCESS_KEY,
        DOLYNK_SECRET_ACCESS_KEY: process.env.DOLYNK_SECRET_ACCESS_KEY,
        DOLYNK_AUDIO_ENABLED: dolynkAudioEnabled() ? "true" : "false",
        DOLYNK_SNAPSHOT_FILE: savedSnapshots.target(row.camera_id),
        DOLYNK_DEVICE_ID: row.device_id, DOLYNK_MEDIAMTX_PATH: row.path_name,
        DOLYNK_MEDIAMTX_HOST: process.env.DOLYNK_MEDIAMTX_HOST || "mediamtx",
        DOLYNK_MEDIAMTX_PORT: process.env.DOLYNK_MEDIAMTX_PORT || "1935",
        DOLYNK_PUBLISH_USER: row.camera_id, DOLYNK_PUBLISH_PASSWORD: decryptPassword(row),
      },
    }),
  });
  // Runs are chained so a viewer who arrives mid-run is picked up by the next one.
  let streamRun = Promise.resolve();
  reconcileStreams = () => {
    streamRun = streamRun.then(async () => {
      const result = dolynkConfigured() ? await pool.query(
        `SELECT d.*,p.path_name FROM dolynk_camera_profiles d
         JOIN camera_publish_credentials p ON p.camera_id=d.camera_id`
      ) : { rows: [] };
      await streams.reconcile(result.rows);
    }).catch(() => app.log.warn("DoLynk publisher reconciliation failed"));
    return streamRun;
  };
  const removeOldSnapshots = async () => {
    const result = await pool.query("SELECT camera_id FROM dolynk_camera_profiles");
    await savedSnapshots.prune(result.rows.map((row) => row.camera_id));
  };
  const discover = () => {
    removeOldSnapshots().catch(() => app.log.warn("Could not remove old camera pictures"));
    if (!dolynkConfigured()) return;
    getDiscovery(pool).sync()
      .then(({ added }) => { if (added) app.log.info({ added }, "Added cameras from the DoLynk account"); })
      .catch((error) => app.log.warn({ message: error.message }, "Could not read cameras from the DoLynk account"));
  };
  const reconcileEvents = async () => {
    const result = await pool.query(
      `SELECT c.*,r.data FROM camera_connections c JOIN app_records r ON r.id=c.camera_id AND r.entity='Camera'
       WHERE c.enabled=true AND c.state='configured' AND c.event_listener_enabled=true AND c.network_mode='vpn_routed'`
    );
    const desired = new Map();
    for (const row of result.rows) {
      const camera = { ...row.data, id: row.camera_id };
      if (!/dahua/i.test(`${camera.brand || ""} ${camera.model || ""}`)) continue;
      desired.set(String(row.camera_id), { camera, row });
    }
    for (const [cameraId, entry] of desired) {
      if (eventWorkers.has(cameraId)) continue;
      const controller = new AbortController();
      const worker = { controller };
      eventWorkers.set(cameraId, worker);
      void runCameraEventListener(app, pool, entry.camera, entry.row, controller.signal)
        .catch((error) => app.log.error({ cameraId, message: error.message }, "Camera event worker stopped unexpectedly"))
        .finally(() => {
          if (eventWorkers.get(cameraId) === worker) eventWorkers.delete(cameraId);
        });
    }
    for (const [cameraId, worker] of eventWorkers) {
      if (!desired.has(cameraId)) {
        worker.controller.abort();
        eventWorkers.delete(cameraId);
      }
    }
  };
  const reconcile = async () => {
    if (reconcilePromise) return reconcilePromise;
    reconcilePromise = (async () => {
      try {
        const result = await pool.query("SELECT * FROM camera_connections WHERE enabled=true AND state IN ('configured','apply_failed') ORDER BY created_at");
        for (const row of result.rows) {
          try {
            const current = await mediaRequest(`/v3/config/paths/get/${encodeURIComponent(row.path_name)}`);
            if (current.ok && row.state !== "apply_failed") continue;
            await applyStoredConnection(pool, row);
          } catch {
            app.log.warn({ cameraId: row.camera_id }, "Camera stream path reconciliation failed");
          }
        }
      } finally {
        await reconcileEvents().catch((error) => app.log.warn({ message: error.message }, "Camera event worker reconciliation failed"));
        await reconcileStreams();
      }
    })().finally(() => { reconcilePromise = null; });
    return reconcilePromise;
  };
  void reconcile();
  discover();
  const discoveryTimer = setInterval(discover, 5 * 60 * 1000);
  discoveryTimer.unref();
  const timer = setInterval(() => { void reconcile(); }, 10000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    talkRelay.closeAll();
    clearInterval(discoveryTimer);
    streams.stopAll();
    for (const worker of eventWorkers.values()) worker.controller.abort();
    eventWorkers.clear();
    for (const subscribers of cameraEventSubscribers.values()) for (const response of subscribers) response.end();
    cameraEventSubscribers.clear();
    for (const subscribers of cameraEventWebSocketSubscribers.values()) for (const socket of subscribers) socket.close(1001, "Camera service is restarting");
    cameraEventWebSocketSubscribers.clear();

  };
}

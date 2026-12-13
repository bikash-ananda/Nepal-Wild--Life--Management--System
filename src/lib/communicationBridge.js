const BRIDGE_NAME = "WLMSNativeCommunication";
const BRIDGE_VERSION = 1;

function nativeBridge() {
  if (typeof window === "undefined") return null;
  const bridge = window[BRIDGE_NAME];
  if (!bridge || bridge.version !== BRIDGE_VERSION) return null;
  return bridge;
}

export function getCommunicationCapabilities() {
  const bridge = nativeBridge();
  if (!bridge) return { available: false, platform: "web", bridge_version: null, transports: [], reason: "Native mobile communication is not installed in this browser/PWA." };
  const capabilities = typeof bridge.getCapabilities === "function" ? bridge.getCapabilities() : null;
  if (!capabilities || typeof capabilities !== "object") {
    return { available: false, platform: "native", bridge_version: bridge.version, transports: [], reason: "Native bridge did not provide a valid capability response." };
  }
  return {
    available: true,
    platform: String(capabilities.platform || "native"),
    bridge_version: bridge.version,
    transports: Array.isArray(capabilities.transports) ? capabilities.transports : [],
    reason: "",
  };
}

export async function startNearbyDiscovery(options = {}) {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.startDiscovery !== "function") return { ok: false, code: "NATIVE_BRIDGE_UNAVAILABLE", message: "Nearby radio discovery requires the WLMS Android app." };
  return bridge.startDiscovery(options);
}

export async function connectNearbyPeer(peerId) {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.connectPeer !== "function") return { ok: false, code: "NATIVE_BRIDGE_UNAVAILABLE", message: "Nearby peer connections require the WLMS Android app." };
  if (!peerId || typeof peerId !== "string") return { ok: false, code: "INVALID_PEER_ID", message: "A valid nearby peer ID is required." };
  return bridge.connectPeer(peerId);
}

export async function sendNearbyEnvelope(peerId, envelope) {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.sendEnvelope !== "function") return { ok: false, code: "NATIVE_BRIDGE_UNAVAILABLE", message: "Offline mesh transport is not available in this browser/PWA." };
  if (!peerId || typeof peerId !== "string" || !envelope || typeof envelope !== "object") return { ok: false, code: "INVALID_MESSAGE", message: "A peer ID and message envelope are required." };
  return bridge.sendEnvelope(peerId, envelope);
}

export async function stopNearbyDiscovery() {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.stopDiscovery !== "function") return { ok: true, skipped: true };
  return bridge.stopDiscovery();
}

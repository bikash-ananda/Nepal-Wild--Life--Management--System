const BRIDGE_NAME = "WLMSNativeCommunication";
const BRIDGE_VERSION = 1;
let registeredNativePlugin = null;

function nativeBridge() {
  if (typeof window === "undefined") return null;

  // Retain the versioned legacy adapter for deterministic unit tests and
  // compatible host shells while the Capacitor project is being integrated.
  const legacy = window[BRIDGE_NAME];
  if (legacy) {
    if (legacy.version !== BRIDGE_VERSION) return null;
    return { plugin: legacy, native: false, version: legacy.version };
  }

  // Capacitor exposes registerPlugin on its native global. Register lazily so
  // ordinary browsers/PWAs never import or simulate a native radio transport.
  const capacitor = window.Capacitor;
  if (typeof capacitor?.isNativePlatform !== "function" ||
      !capacitor.isNativePlatform() ||
      typeof capacitor.registerPlugin !== "function") return null;

  registeredNativePlugin ??= capacitor.registerPlugin(BRIDGE_NAME);
  return { plugin: registeredNativePlugin, native: true, version: BRIDGE_VERSION };
}

function unavailable(message = "Nearby radio discovery requires the WLMS Android app.") {
  return { ok: false, code: "NATIVE_BRIDGE_UNAVAILABLE", message };
}

function normalizeCapabilities(capabilities, version) {
  if (!capabilities || typeof capabilities !== "object") {
    return {
      available: false,
      platform: "native",
      bridge_version: version,
      transports: [],
      reason: "Native bridge did not provide a valid capability response.",
    };
  }
  return {
    available: true,
    platform: String(capabilities.platform || "native"),
    bridge_version: Number(capabilities.bridge_version || version),
    radio_available: capabilities.radio_available === true || (capabilities.radio_available === undefined && Array.isArray(capabilities.transports) && capabilities.transports.length > 0),
    transports: Array.isArray(capabilities.transports) ? capabilities.transports : [],
    reason: String(capabilities.reason || ""),
  };
}

export function getCommunicationCapabilities() {
  const bridge = nativeBridge();
  if (!bridge) {
    return {
      available: false,
      platform: "web",
      bridge_version: null,
      radio_available: false,
      transports: [],
      reason: "Native mobile communication is not installed in this browser/PWA.",
    };
  }

  // The old host adapter is synchronous. Capacitor plugin calls are async;
  // use getCommunicationCapabilitiesAsync for their authoritative response.
  if (bridge.native) {
    return {
      available: true,
      platform: "android",
      bridge_version: bridge.version,
      radio_available: false,
      transports: [],
      reason: "Native bridge detected; radio capability check is pending.",
    };
  }
  const capabilities = typeof bridge.plugin.getCapabilities === "function"
    ? bridge.plugin.getCapabilities()
    : null;
  return normalizeCapabilities(capabilities, bridge.version);
}

export async function getCommunicationCapabilitiesAsync() {
  const bridge = nativeBridge();
  if (!bridge) return getCommunicationCapabilities();
  if (typeof bridge.plugin.getCapabilities !== "function") {
    return normalizeCapabilities(null, bridge.version);
  }
  try {
    return normalizeCapabilities(await bridge.plugin.getCapabilities(), bridge.version);
  } catch {
    return {
      available: false,
      platform: bridge.native ? "android" : "native",
      bridge_version: bridge.version,
      radio_available: false,
      transports: [],
      reason: "Native capability query failed.",
    };
  }
}

export async function startNearbyDiscovery(options = {}) {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.plugin.startDiscovery !== "function") {
    return unavailable();
  }
  return bridge.plugin.startDiscovery(options);
}

export async function connectNearbyPeer(peerId) {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.plugin.connectPeer !== "function") {
    return unavailable("Nearby peer connections require the WLMS Android app.");
  }
  if (!peerId || typeof peerId !== "string") {
    return { ok: false, code: "INVALID_PEER_ID", message: "A valid nearby peer ID is required." };
  }
  return bridge.plugin.connectPeer({ peerId });
}

export async function sendNearbyEnvelope(peerId, envelope) {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.plugin.sendEnvelope !== "function") {
    return unavailable("Offline mesh transport is not available in this browser/PWA.");
  }
  if (!peerId || typeof peerId !== "string" || !envelope || typeof envelope !== "object") {
    return { ok: false, code: "INVALID_MESSAGE", message: "A peer ID and message envelope are required." };
  }
  return bridge.plugin.sendEnvelope({ peerId, envelope });
}

export async function stopNearbyDiscovery() {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.plugin.stopDiscovery !== "function") {
    return { ok: true, skipped: true };
  }
  return bridge.plugin.stopDiscovery();
}


/** Query native secure-storage readiness without claiming SOS E2E encryption. */
export async function getCryptoCapabilitiesAsync() {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.plugin.getCryptoCapabilities !== "function") {
    return {
      available: false,
      storage_key_initialized: false,
      e2e_encryption_available: false,
      reason: "Secure native crypto storage is unavailable in this browser/PWA.",
    };
  }
  try {
    return await bridge.plugin.getCryptoCapabilities();
  } catch {
    return {
      available: false,
      storage_key_initialized: false,
      e2e_encryption_available: false,
      reason: "Native crypto capability query failed.",
    };
  }
}

/** Initialize only the Android Keystore wrapping key and verify an AEAD round-trip. */
export async function initializeCryptoStorage() {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.plugin.initializeCryptoStorage !== "function") {
    return {
      ok: false,
      code: "NATIVE_CRYPTO_UNAVAILABLE",
      e2e_encryption_available: false,
    };
  }
  try {
    return await bridge.plugin.initializeCryptoStorage();
  } catch {
    return {
      ok: false,
      code: "CRYPTO_STORAGE_UNAVAILABLE",
      e2e_encryption_available: false,
    };
  }
}

export async function getDeviceEnrollmentIdentity() {
  const bridge = nativeBridge();
  if (!bridge?.native || typeof bridge.plugin.getDeviceEnrollmentIdentity !== "function") {
    return { ok: false, code: "NATIVE_DEVICE_IDENTITY_UNAVAILABLE", message: "Device enrollment requires the WLMS Android app." };
  }
  try { return await bridge.plugin.getDeviceEnrollmentIdentity(); }
  catch { return { ok: false, code: "DEVICE_IDENTITY_UNAVAILABLE", message: "Native device identity is unavailable." }; }
}

export async function signDeviceEnrollmentChallenge(challenge) {
  const bridge = nativeBridge();
  if (!bridge?.native || typeof bridge.plugin.signDeviceEnrollmentChallenge !== "function") {
    return { ok: false, code: "NATIVE_DEVICE_SIGNING_UNAVAILABLE", message: "Native device signing is unavailable." };
  }
  try { return await bridge.plugin.signDeviceEnrollmentChallenge(challenge); }
  catch { return { ok: false, code: "DEVICE_ENROLLMENT_SIGNING_FAILED", message: "Device enrollment proof could not be signed." }; }
}


/** Verify issuer-signed response-team key material in the native app only. */
export async function verifyResponseTeamKeyBundle(bundle) {
  const bridge = nativeBridge();
  if (!bridge?.native || typeof bridge.plugin.verifyResponseTeamKeyBundle !== "function") {
    return { verified: false, code: "NATIVE_TRUST_VERIFIER_UNAVAILABLE" };
  }
  try { return await bridge.plugin.verifyResponseTeamKeyBundle(bundle); }
  catch { return { verified: false, code: "ISSUER_SIGNATURE_INVALID" }; }
}

/** Verify the signed, time-bounded revocation snapshot using the pinned issuer. */
export async function verifyResponseTeamRevocationSnapshot(snapshot) {
  const bridge = nativeBridge();
  if (!bridge?.native || typeof bridge.plugin.verifyResponseTeamRevocationSnapshot !== "function") {
    return { verified: false, code: "NATIVE_TRUST_VERIFIER_UNAVAILABLE" };
  }
  try { return await bridge.plugin.verifyResponseTeamRevocationSnapshot(snapshot); }
  catch { return { verified: false, code: "REVOCATION_SNAPSHOT_INVALID" }; }
}

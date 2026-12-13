import test from "node:test";
import assert from "node:assert/strict";
import {
  connectNearbyPeer,
  getCommunicationCapabilities,
  getCommunicationCapabilitiesAsync,
  getCryptoCapabilitiesAsync,
  initializeCryptoStorage,
  getDeviceEnrollmentIdentity,
  signDeviceEnrollmentChallenge,
  sendNearbyEnvelope,
  startNearbyDiscovery,
  stopNearbyDiscovery,
} from "./communicationBridge.js";

test("PWA reports native radio features as unavailable instead of pretending to mesh", async () => {
  const capabilities = getCommunicationCapabilities();
  assert.equal(capabilities.available, false);
  assert.equal(capabilities.platform, "web");
  assert.deepEqual(capabilities.transports, []);
  assert.equal((await startNearbyDiscovery()).code, "NATIVE_BRIDGE_UNAVAILABLE");
  assert.equal((await connectNearbyPeer("peer-a")).code, "NATIVE_BRIDGE_UNAVAILABLE");
  assert.equal((await sendNearbyEnvelope("peer-a", { type: "test" })).code, "NATIVE_BRIDGE_UNAVAILABLE");
  assert.equal((await stopNearbyDiscovery()).skipped, true);
  assert.equal((await getCryptoCapabilitiesAsync()).e2e_encryption_available, false);
  assert.equal((await initializeCryptoStorage()).code, "NATIVE_CRYPTO_UNAVAILABLE");
  assert.equal((await getDeviceEnrollmentIdentity()).code, "NATIVE_DEVICE_IDENTITY_UNAVAILABLE");
  assert.equal((await signDeviceEnrollmentChallenge({})).code, "NATIVE_DEVICE_SIGNING_UNAVAILABLE");
});

test("legacy versioned adapter remains compatible and rejects malformed requests", async () => {
  globalThis.window = {
    WLMSNativeCommunication: {
      version: 1,
      getCapabilities: () => ({ platform: "android", transports: ["wifi-direct"], radio_available: true }),
      connectPeer: async ({ peerId }) => ({ ok: true, peerId }),
      sendEnvelope: async ({ peerId }) => ({ ok: true, peerId }),
      startDiscovery: async () => ({ ok: true }),
      stopDiscovery: async () => ({ ok: true }),
    },
  };
  try {
    assert.equal(getCommunicationCapabilities().available, true);
    assert.equal((await connectNearbyPeer("")).code, "INVALID_PEER_ID");
    assert.equal((await sendNearbyEnvelope("peer-a", null)).code, "INVALID_MESSAGE");
    assert.deepEqual(await startNearbyDiscovery(), { ok: true });
    assert.deepEqual(await connectNearbyPeer("peer-a"), { ok: true, peerId: "peer-a" });
    assert.deepEqual(await stopNearbyDiscovery(), { ok: true });
  } finally {
    delete globalThis.window;
  }
});

test("Capacitor native plugin is registered lazily and exposes async capability checks", async () => {
  const calls = [];
  globalThis.window = {
    Capacitor: {
      isNativePlatform: () => true,
      registerPlugin: (name) => {
        calls.push(name);
        return {
          getCryptoCapabilities: async () => ({ library: "Google Tink Android", storage_key_initialized: false, e2e_encryption_available: false }),
          initializeCryptoStorage: async () => ({ ok: true, storage: "android-keystore", algorithm: "AES-256-GCM", self_test_passed: true, e2e_encryption_available: false }),
          getDeviceEnrollmentIdentity: async () => ({ ok: true, publicKeySpki: "spki", fingerprint: "f".repeat(64), platform: "android" }),
          signDeviceEnrollmentChallenge: async () => ({ signature: "sig", fingerprint: "f".repeat(64) }),
          getCapabilities: async () => ({
            bridge_version: 1,
            platform: "android",
            available: true,
            radio_available: false,
            transports: [],
            reason: "Native bridge installed; no radio transport is enabled yet.",
          }),
          startDiscovery: async () => ({ ok: false, code: "NATIVE_TRANSPORT_NOT_IMPLEMENTED" }),
          connectPeer: async () => ({ ok: false, code: "NATIVE_TRANSPORT_NOT_IMPLEMENTED" }),
          sendEnvelope: async () => ({ ok: false, code: "NATIVE_TRANSPORT_NOT_IMPLEMENTED" }),
          stopDiscovery: async () => ({ ok: true, skipped: true }),
        };
      },
    },
  };
  try {
    const immediate = getCommunicationCapabilities();
    assert.equal(immediate.available, true);
    assert.equal(immediate.radio_available, false);
    const capabilities = await getCommunicationCapabilitiesAsync();
    assert.equal(capabilities.platform, "android");
    assert.equal(capabilities.radio_available, false);
    assert.deepEqual(capabilities.transports, []);
    const crypto = await getCryptoCapabilitiesAsync();
    assert.equal(crypto.library, "Google Tink Android");
    assert.equal(crypto.e2e_encryption_available, false);
    const storage = await initializeCryptoStorage();
    assert.equal(storage.self_test_passed, true);
    assert.equal(storage.e2e_encryption_available, false);
    const identity = await getDeviceEnrollmentIdentity();
    assert.equal(identity.publicKeySpki, "spki");
    const proof = await signDeviceEnrollmentChallenge({ challengeId: "challenge" });
    assert.equal(proof.signature, "sig");
    assert.equal((await startNearbyDiscovery()).code, "NATIVE_TRANSPORT_NOT_IMPLEMENTED");
    assert.equal((await connectNearbyPeer("peer-a")).code, "NATIVE_TRANSPORT_NOT_IMPLEMENTED");
    assert.equal((await sendNearbyEnvelope("peer-a", { type: "sos" })).code, "NATIVE_TRANSPORT_NOT_IMPLEMENTED");
    assert.deepEqual(calls, ["WLMSNativeCommunication"]);
  } finally {
    delete globalThis.window;
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { connectNearbyPeer, getCommunicationCapabilities, sendNearbyEnvelope, startNearbyDiscovery, stopNearbyDiscovery } from "./communicationBridge.js";

test("PWA reports native radio features as unavailable instead of pretending to mesh", async () => {
  const capabilities = getCommunicationCapabilities();
  assert.equal(capabilities.available, false);
  assert.equal(capabilities.platform, "web");
  assert.deepEqual(capabilities.transports, []);
  assert.equal((await startNearbyDiscovery()).code, "NATIVE_BRIDGE_UNAVAILABLE");
  assert.equal((await connectNearbyPeer("peer-a")).code, "NATIVE_BRIDGE_UNAVAILABLE");
  assert.equal((await sendNearbyEnvelope("peer-a", { type: "test" })).code, "NATIVE_BRIDGE_UNAVAILABLE");
  assert.equal((await stopNearbyDiscovery()).skipped, true);
});

test("rejects malformed peer and envelope requests", async () => {
  globalThis.window = {
    WLMSNativeCommunication: {
      version: 1,
      getCapabilities: () => ({ platform: "android", transports: ["wifi-direct"] }),
      connectPeer: async () => ({ ok: true }),
      sendEnvelope: async () => ({ ok: true }),
      startDiscovery: async () => ({ ok: true }),
      stopDiscovery: async () => ({ ok: true }),
    },
  };
  try {
    assert.equal(getCommunicationCapabilities().available, true);
    assert.equal((await connectNearbyPeer("")).code, "INVALID_PEER_ID");
    assert.equal((await sendNearbyEnvelope("peer-a", null)).code, "INVALID_MESSAGE");
    assert.deepEqual(await startNearbyDiscovery(), { ok: true });
    assert.deepEqual(await stopNearbyDiscovery(), { ok: true });
  } finally {
    delete globalThis.window;
  }
});

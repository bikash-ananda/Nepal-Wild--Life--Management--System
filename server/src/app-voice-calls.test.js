import test from "node:test";
import assert from "node:assert/strict";
import { validateCallSignal } from "./app-voice-calls.js";

test("accepts a bounded WebRTC offer and answer", () => {
  assert.deepEqual(validateCallSignal({ type: "offer", sdp: "v=0\\r\\no=- 1 1 IN IP4 127.0.0.1" }, "offer").type, "offer");
  assert.equal(validateCallSignal({ type: "answer", sdp: "v=0\\r\\no=- 1 1 IN IP4 127.0.0.1" }, "answer").sdp.startsWith("v=0"), true);
});

test("accepts a valid ICE candidate payload", () => {
  assert.equal(validateCallSignal({ candidate: "candidate:1 1 UDP 2122260223 192.0.2.1 50000 typ host", sdpMid: "0", sdpMLineIndex: 0 }, "ice").sdpMid, "0");
});

test("rejects malformed, wrong-type and oversized signalling payloads", () => {
  assert.throws(() => validateCallSignal("not-an-object", "offer"), /Invalid call signal/);
  assert.throws(() => validateCallSignal({ sdp: "v=0" }, "offer"), /Invalid session description/);
  assert.throws(() => validateCallSignal({ candidate: 123 }, "ice"), /Invalid ICE candidate/);
  assert.throws(() => validateCallSignal({ sdp: "x".repeat(50 * 1024) }, "answer"), /too large/);
});

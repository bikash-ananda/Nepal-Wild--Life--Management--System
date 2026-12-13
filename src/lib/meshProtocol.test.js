import test from "node:test";
import assert from "node:assert/strict";
import { BoundedMeshQueue, routeMeshFrame, validateMeshFrame } from "./meshProtocol.js";

const NOW = Date.parse("2026-12-13T03:00:00.000Z");
const verifySignature = () => true;
function frame(id, overrides = {}) {
  return {
    envelope: {
      protocol_version: 1,
      message_id: id,
      origin_device_id: "origin-0001",
      destination: { type: "team", id: "team-0001" },
      priority: "team",
      created_at: new Date(NOW - 1000).toISOString(),
      expires_at: new Date(NOW + 60000).toISOString(),
      ciphertext: "opaque-ciphertext",
      signing_key_id: "key-01",
      signature: "signed-envelope",
      ...overrides.envelope,
    },
    relay: { remaining_hops: 4, visited_device_ids: [], ...overrides.relay },
  };
}

test("validates signed opaque frames and requires an injected signature verifier", () => {
  const value = frame("message-0001");
  assert.deepEqual(validateMeshFrame(value, { now: NOW, verifySignature }), { ok: true });
  assert.equal(validateMeshFrame(value, { now: NOW }).code, "VERIFIER_REQUIRED");
  assert.equal(validateMeshFrame(value, { now: NOW, verifySignature: () => false }).code, "SIGNATURE_INVALID");
});

test("rejects expired, oversized, malformed and looping relay frames", () => {
  assert.equal(validateMeshFrame(frame("message-0002", { envelope: { expires_at: new Date(NOW - 1).toISOString() } }), { now: NOW, verifySignature }).code, "EXPIRED_OR_INVALID_TIME");
  assert.equal(validateMeshFrame(frame("message-0003", { relay: { remaining_hops: 99 } }), { now: NOW, verifySignature }).code, "INVALID_HOP_LIMIT");
  assert.equal(validateMeshFrame(frame("message-0004", { relay: { visited_device_ids: ["bad id"] } }), { now: NOW, verifySignature }).code, "INVALID_RELAY_PATH");
});

test("forwards without mutating the signed envelope and prevents loops/duplicates", () => {
  const seen = new Set();
  const original = frame("message-0005");
  const result = routeMeshFrame(original, { localDeviceId: "relay-0001", localTeamIds: [], seenMessageIds: seen, now: NOW, verifySignature });
  assert.equal(result.action, "forward");
  assert.equal(result.forwarded.relay.remaining_hops, 3);
  assert.deepEqual(result.forwarded.relay.visited_device_ids, ["relay-0001"]);
  assert.equal(result.forwarded.envelope, original.envelope);
  assert.equal(routeMeshFrame(original, { localDeviceId: "relay-0002", seenMessageIds: seen, now: NOW, verifySignature }).reason, "DUPLICATE");
  const loop = frame("message-0006", { relay: { visited_device_ids: ["relay-0002"] } });
  assert.equal(routeMeshFrame(loop, { localDeviceId: "relay-0002", now: NOW, verifySignature }).reason, "LOOP_DETECTED");
});

test("delivers to an authorized team and only forwards while hop budget remains", () => {
  const result = routeMeshFrame(frame("message-0007"), { localDeviceId: "relay-0003", localTeamIds: ["team-0001"], now: NOW, verifySignature });
  assert.equal(result.action, "deliver_and_forward");
  const terminal = routeMeshFrame(frame("message-0008", { relay: { remaining_hops: 0 } }), { localDeviceId: "relay-0003", localTeamIds: ["team-0001"], now: NOW, verifySignature });
  assert.equal(terminal.action, "deliver");
  assert.equal(terminal.forward, false);
});

test("bounded queue expires records, suppresses duplicates and prioritizes SOS", () => {
  let clock = NOW;
  const queue = new BoundedMeshQueue({ maxItems: 3, maxBytes: 10000, now: () => clock });
  assert.equal(queue.enqueue(frame("message-0010")).ok, true);
  assert.equal(queue.enqueue(frame("message-0010")).duplicate, true);
  assert.equal(queue.enqueue(frame("message-0011", { envelope: { priority: "sos" } })).ok, true);
  assert.equal(queue.drain(1)[0].envelope.priority, "sos");
  assert.equal(queue.size, 2);
  clock += 120000;
  assert.equal(queue.drain().length, 0);
  assert.equal(queue.size, 0);
});

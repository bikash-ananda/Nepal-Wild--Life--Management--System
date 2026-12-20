import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizeCallMediaRequest,
  callMediaTicketTtl,
  isTerminalCallStatus,
  normalizeCallTopic,
  wlmsCallMediaPaths,
} from "./call-sessions.js";

const callId = "123e4567-e89b-42d3-a456-426614174000";
const operatorId = "5d3b0918-fd2c-4c3e-9f0a-17e44b7e9150";
const paths = wlmsCallMediaPaths(callId);
const future = new Date(Date.now() + 60_000).toISOString();
const call = { id: callId, status: "connected", operator_user_id: operatorId, expires_at: future };

test("call topics are allowlisted and terminal statuses are explicit", () => {
  assert.equal(normalizeCallTopic("wildlife_sighting"), "wildlife_sighting");
  assert.equal(normalizeCallTopic("drop-table"), "other");
  assert.equal(isTerminalCallStatus("expired"), true);
  assert.equal(isTerminalCallStatus("connected"), false);
});

test("call media paths are deterministic and require a valid UUID", () => {
  assert.deepEqual(paths, {
    caller: `wlms-call-${callId}-caller`,
    operator: `wlms-call-${callId}-operator`,
  });
  assert.equal(wlmsCallMediaPaths("not-a-call-id"), null);
});

test("call media ticket lifetime is bounded by call expiry", () => {
  assert.equal(callMediaTicketTtl(new Date(1_900_000_120_000).toISOString(), 1_900_000_000_000), 120);
  assert.equal(callMediaTicketTtl(new Date(1_900_000_000_000).toISOString(), 1_900_000_000_000), 0);
  assert.equal(callMediaTicketTtl(new Date(1_900_100_000_000).toISOString(), 1_900_000_000_000), 45 * 60);
});

test("caller ticket only publishes caller audio and reads operator audio", () => {
  const claims = { purpose: "wlms_app_call_media", call_id: callId, role: "caller", sub: callId };
  assert.equal(authorizeCallMediaRequest({ claims, action: "publish", protocol: "webrtc", path: paths.caller, call }), true);
  assert.equal(authorizeCallMediaRequest({ claims, action: "read", protocol: "webrtc", path: paths.operator, call }), true);
  assert.equal(authorizeCallMediaRequest({ claims, action: "publish", protocol: "webrtc", path: paths.operator, call }), false);
  assert.equal(authorizeCallMediaRequest({ claims, action: "read", protocol: "webrtc", path: paths.caller, call }), false);
});

test("operator ticket is bound to the assigned operator and opposite call paths", () => {
  const claims = { purpose: "wlms_app_call_media", call_id: callId, role: "operator", sub: operatorId };
  assert.equal(authorizeCallMediaRequest({ claims, action: "publish", protocol: "webrtc", path: paths.operator, call }), true);
  assert.equal(authorizeCallMediaRequest({ claims, action: "read", protocol: "webrtc", path: paths.caller, call }), true);
  assert.equal(authorizeCallMediaRequest({
    claims: { ...claims, sub: "8e8ec8fc-74f1-4555-a0b0-230682e5d002" },
    action: "publish", protocol: "webrtc", path: paths.operator, call,
  }), false);
});

test("call media authorization rejects expired, ended, wrong-protocol and wrong-purpose requests", () => {
  const claims = { purpose: "wlms_app_call_media", call_id: callId, role: "caller", sub: callId };
  assert.equal(authorizeCallMediaRequest({ claims, action: "publish", protocol: "rtmp", path: paths.caller, call }), false);
  assert.equal(authorizeCallMediaRequest({ claims: { ...claims, purpose: "camera_stream" }, action: "publish", protocol: "webrtc", path: paths.caller, call }), false);
  assert.equal(authorizeCallMediaRequest({ claims, action: "publish", protocol: "webrtc", path: paths.caller, call: { ...call, status: "ended" } }), false);
  assert.equal(authorizeCallMediaRequest({ claims, action: "publish", protocol: "webrtc", path: paths.caller, call: { ...call, expires_at: new Date(0).toISOString() } }), false);
  assert.equal(authorizeCallMediaRequest({ claims, action: "publish", protocol: "webrtc", path: `${paths.caller}-other`, call }), false);
});

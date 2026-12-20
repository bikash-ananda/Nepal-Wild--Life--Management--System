import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  buildCallIceConfiguration,
  isTerminalCallStatus,
  normalizeCallTopic,
  parseCallSignal,
} from "./call-sessions.js";

const callId = "123e4567-e89b-42d3-a456-426614174000";

test("call topics are allowlisted and terminal statuses are explicit", () => {
  assert.equal(normalizeCallTopic("wildlife_sighting"), "wildlife_sighting");
  assert.equal(normalizeCallTopic("drop-table"), "other");
  assert.equal(isTerminalCallStatus("expired"), true);
  assert.equal(isTerminalCallStatus("connected"), false);
});

test("call signaling accepts only bounded SDP, ICE, join, and hangup shapes", () => {
  assert.deepEqual(parseCallSignal(JSON.stringify({ type: "join", caller_token: "a".repeat(43) })), {
    type: "join",
    caller_token: "a".repeat(43),
  });
  assert.deepEqual(parseCallSignal(JSON.stringify({
    type: "offer",
    payload: { type: "offer", sdp: "v=0\r\n" },
  })), { type: "offer", payload: { type: "offer", sdp: "v=0\r\n" } });
  assert.deepEqual(parseCallSignal(JSON.stringify({
    type: "ice",
    payload: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 },
  })), {
    type: "ice",
    payload: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 },
  });
  assert.deepEqual(parseCallSignal(JSON.stringify({ type: "hangup", payload: { anything: true } })), {
    type: "hangup",
    payload: {},
  });
  assert.equal(parseCallSignal(JSON.stringify({ type: "join", caller_token: "short" })), null);
  assert.equal(parseCallSignal(JSON.stringify({ type: "offer", payload: { type: "offer", sdp: "x".repeat(16001) } })), null);
  assert.equal(parseCallSignal(JSON.stringify({ type: "ice", payload: { candidate: "candidate:1", sdpMLineIndex: 256 } })), null);
  assert.equal(parseCallSignal(JSON.stringify({ type: "admin_sql", payload: {} })), null);
  assert.equal(parseCallSignal("x".repeat(18001)), null);
});

test("TURN credentials are short-lived, call-bound, and never reveal the shared secret", () => {
  const secret = "test-shared-turn-secret-with-32-bytes";
  const nowSeconds = 1900000000;
  const config = buildCallIceConfiguration({
    callId,
    stunUrls: "stun:stun.example.invalid:3478,https://not-stun.example",
    turnUrls: "turn:turn.example.invalid:3478?transport=udp,turns:turn.example.invalid:5349",
    turnSecret: secret,
    nowSeconds,
  });
  assert.equal(config.relay_configured, true);
  assert.equal(config.ice_servers.length, 2);
  const turn = config.ice_servers[1];
  assert.deepEqual(turn.urls, ["turn:turn.example.invalid:3478?transport=udp", "turns:turn.example.invalid:5349"]);
  assert.equal(turn.username, `${nowSeconds + 3600}:${callId}`);
  assert.equal(turn.credential, createHmac("sha1", secret).update(turn.username).digest("base64"));
  assert.equal(JSON.stringify(config).includes(secret), false);
});

test("TURN is not advertised until a sufficiently long shared secret is configured", () => {
  const config = buildCallIceConfiguration({
    callId,
    turnUrls: "turn:turn.example.invalid:3478",
    turnSecret: "too-short",
    nowSeconds: 1900000000,
  });
  assert.equal(config.relay_configured, false);
  assert.deepEqual(config.ice_servers, []);
});

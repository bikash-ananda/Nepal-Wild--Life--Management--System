import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { parseX25519PublicKey } from "../src/response-team-keys.js";

test("accepts a canonical X25519 SPKI public key and fingerprints it", () => {
  const pair = generateKeyPairSync("x25519");
  const encoded = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
  const parsed = parseX25519PublicKey(encoded);
  assert.equal(parsed.der.length, 44);
  assert.match(parsed.fingerprint, /^[a-f0-9]{64}$/);
});

test("rejects malformed, non-X25519 and non-canonical key encodings", () => {
  assert.throws(() => parseX25519PublicKey("bad"));
  const pair = generateKeyPairSync("ed25519");
  const encoded = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
  assert.throws(() => parseX25519PublicKey(encoded), /X25519/);
  assert.throws(() => parseX25519PublicKey(encoded + " "));
});

import { authorizedTeam } from "../src/response-team-keys.js";

test("response-team access is derived only from authenticated server-side site membership", () => {
  const denied = { calls: [], code(value) { this.status = value; return this; }, send(value) { this.body = value; return this; } };
  assert.equal(authorizedTeam({ user: { id: "member-1", role: "field_worker", site_ids: ["site-a"] } }, denied, "site-b"), false);
  assert.equal(denied.status, 403);
  const allowedReply = { code() { return this; }, send() { return this; } };
  assert.equal(authorizedTeam({ user: { id: "member-1", role: "field_worker", site_ids: ["site-a"] } }, allowedReply, "site-a"), true);
  assert.equal(authorizedTeam({ user: { id: "admin-1", role: "admin", site_ids: [] } }, allowedReply, "site-b"), true);
});

test("rejects malformed response-team identifiers before querying data", () => {
  const reply = { code(value) { this.status = value; return this; }, send(value) { this.body = value; return this; } };
  assert.equal(authorizedTeam({ user: { role: "admin" } }, reply, "../other-team"), false);
  assert.equal(reply.status, 400);
});

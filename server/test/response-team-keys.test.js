import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { parseX25519PublicKey, buildResponseTeamKeyBundleMessage, verifyResponseTeamKeyBundleSignature } from "../src/response-team-keys.js";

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

test("offline issuer signature binds team, version, both keys and validity window", () => {
  const issuer = generateKeyPairSync("ed25519");
  const issuedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
  const fields = {
    teamId: "site-pokhara-21",
    keyVersion: 1,
    hpkeFingerprint: "a".repeat(64),
    signingFingerprint: "b".repeat(64),
    issuedAt,
    expiresAt,
  };
  const message = buildResponseTeamKeyBundleMessage(fields);
  const signature = sign(null, message, issuer.privateKey).toString("base64");
  assert.equal(verifyResponseTeamKeyBundleSignature({ publicKey: issuer.publicKey, signature, message }), true);
  const tampered = buildResponseTeamKeyBundleMessage({ ...fields, teamId: "another-site" });
  assert.equal(verifyResponseTeamKeyBundleSignature({ publicKey: issuer.publicKey, signature, message: tampered }), false);
  assert.throws(() => buildResponseTeamKeyBundleMessage({ ...fields, expiresAt: issuedAt }));
});

test("offline issuer signature verifier rejects malformed signatures", () => {
  const issuer = generateKeyPairSync("ed25519");
  assert.equal(verifyResponseTeamKeyBundleSignature({
    publicKey: issuer.publicKey,
    signature: "not-base64",
    message: Buffer.from("message"),
  }), false);
});


test("offline issuer signs a canonical revocation snapshot with a bounded freshness window", async () => {
  const { buildResponseTeamRevocationSnapshotMessage } = await import("../src/response-team-keys.js");
  const issuer = generateKeyPairSync("ed25519");
  const issuedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  const entries = [{
    keyId: "a3d6b2c1-9e7f-4d5a-8b6c-2f3e4d5a6b7c",
    keyVersion: 1, hpkeFingerprint: "a".repeat(64), signingFingerprint: "b".repeat(64),
    status: "revoked", revokedAt: issuedAt, expiresAt,
  }];
  const message = buildResponseTeamRevocationSnapshotMessage({ teamId: "site-pokhara-21", snapshotVersion: 1, issuedAt, expiresAt, entries });
  const signature = sign(null, message, issuer.privateKey).toString("base64");
  assert.equal(verifyResponseTeamKeyBundleSignature({ publicKey: issuer.publicKey, signature, message }), true);
  const changed = buildResponseTeamRevocationSnapshotMessage({
    teamId: "site-pokhara-21", snapshotVersion: 1, issuedAt, expiresAt,
    entries: [{ ...entries[0], status: "active", revokedAt: null }],
  });
  assert.equal(verifyResponseTeamKeyBundleSignature({ publicKey: issuer.publicKey, signature, message: changed }), false);
  assert.throws(() => buildResponseTeamRevocationSnapshotMessage({
    teamId: "site-pokhara-21", snapshotVersion: 1, issuedAt,
    expiresAt: new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString(), entries,
  }), /freshness window/);
});

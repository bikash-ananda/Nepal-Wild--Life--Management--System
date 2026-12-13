import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { buildSosEnvelopeMessage, verifySosEnvelopeSignature } from "./sos.js";

const uuid = "8c9f1f22-4c9a-4b20-9f2d-1f4a21e8a011";
const teamId = "site-pokhara-21";
const deviceId = "a3d6b2c1-9e7f-4d5a-8b6c-2f3e4d5a6b7c";
const keyId = "b4e7c3d2-0f8a-4e6b-9c7d-3a4f5e6b7c8d";

function fixture() {
  const keys = generateKeyPairSync("ed25519");
  const occurredAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const ciphertextSha256 = "a".repeat(64);
  const fields = { eventId: uuid, teamId, deviceId, keyId, keyVersion: 3, occurredAt, expiresAt, ciphertextSha256 };
  const message = buildSosEnvelopeMessage(fields);
  const signature = sign(null, message, keys.privateKey).toString("base64");
  return { keys, fields, message, signature };
}

test("SOS envelope signature binds event, team, device, recipient key, version, expiry and ciphertext hash", () => {
  const value = fixture();
  assert.equal(verifySosEnvelopeSignature(value.keys.publicKey, value.signature, value.message), true);
  const changed = buildSosEnvelopeMessage({ ...value.fields, teamId: "another-site" });
  assert.equal(verifySosEnvelopeSignature(value.keys.publicKey, value.signature, changed), false);
  const changedCiphertext = buildSosEnvelopeMessage({ ...value.fields, ciphertextSha256: "b".repeat(64) });
  assert.equal(verifySosEnvelopeSignature(value.keys.publicKey, value.signature, changedCiphertext), false);
});

test("rejects malformed identifiers, unsupported versions and non-canonical timestamps", () => {
  const value = fixture();
  assert.throws(() => buildSosEnvelopeMessage({ ...value.fields, teamId: "../other" }), /metadata is invalid/);
  assert.throws(() => buildSosEnvelopeMessage({ ...value.fields, keyVersion: 0 }), /metadata is invalid/);
  assert.throws(() => buildSosEnvelopeMessage({ ...value.fields, occurredAt: "2026-12-13T00:00:00Z" }), /canonical UTC/);
});

test("rejects SOS validity windows longer than 24 hours", () => {
  const occurredAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString();
  assert.throws(() => buildSosEnvelopeMessage({
    eventId: uuid, teamId, deviceId, keyId, keyVersion: 1,
    occurredAt, expiresAt, ciphertextSha256: "c".repeat(64),
  }), /validity window/);
});

test("signature verifier fails closed for malformed signature", () => {
  const value = fixture();
  assert.equal(verifySosEnvelopeSignature(value.keys.publicKey, "not-base64", value.message), false);
});

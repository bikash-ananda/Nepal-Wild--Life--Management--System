import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  buildDeviceEnrollmentMessage,
  parseEd25519PublicKey,
  verifyDeviceEnrollmentProof,
} from "../src/device-registry.js";

function fixture() {
  const pair = generateKeyPairSync("ed25519");
  const publicKeySpki = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
  const parsed = parseEd25519PublicKey(publicKeySpki);
  const fields = {
    userId: "00000000-0000-4000-8000-000000000001",
    challengeId: "00000000-0000-4000-8000-000000000002",
    nonce: Buffer.alloc(32, 7).toString("base64"),
    fingerprint: parsed.fingerprint,
    expiresAt: "2026-12-13T04:00:00.000Z",
  };
  const message = buildDeviceEnrollmentMessage(fields);
  return { pair, publicKeySpki, parsed, fields, message };
}

test("accepts a valid Ed25519 SPKI key and binds its SHA-256 fingerprint", () => {
  const f = fixture();
  assert.equal(f.parsed.key.asymmetricKeyType, "ed25519");
  assert.match(f.parsed.fingerprint, /^[a-f0-9]{64}$/);
});

test("rejects malformed, non-Ed25519 and non-canonical public key encodings", () => {
  assert.throws(() => parseEd25519PublicKey("not-base64"));
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rsaSpki = rsa.publicKey.export({ format: "der", type: "spki" }).toString("base64");
  assert.throws(() => parseEd25519PublicKey(rsaSpki), /Ed25519/);
  assert.throws(() => parseEd25519PublicKey(fixture().publicKeySpki + " "));
});

test("verifies proof-of-possession and rejects altered messages/signatures", () => {
  const f = fixture();
  const signature = sign(null, f.message, f.pair.privateKey).toString("base64");
  assert.equal(verifyDeviceEnrollmentProof({ publicKey: f.parsed.key, signature, message: f.message }), true);
  assert.equal(verifyDeviceEnrollmentProof({
    publicKey: f.parsed.key,
    signature,
    message: Buffer.from(f.message.toString() + "\ntampered"),
  }), false);
  assert.equal(verifyDeviceEnrollmentProof({
    publicKey: f.parsed.key,
    signature: Buffer.alloc(64).toString("base64"),
    message: f.message,
  }), false);
});

test("enrollment message binds account, challenge, nonce, fingerprint and expiry", () => {
  const f = fixture();
  const altered = buildDeviceEnrollmentMessage({ ...f.fields, userId: "another-user" });
  assert.notDeepEqual(altered, f.message);
});

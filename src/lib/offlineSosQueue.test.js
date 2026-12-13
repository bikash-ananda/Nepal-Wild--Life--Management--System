import test from "node:test";
import assert from "node:assert/strict";
import { normalizeEncryptedSosEnvelope, sosReceiptMatches } from "./offlineSosQueue.js";

const envelope = {
  eventId: "8c9f1f22-4c9a-4b20-9f2d-1f4a21e8a011",
  teamId: "site-pokhara-21",
  deviceId: "a3d6b2c1-9e7f-4d5a-8b6c-2f3e4d5a6b7c",
  keyId: "b4e7c3d2-0f8a-4e6b-9c7d-3a4f5e6b7c8d",
  keyVersion: 2,
  occurredAt: "2026-12-13T03:00:00.000Z",
  expiresAt: "2026-12-13T04:00:00.000Z",
  ciphertext: "AQIDBA==",
  signature: "c2lnbmF0dXJl",
};

test("normalizes and stores only the encrypted SOS envelope", () => {
  const item = normalizeEncryptedSosEnvelope(envelope);
  assert.equal(item.status, "queued");
  assert.equal(item.ciphertext, envelope.ciphertext);
  assert.equal(item.signature, envelope.signature);
  assert.equal(item.teamId, envelope.teamId);
  assert.equal("message" in item, false);
  assert.equal("location" in item, false);
});

test("rejects plaintext fields and invalid envelope identifiers", () => {
  assert.throws(() => normalizeEncryptedSosEnvelope({ ...envelope, message: "private SOS" }), /Only ciphertext/);
  assert.throws(() => normalizeEncryptedSosEnvelope({ ...envelope, eventId: "bad" }), /encrypted SOS envelope/);
  assert.throws(() => normalizeEncryptedSosEnvelope({ ...envelope, expiresAt: "2026-12-15T04:00:00.000Z" }), /within 24 hours/);
});

test("server receipt must match event ID, ciphertext hash and accepted state", () => {
  const item = normalizeEncryptedSosEnvelope(envelope);
  assert.equal(sosReceiptMatches({ eventId: item.eventId, ciphertextSha256: "a".repeat(64), status: "server_accepted" }, item, "a".repeat(64)), true);
  assert.equal(sosReceiptMatches({ eventId: item.eventId, ciphertextSha256: "b".repeat(64), status: "server_accepted" }, item, "a".repeat(64)), false);
  assert.equal(sosReceiptMatches({ eventId: item.eventId, ciphertextSha256: "a".repeat(64), status: "queued" }, item, "a".repeat(64)), false);
});

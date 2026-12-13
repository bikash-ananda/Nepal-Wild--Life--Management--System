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

import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { emailVerificationTokenHash, publicUser, verifyEmailToken } from "./auth.js";

test("email verification token hashes are deterministic SHA-256 values", () => {
  const token = "a".repeat(64);
  assert.equal(emailVerificationTokenHash(token), createHash("sha256").update(token).digest("hex"));
  assert.notEqual(emailVerificationTokenHash(token), token);
});

test("malformed verification tokens are rejected without acquiring a database connection", async () => {
  let connected = false;
  const result = await verifyEmailToken({ connect() { connected = true; throw new Error("should not connect"); } }, "not-a-token");
  assert.equal(result, null);
  assert.equal(connected, false);
});

test("a valid verification link activates the account once and records email verification", async () => {
  const token = "b".repeat(64);
  const tokenHash = emailVerificationTokenHash(token);
  const state = { consumed: false, status: "pending", emailVerified: false, released: false };
  const client = {
    async query(sql, values = []) {
      if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rowCount: 0, rows: [] };
      if (sql.includes("SELECT t.user_id, u.email, u.role, u.status")) {
        if (values[0] !== tokenHash || state.consumed) return { rowCount: 0, rows: [] };
        return { rowCount: 1, rows: [{ user_id: "researcher-1", email: "researcher@example.com", role: "researcher", status: state.status }] };
      }
      if (sql.startsWith("UPDATE email_verification_tokens")) {
        assert.equal(values[0], tokenHash);
        state.consumed = true;
        return { rowCount: 1, rows: [] };
      }
      if (sql.startsWith("UPDATE app_users SET email_verified_at")) {
        assert.equal(values[0], "researcher-1");
        state.status = "active";
        state.emailVerified = true;
        return { rowCount: 1, rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() { state.released = true; },
  };
  const pool = { async connect() { return client; } };
  const audits = [];

  const result = await verifyEmailToken(pool, token, async (...args) => audits.push(args));
  assert.deepEqual(result, { email: "researcher@example.com", role: "researcher" });
  assert.equal(state.status, "active");
  assert.equal(state.emailVerified, true);
  assert.equal(state.consumed, true);
  assert.equal(state.released, true);
  assert.equal(audits.length, 1);
  assert.equal(await verifyEmailToken(pool, token, async () => {}), null);
});

test("public farmer account data keeps the farmer role and omits password fields", () => {
  const user = publicUser({
    id: "farmer-account-id",
    email: "farmer@example.com",
    full_name: "Test Farmer",
    role: "farmer",
    status: "active",
    site_ids: [],
    email_verified_at: "2026-12-20T00:00:00.000Z",
    password_hash: "must-not-be-returned",
  });
  assert.equal(user.role, "farmer");
  assert.equal(user.email_verified_at, "2026-12-20T00:00:00.000Z");
  assert.equal(Object.hasOwn(user, "password_hash"), false);
});

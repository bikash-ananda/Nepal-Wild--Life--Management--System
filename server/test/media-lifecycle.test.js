import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCameraSnapshotRetentionDays, deleteCameraSnapshot } from "../src/media.js";

test("camera snapshot retention is bounded and defaults safely", () => {
  assert.equal(normalizeCameraSnapshotRetentionDays(undefined), 30);
  assert.equal(normalizeCameraSnapshotRetentionDays("invalid"), 30);
  assert.equal(normalizeCameraSnapshotRetentionDays(0), 1);
  assert.equal(normalizeCameraSnapshotRetentionDays(-4), 1);
  assert.equal(normalizeCameraSnapshotRetentionDays(900), 365);
  assert.equal(normalizeCameraSnapshotRetentionDays(12.8), 12);
});

function fakePool({ referenced = false, deleteError = null } = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const statement = sql.trim();
      calls.push({ statement, params });
      if (statement === "BEGIN" || statement === "COMMIT" || statement === "ROLLBACK") {
        return { rowCount: null, rows: [] };
      }
      if (statement.startsWith("SELECT storage_key FROM media_assets")) {
        return { rowCount: 1, rows: [{ storage_key: "camera-snapshot-test-nonexistent.jpg" }] };
      }
      if (statement.startsWith("SELECT\n       EXISTS")) {
        return { rowCount: 1, rows: [{ record_reference: referenced, ai_job_reference: false }] };
      }
      if (statement.startsWith("DELETE FROM media_assets")) {
        if (deleteError) throw deleteError;
        return { rowCount: 1, rows: [{ storage_key: "camera-snapshot-test-nonexistent.jpg" }] };
      }
      throw new Error("Unexpected SQL in fake pool: " + statement);
    },
    release() { calls.push({ statement: "RELEASE", params: [] }); },
  };
  return { connect: async () => client, calls };
}

test("referenced camera media is retained", async () => {
  const pool = fakePool({ referenced: true });
  const deleted = await deleteCameraSnapshot(pool, "00000000-0000-4000-8000-000000000001");
  assert.equal(deleted, false);
  assert.equal(pool.calls.some((call) => call.statement.startsWith("DELETE FROM media_assets")), false);
  assert.ok(pool.calls.some((call) => call.statement === "COMMIT"));
});

test("unreferenced media metadata is committed before file cleanup", async () => {
  const pool = fakePool();
  const deleted = await deleteCameraSnapshot(pool, "00000000-0000-4000-8000-000000000002");
  assert.equal(deleted, true);
  const deleteIndex = pool.calls.findIndex((call) => call.statement.startsWith("DELETE FROM media_assets"));
  const commitIndex = pool.calls.findIndex((call) => call.statement === "COMMIT");
  assert.ok(deleteIndex >= 0);
  assert.ok(commitIndex > deleteIndex);
});

test("a database deletion failure rolls back before any file unlink", async () => {
  const pool = fakePool({ deleteError: new Error("foreign key restrict") });
  await assert.rejects(
    deleteCameraSnapshot(pool, "00000000-0000-4000-8000-000000000003"),
    /foreign key restrict/
  );
  assert.ok(pool.calls.some((call) => call.statement === "ROLLBACK"));
  assert.equal(pool.calls.some((call) => call.statement === "COMMIT"), false);
});

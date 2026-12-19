import test from "node:test";
import assert from "node:assert/strict";
import { deleteCameraSnapshot } from "../src/media.js";

test("camera snapshot cleanup retains an asset referenced by a record or AI job", async () => {
  const calls = [];
  const storage = { async delete(key) { calls.push(["delete", key]); } };
  const pool = {
    async query(sql, params) {
      calls.push(["query", sql, params]);
      return { rowCount: 1, rows: [] };
    },
  };
  const removed = await deleteCameraSnapshot(pool, "123e4567-e89b-42d3-a456-426614174000", storage);
  assert.equal(removed, false);
  assert.equal(calls.length, 1);
  assert.match(calls[0][1], /snapshot_asset_id/);
  assert.match(calls[0][1], /wildlife_ai_jobs/);
});

test("camera snapshot cleanup tombstones metadata before deleting unreferenced bytes", async () => {
  const calls = [];
  const storage = { async delete(key) { calls.push(["delete", key]); } };
  const pool = {
    async query(sql, params) {
      calls.push(["query", sql, params]);
      if (sql.includes("SELECT 1")) return { rowCount: 0, rows: [] };
      if (sql.includes("RETURNING COALESCE(object_key, storage_key) AS storage_key")) return { rowCount: 1, rows: [{ storage_key: "snapshot.jpg" }] };
      return { rowCount: 1, rows: [] };
    },
  };
  const removed = await deleteCameraSnapshot(pool, "123e4567-e89b-42d3-a456-426614174000", storage);
  assert.equal(removed, true);
  assert.deepEqual(calls.map((call) => call[0]), ["query", "query", "delete", "query"]);
  assert.match(calls[1][1], /storage_state='delete_pending'/);
  assert.deepEqual(calls[2], ["delete", "snapshot.jpg"]);
  assert.match(calls[3][1], /storage_state='deleted'/);
});

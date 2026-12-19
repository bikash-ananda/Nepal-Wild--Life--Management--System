import test from "node:test";
import assert from "node:assert/strict";
import { deleteCameraSnapshot } from "../src/media.js";

test("camera snapshot deletion uses object_key when it differs from legacy storage_key", async () => {
  const queries = [];
  const deleted = [];
  const pool = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes("SELECT 1")) return { rowCount: 0, rows: [] };
      if (sql.includes("UPDATE media_assets SET storage_state='delete_pending'")) {
        return { rowCount: 1, rows: [{ storage_key: "remote/path/snapshot.jpg" }] };
      }
      if (sql.includes("SET storage_state='deleted'")) return { rowCount: 1, rows: [] };
      throw new Error("Unexpected query: " + sql);
    },
  };
  const storage = { async delete(key) { deleted.push(key); } };
  assert.equal(await deleteCameraSnapshot(pool, "11111111-1111-4111-8111-111111111111", storage), true);
  assert.deepEqual(deleted, ["remote/path/snapshot.jpg"]);
  assert.match(queries[1].sql, /COALESCE\(object_key, storage_key\)/);
});

test("camera snapshot deletion retains media while a record reference exists", async () => {
  let updateCalled = false;
  const pool = {
    async query(sql) {
      if (sql.includes("SELECT 1")) return { rowCount: 1, rows: [{}] };
      updateCalled = true;
      throw new Error("metadata must not be tombstoned");
    },
  };
  const storage = { async delete() { throw new Error("object must not be deleted"); } };
  assert.equal(await deleteCameraSnapshot(pool, "11111111-1111-4111-8111-111111111111", storage), false);
  assert.equal(updateCalled, false);
});

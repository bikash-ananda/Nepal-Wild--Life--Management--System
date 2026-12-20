import test from "node:test";
import assert from "node:assert/strict";
import { saveCameraSnapshot } from "../src/media.js";

function fakeStorage() {
  const calls = [];
  return {
    calls,
    async put(key, body) {
      let size = 0;
      for await (const chunk of body) size += chunk.length;
      calls.push(["put", key, size]);
      return { size_bytes: size, sha256: "a".repeat(64), provider: "local" };
    },
    async delete(key) { calls.push(["delete", key]); },
  };
}

test("camera snapshot inserts all storage metadata with matching SQL parameters", async () => {
  const storage = fakeStorage();
  let query;
  const pool = {
    async query(sql, params) {
      query = { sql, params };
      return { rowCount: 1 };
    },
  };
  const result = await saveCameraSnapshot(pool, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), storage);

  assert.match(query.sql, /storage_provider, object_key/);
  assert.match(query.sql, /VALUES \(\$1,\$2,\$3,'image\/jpeg',\$4,\$5,'private',NULL,\$6,\$2\)/);
  assert.equal(query.params.length, 6);
  assert.equal(query.params[1], result.id + ".jpg");
  assert.equal(query.params[5], "local");
  assert.equal(result.size_bytes, 4);
  assert.equal(storage.calls[0][0], "put");
});

test("camera snapshot removes the uploaded object when metadata insert fails", async () => {
  const storage = fakeStorage();
  const pool = { async query() { throw new Error("database unavailable"); } };
  await assert.rejects(
    () => saveCameraSnapshot(pool, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), storage),
    /database unavailable/
  );
  assert.equal(storage.calls[0][0], "put");
  assert.equal(storage.calls[1][0], "delete");
  assert.equal(storage.calls[0][1], storage.calls[1][1]);
});

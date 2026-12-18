import test from "node:test";
import assert from "node:assert/strict";
import { pruneCameraSnapshots } from "../src/media.js";

test("camera event cleanup is a bounded dry-run unless apply is explicit", async () => {
  let query;
  let connected = false;
  const pool = {
    async query(sql, params) {
      query = { sql, params };
      return { rows: [{ event_id: "old-1" }, { event_id: "old-2" }] };
    },
    async connect() { connected = true; throw new Error("dry-run must not connect for writes"); },
  };

  const count = await pruneCameraSnapshots(pool, 30);
  assert.equal(count, 2);
  assert.match(query.sql, /LIMIT \$2/);
  assert.deepEqual(query.params, [30, 100]);
  assert.equal(connected, false);
});

test("camera event cleanup apply is capped at 500 and retains media", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [{ event_id: "old-1" }, { event_id: "old-2" }] };
    },
    async connect() {
      return {
        async query(sql, params) {
          calls.push({ sql, params });
          if (sql === "BEGIN" || sql === "COMMIT") return { rowCount: 0 };
          if (sql === "ROLLBACK") return { rowCount: 0 };
          return { rowCount: 1 };
        },
        release() {},
      };
    },
  };

  const count = await pruneCameraSnapshots(pool, 30, { apply: true, limit: 5000 });
  assert.equal(count, 2);
  assert.equal(calls[0].params[1], 500);
  assert.equal(calls.filter(({ sql }) => sql.startsWith("DELETE FROM app_records")).length, 2);
  assert.ok(calls.every(({ sql }) => !sql.includes("DELETE FROM media_assets")));
});

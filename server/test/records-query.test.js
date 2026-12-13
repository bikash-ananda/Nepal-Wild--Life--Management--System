import test from "node:test";
import assert from "node:assert/strict";
import { listRecords } from "../src/records.js";

test("broad in-memory fallback refuses to silently truncate national-scale entity results", async () => {
  let sqlSeen = "";
  const rows = Array.from({ length: 5001 }, (_, index) => ({
    id: String(index),
    data: { scientific_name: "Panthera tigris" },
    created_at: new Date("2026-01-01T00:00:00.000Z"),
    updated_at: new Date("2026-01-01T00:00:00.000Z"),
    created_by: null,
  }));
  const pool = {
    async query(sql) {
      sqlSeen = sql;
      return { rows };
    },
  };

  await assert.rejects(
    () => listRecords(pool, "Species", { scientific_name: "Panthera tigris" }, {}),
    (error) => error.statusCode === 422 && error.code === "WLMS_QUERY_TOO_BROAD"
  );
  assert.match(sqlSeen, /LIMIT 5001/);
});

test("filtered fallback remains compatible when the full result fits the safety window", async () => {
  const pool = {
    async query() {
      return { rows: [{
        id: "species-1",
        data: { scientific_name: "Panthera tigris" },
        created_at: new Date("2026-01-01T00:00:00.000Z"),
        updated_at: new Date("2026-01-01T00:00:00.000Z"),
        created_by: null,
      }] };
    },
  };
  const result = await listRecords(pool, "Species", { scientific_name: "Panthera tigris" }, {});
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "species-1");
});

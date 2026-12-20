import test from "node:test";
import assert from "node:assert/strict";
import { canAccessMedia } from "../src/media.js";

test("media authorization query covers camera snapshot and legacy photo references", async () => {
  let sql;
  let params;
  const pool = {
    async query(query, values) {
      sql = query;
      params = values;
      return { rows: [{ entity: "CameraEvent", id: "event-1", data: { site_id: "site-a" } }] };
    },
  };
  const allowed = await canAccessMedia(pool, {
    id: "field-1", role: "field_worker", site_ids: ["site-a"],
  }, "123e4567-e89b-42d3-a456-426614174000", null);
  assert.equal(allowed, true);
  assert.match(sql, /data->>'photo_url'/);
  assert.match(sql, /data->>'snapshot_asset_id'/);
  assert.match(sql, /data->'photos' @> jsonb_build_array\(\$2\)/);
  assert.deepEqual(params, [
    "media://123e4567-e89b-42d3-a456-426614174000",
    "/api/media/123e4567-e89b-42d3-a456-426614174000",
    "123e4567-e89b-42d3-a456-426614174000",
  ]);
});

test("media references outside assigned sites do not grant access", async () => {
  const pool = { async query() {
    return { rows: [{ entity: "CameraEvent", id: "event-2", data: { site_id: "site-b" } }] };
  } };
  const allowed = await canAccessMedia(pool, {
    id: "field-1", role: "field_worker", site_ids: ["site-a"],
  }, "123e4567-e89b-42d3-a456-426614174000", null);
  assert.equal(allowed, false);
});

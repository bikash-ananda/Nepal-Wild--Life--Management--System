import test from "node:test";
import assert from "node:assert/strict";
import { registerMediaRoutes } from "../src/media.js";

test("media reads and compatibility URL requests reject non-ready assets", async () => {
  const routes = new Map();
  const app = {
    post(path, _options, handler) { routes.set("POST " + path, handler); },
    get(path, _options, handler) { routes.set("GET " + path, handler); },
  };
  const queries = [];
  const pool = {
    async query(sql, params) {
      queries.push({ sql, params });
      return { rowCount: 0, rows: [] };
    },
  };
  registerMediaRoutes(app, pool, () => {}, () => true);

  function reply() {
    return {
      statusCode: 200,
      code(value) { this.statusCode = value; return this; },
      send(value) { this.payload = value; return value; },
    };
  }

  const id = "11111111-1111-4111-8111-111111111111";
  const signedReply = reply();
  await routes.get("POST /api/media/signed-url")(
    { body: { file_uri: "media://" + id }, user: { id: "owner" } },
    signedReply
  );
  assert.equal(signedReply.statusCode, 404);

  const mediaReply = reply();
  await routes.get("GET /api/media/:id")(
    { params: { id }, user: { id: "owner" } },
    mediaReply
  );
  assert.equal(mediaReply.statusCode, 404);
  assert.equal(queries.length, 2);
  assert.ok(queries.every(({ sql }) => /storage_state = 'ready'/.test(sql)));
});

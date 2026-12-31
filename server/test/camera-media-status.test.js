import test from "node:test";
import assert from "node:assert/strict";
import { mediaPathOnline } from "../src/cameras.js";

test("MediaMTX path readiness recognizes supported relay status fields", () => {
  assert.equal(mediaPathOnline({ ready: true }), true);
  assert.equal(mediaPathOnline({ online: true }), true);
  assert.equal(mediaPathOnline({ ready: false }), false);
  assert.equal(mediaPathOnline(null), false);
});

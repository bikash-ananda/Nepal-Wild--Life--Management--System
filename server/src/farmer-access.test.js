import assert from "node:assert/strict";
import test from "node:test";
import { canReadRecord, canReadSite, canWrite } from "./records.js";

const farmer = { id: "farmer-1", role: "farmer", site_ids: ["site-1"] };

test("farmers may submit supported wildlife and conflict reports only", () => {
  assert.equal(canWrite(farmer, "HwcCase"), true);
  assert.equal(canWrite(farmer, "Incident"), true);
  assert.equal(canWrite(farmer, "WildlifeObservation"), true);
  assert.equal(canWrite(farmer, "User"), false);
  assert.equal(canWrite(farmer, "Camera"), false);
});

test("farmers can read only records for assigned sites or their own unscoped report", () => {
  assert.equal(canReadSite(farmer, { site_id: "site-1" }), true);
  assert.equal(canReadSite(farmer, { site_id: "site-2" }), false);
  assert.equal(canReadRecord(farmer, "WildlifeObservation", { site_id: "site-2" }), false);
  assert.equal(canReadRecord(farmer, "WildlifeObservation", { reported_by: "farmer-1" }), true);
});

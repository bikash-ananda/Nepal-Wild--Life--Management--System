import test from "node:test";
import assert from "node:assert/strict";
import { canChangeRecordSite, canReadRecord, stripServerManagedRecordFields } from "../src/records.js";

test("site-scoped records are readable only within the user's assigned sites", () => {
  const user = { id: "worker-1", role: "field_worker", site_ids: ["site-a"] };
  assert.equal(canReadRecord(user, "WildlifeObservation", { id: "obs-1", site_id: "site-a" }), true);
  assert.equal(canReadRecord(user, "WildlifeObservation", { id: "obs-2", site_id: "site-b" }), false);
});

test("unscoped sensitive field reports remain owner-only for field roles", () => {
  const owner = { id: "reporter-1", role: "community_reporter", site_ids: [] };
  assert.equal(canReadRecord(owner, "HwcCase", { id: "case-1", reported_by: "reporter-1" }), true);
  assert.equal(canReadRecord(owner, "HwcCase", { id: "case-2", reported_by: "someone-else" }), false);
  assert.equal(canReadRecord({ ...owner, role: "reviewer" }, "HwcCase", { id: "case-2" }), true);
});

test("privileged records require an assigned site or an explicit unscoped reader role", () => {
  const technician = { id: "tech-1", role: "technician", site_ids: [] };
  assert.equal(canReadRecord(technician, "Camera", { id: "cam-1" }), false);
  assert.equal(canReadRecord(technician, "AIModel", { id: "model-1" }), true);
  assert.equal(canReadRecord({ ...technician, role: "reviewer" }, "VerificationSample", { id: "sample-1" }), true);
  assert.equal(canReadRecord({ ...technician, role: "field_worker" }, "VerificationSample", { id: "sample-1" }), false);
});

test("site records and site changes respect assigned site grants", () => {
  const user = { id: "worker-1", role: "field_worker", site_ids: ["site-a"] };
  assert.equal(canReadRecord(user, "Site", { id: "site-a" }), true);
  assert.equal(canReadRecord(user, "Site", { id: "site-b" }), false);
  assert.equal(canChangeRecordSite(user, { site_id: "site-a" }, { notes: "updated" }), true);
  assert.equal(canChangeRecordSite(user, { site_id: "site-a" }, { site_id: "site-b" }), false);
  assert.equal(canChangeRecordSite(user, { site_id: "site-a" }, { site_id: "site-a" }), true);
});

test("unscoped sensitive report ownership recognizes every supported owner alias", () => {
  const user = { id: "reporter-1", role: "community_reporter", site_ids: [] };
  for (const ownerField of ["reported_by", "reporter_id", "created_by", "user_id", "__created_by"]) {
    assert.equal(canReadRecord(user, "Incident", { id: "incident-1", [ownerField]: "reporter-1" }), true, ownerField);
    assert.equal(canReadRecord(user, "Incident", { id: "incident-2", [ownerField]: "another-user" }), false, ownerField);
  }
});

test("field roles cannot read or mutate another site's sensitive report", () => {
  const user = { id: "worker-1", role: "field_worker", site_ids: ["site-a"] };
  assert.equal(canReadRecord(user, "HwcCase", { id: "case-1", site_id: "site-b", reported_by: "worker-1" }), false);
  assert.equal(canReadRecord(user, "HwcCase", { id: "case-2", site_id: "site-b", created_by: "worker-1" }), false);
});

test("client payloads cannot override server-owned record ownership or timestamps", () => {
  const payload = {
    species: "Leopard", id: "client-id", created_by: "victim-user", updated_by: "victim-user",
    __created_by: "victim-user", created_date: "1900-01-01", created_at: "1900-01-01",
    updated_date: "1900-01-01", updated_at: "1900-01-01",
  };
  assert.deepEqual(stripServerManagedRecordFields(payload), { species: "Leopard", id: "client-id" });
});

test("database owner identity overrides spoofable legacy owner aliases", () => {
  const creator = { id: "creator-1", role: "community_reporter", site_ids: [] };
  const forgedReporter = { id: "victim-1", role: "community_reporter", site_ids: [] };
  const record = {
    id: "incident-1",
    reported_by: "victim-1",
    reporter_id: "victim-1",
    user_id: "victim-1",
    __created_by: "creator-1",
  };
  assert.equal(canReadRecord(creator, "Incident", record), true);
  assert.equal(canReadRecord(forgedReporter, "Incident", record), false);
});

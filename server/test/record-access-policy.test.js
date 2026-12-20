import test from "node:test";
import assert from "node:assert/strict";
import { canWrite, deleteRecord } from "../src/records.js";

test("generic audit log writes are disabled and curated dataset writes are restricted", () => {
  for (const role of ["admin", "researcher", "reviewer", "field_officer", "field_worker", "community_reporter", "technician"]) {
    assert.equal(canWrite({ role }, "AuditLog"), false, role + " must not write generic audit records");
  }
  assert.equal(canWrite({ role: "field_worker" }, "DatasetRecord"), false);
  assert.equal(canWrite({ role: "community_reporter" }, "DatasetRecord"), false);
  assert.equal(canWrite({ role: "reviewer" }, "DatasetRecord"), false);
  assert.equal(canWrite({ role: "technician" }, "DatasetRecord"), false);
  assert.equal(canWrite({ role: "admin" }, "DatasetRecord"), true);
  assert.equal(canWrite({ role: "researcher" }, "DatasetRecord"), true);
});

test("generic deletion preserves scientific, review, taxonomy and audit records", async () => {
  const protectedEntities = [
    "AnimalIndividual", "AuditLog", "CameraEvent", "ClassificationVote", "DatasetRecord",
    "DetectionEvent", "HwcCase", "Incident", "Patrol", "Prediction", "ResponseAction",
    "Species", "VerificationSample", "WildlifeObservation",
  ];
  let queryCount = 0;
  const pool = { async query() { queryCount += 1; return { rowCount: 1, rows: [{ id: "x" }] }; } };

  for (const entity of protectedEntities) {
    await assert.rejects(
      () => deleteRecord(pool, entity, "record-1"),
      (error) => error.statusCode === 409 && /protected from generic deletion/.test(error.message)
    );
  }
  assert.equal(queryCount, 0);
});

test("user accounts remain disable-only", async () => {
  const pool = { async query() { throw new Error("must not delete user rows"); } };
  await assert.rejects(
    () => deleteRecord(pool, "User", "user-1"),
    (error) => error.statusCode === 405
  );
});

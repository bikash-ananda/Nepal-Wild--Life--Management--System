import test from "node:test";
import assert from "node:assert/strict";
import {
  FIELD_EVIDENCE_SCHEMA_VERSION,
  canAdvanceFieldEvidenceState,
  toFieldEvidenceRecord,
} from "./fieldEvidenceRecord.js";

test("adapts staff field captures without mutating the source queue record", () => {
  const photoBlob = new Blob(["photo"], { type: "image/jpeg" });
  const source = {
    id: "local-1",
    capture_id: "capture-staff-1",
    created_at: "2026-12-13T02:00:00.000Z",
    photoBlob,
    latitude: 28.2,
    longitude: 83.9,
    accuracy: 12,
    captured_at: "2026-12-13T01:59:00.000Z",
  };
  const adapted = toFieldEvidenceRecord({ sourceQueue: "staff", record: source });
  assert.equal(adapted.schema_version, FIELD_EVIDENCE_SCHEMA_VERSION);
  assert.equal(adapted.capture_id, "capture-staff-1");
  assert.equal(adapted.media[0].blob, photoBlob);
  assert.equal(adapted.media[0].size_bytes, 5);
  assert.equal(adapted.location.latitude, 28.2);
  assert.equal(adapted.origin_retention, "retain_until_verified_server_receipt");
  assert.equal(source.status, undefined);
});

test("adapts public captures using their stable report ID and explicit consent metadata", () => {
  const photoBlob = new Blob(["public-photo"], { type: "image/webp" });
  const adapted = toFieldEvidenceRecord({
    sourceQueue: "public",
    record: {
      id: "public-capture-1",
      kind: "capture",
      created_at: "2026-12-13T02:00:00.000Z",
      consent_at: "2026-12-13T01:59:00.000Z",
      consent_text_version: "wlms-public-capture-v1",
      payload: { latitude: 27.7, longitude: 85.3, accuracy: 8 },
      photo_blob: photoBlob,
    },
  });
  assert.equal(adapted.capture_id, "public-capture-1");
  assert.equal(adapted.consent.policy_version, "wlms-public-capture-v1");
  assert.equal(adapted.media[0].blob, photoBlob);
});

test("does not invent GPS coordinates when metadata is absent", () => {
  const adapted = toFieldEvidenceRecord({
    sourceQueue: "public",
    record: { id: "report-2", kind: "damage", payload: {} },
  });
  assert.equal(adapted.location.latitude, null);
  assert.equal(adapted.location.longitude, null);
  assert.equal(adapted.location.source, "unavailable");
});

test("rejects unsupported queues and records without stable IDs", () => {
  assert.throws(() => toFieldEvidenceRecord({ sourceQueue: "unknown", record: {} }));
  assert.throws(() => toFieldEvidenceRecord({ sourceQueue: "public", record: { payload: {} } }));
});

test("enforces receipt-gated terminal state transitions", () => {
  assert.equal(canAdvanceFieldEvidenceState("saved_local", "queued_for_relay"), true);
  assert.equal(canAdvanceFieldEvidenceState("relaying", "gateway_uploading"), true);
  assert.equal(canAdvanceFieldEvidenceState("gateway_uploading", "server_stored"), true);
  assert.equal(canAdvanceFieldEvidenceState("relaying", "server_stored"), false);
  assert.equal(canAdvanceFieldEvidenceState("server_stored", "relaying"), false);
  assert.equal(canAdvanceFieldEvidenceState("needs_attention", "queued_for_relay"), true);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  SYNCED_RECEIPT_RETENTION_MS,
  isExpiredSyncedReport,
  minimizeSyncedCaptureRecord,
  isTerminalPhotoReportStatus,
  hasCurrentPublicCaptureConsent,
  PUBLIC_CAPTURE_CONSENT_VERSION,
} from "./offlinePublicReports.js";

test("public photo consent accepted by capture UI is accepted by the upload queue", () => {
  assert.equal(PUBLIC_CAPTURE_CONSENT_VERSION, "wlms-public-capture-v3");
  assert.equal(hasCurrentPublicCaptureConsent({
    consent: true,
    consent_at: "2026-12-17T10:00:00.000Z",
    consent_text_version: PUBLIC_CAPTURE_CONSENT_VERSION,
  }), true);
  assert.equal(hasCurrentPublicCaptureConsent({
    consent: true,
    consent_at: "2026-12-17T10:00:00.000Z",
    consent_text_version: "wlms-public-capture-v2",
  }), true);
  assert.equal(hasCurrentPublicCaptureConsent({
    consent: true,
    consent_at: "2026-12-17T10:00:00.000Z",
    consent_text_version: "wlms-public-capture-v1",
  }), false);
  assert.equal(hasCurrentPublicCaptureConsent({
    consent: false,
    consent_at: "2026-12-17T10:00:00.000Z",
    consent_text_version: PUBLIC_CAPTURE_CONSENT_VERSION,
  }), false);
});

test("only synced reports expire after the receipt retention window", () => {
  const now = Date.parse("2026-12-17T12:00:00.000Z");
  const old = new Date(now - SYNCED_RECEIPT_RETENTION_MS - 1).toISOString();
  assert.equal(isExpiredSyncedReport({ status: "synced", created_at: old }, now), true);
  assert.equal(isExpiredSyncedReport({ status: "pending", created_at: old }, now), false);
  assert.equal(isExpiredSyncedReport({ status: "retry", created_at: old }, now), false);
  assert.equal(isExpiredSyncedReport({ status: "failed", created_at: old }, now), false);
});

test("invalid timestamps are retained rather than deleted", () => {
  assert.equal(isExpiredSyncedReport({ status: "synced", created_at: "invalid" }, Date.now()), false);
});

test("synced capture keeps only the report token and report result, not field details or media references", () => {
  const record = {
    id: "capture-123",
    kind: "capture",
    status: "uploading",
    attempts: 2,
    created_at: "2026-12-17T10:00:00.000Z",
    payload: {
      report_access_token: "secret-report-token",
      latitude: 28.2,
      longitude: 83.9,
      notes: "Farmer's private note",
      submitter_name: "Farmer",
    },
    photo_uri: "media://photo-id",
    audio_uri: "media://audio-id",
    photo_blob: new Blob(["photo"]),
    audio_blob: new Blob(["audio"]),
    consent_at: "2026-12-17T10:00:00.000Z",
    consent_text_version: "v1",
    server_report: { status: "queued" },
  };
  const receipt = minimizeSyncedCaptureRecord(record);
  assert.deepEqual(receipt.payload, { report_access_token: "secret-report-token" });
  assert.equal(receipt.status, "synced");
  assert.equal(receipt.server_report.status, "queued");
  assert.equal("photo_uri" in receipt, false);
  assert.equal("audio_uri" in receipt, false);
  assert.equal("latitude" in receipt.payload, false);
  assert.equal("notes" in receipt.payload, false);
  assert.equal(receipt.photo_blob, null);
  assert.equal(receipt.audio_blob, null);
  assert.equal(receipt.consent_at, null);
});

test("non-capture records are not rewritten by the capture minimizer", () => {
  const record = { id: "damage-1", kind: "damage", status: "synced", payload: { notes: "keep" } };
  assert.equal(minimizeSyncedCaptureRecord(record), record);
});

test("AI report polling stops for every completed analysis or review state", () => {
  for (const status of ["ai_identified_unverified", "expert_review_required", "expert_verified", "failed"]) {
    assert.equal(isTerminalPhotoReportStatus(status), true, `${status} should be terminal`);
  }
  for (const status of ["queued", "running", "still_processing", "waiting_for_upload", ""]) {
    assert.equal(isTerminalPhotoReportStatus(status), false, `${status} should remain pollable`);
  }
});

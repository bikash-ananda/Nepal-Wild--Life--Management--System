export const FIELD_EVIDENCE_SCHEMA_VERSION = 1;

export const FIELD_EVIDENCE_STATES = Object.freeze([
  "saved_local",
  "queued_for_relay",
  "relaying",
  "gateway_uploading",
  "server_stored",
  "needs_attention",
]);

const MEDIA_FIELDS = {
  staff: { photo: "photoBlob", audio: "audioBlob" },
  public: { photo: "photo_blob", audio: "audio_blob" },
};

function validDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mediaDescriptor(kind, blob) {
  if (!(blob instanceof Blob)) return null;
  return {
    kind,
    blob,
    content_type: blob.type || "application/octet-stream",
    size_bytes: blob.size,
    sha256: null,
    transfer_state: "local_only",
  };
}

/**
 * Adapt an existing staff/public IndexedDB queue item into the shared,
 * versioned mesh contract. This is intentionally a pure adapter: it does not
 * open, migrate, or write either existing IndexedDB database.
 */
export function toFieldEvidenceRecord({ sourceQueue, record }) {
  if (!["staff", "public"].includes(sourceQueue)) {
    throw new Error("Unsupported field evidence source queue.");
  }
  if (!record || typeof record !== "object") {
    throw new Error("A stored capture record is required.");
  }

  const fields = MEDIA_FIELDS[sourceQueue];
  const captureId = String(sourceQueue === "staff"
    ? record.capture_id || ""
    : record.id || record.submission_id || "");
  if (!captureId) throw new Error("The original capture or submission ID is required.");

  const payload = sourceQueue === "public" ? (record.payload || {}) : record;
  const media = [
    mediaDescriptor("photo", record[fields.photo]),
    mediaDescriptor("audio", record[fields.audio]),
  ].filter(Boolean);
  if (!media.length && sourceQueue === "staff") {
    throw new Error("The staff capture has no locally stored media.");
  }

  const latitude = payload.latitude;
  const longitude = payload.longitude;
  const hasCoordinates = Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude)) &&
    latitude !== null && latitude !== "" && longitude !== null && longitude !== "";

  return {
    schema_version: FIELD_EVIDENCE_SCHEMA_VERSION,
    capture_id: captureId,
    source_queue: sourceQueue,
    source_record_id: String(record.id || captureId),
    kind: String(record.kind || (sourceQueue === "staff" ? "field_capture" : "public_capture")),
    created_at: validDate(record.created_at) || new Date().toISOString(),
    captured_at: validDate(payload.captured_at || record.created_at),
    consent: {
      recorded_at: validDate(record.consent_at || payload.consent_at),
      policy_version: record.consent_text_version || payload.consent_text_version || null,
    },
    location: {
      latitude: hasCoordinates ? Number(latitude) : null,
      longitude: hasCoordinates ? Number(longitude) : null,
      accuracy_m: Number.isFinite(Number(payload.accuracy)) ? Number(payload.accuracy) : null,
      fix_at: validDate(payload.location_captured_at || payload.gps_captured_at),
      source: hasCoordinates ? "capture_metadata" : "unavailable",
    },
    media,
    state: "saved_local",
    origin_retention: "retain_until_verified_server_receipt",
  };
}

export function canAdvanceFieldEvidenceState(current, next) {
  if (!FIELD_EVIDENCE_STATES.includes(current) || !FIELD_EVIDENCE_STATES.includes(next)) return false;
  if (current === next) return true;
  if (current === "server_stored") return false;
  if (next === "saved_local") return false;
  if (next === "server_stored") return current === "gateway_uploading";
  if (next === "needs_attention") return current !== "server_stored";
  if (current === "needs_attention") return next === "queued_for_relay" || next === "gateway_uploading";
  const transitions = {
    saved_local: ["queued_for_relay", "gateway_uploading"],
    queued_for_relay: ["relaying", "gateway_uploading"],
    relaying: ["queued_for_relay", "gateway_uploading"],
    gateway_uploading: ["queued_for_relay"],
  };
  return (transitions[current] || []).includes(next);
}

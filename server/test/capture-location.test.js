import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCaptureLocation } from "../src/functions.js";

test("capture without GPS keeps the report and records a pending location", () => {
  assert.deepEqual(normalizeCaptureLocation({ timezone: "Asia/Kathmandu" }), {
    latitude: null,
    longitude: null,
    location_accuracy_m: null,
    location_captured_at: null,
    location_status: "pending",
    location_source: "none",
    timezone: "Asia/Kathmandu",
  });
});

test("GPS provenance and capture timezone are preserved separately", () => {
  assert.deepEqual(normalizeCaptureLocation({
    latitude: "27.7",
    longitude: "85.3",
    accuracy: 18,
    location_captured_at: "2026-12-21T02:30:00.000Z",
    location_status: "stale",
    location_source: "gps",
    timezone: "Asia/Kathmandu",
  }), {
    latitude: 27.7,
    longitude: 85.3,
    location_accuracy_m: 18,
    location_captured_at: "2026-12-21T02:30:00.000Z",
    location_status: "stale",
    location_source: "gps",
    timezone: "Asia/Kathmandu",
  });
});

test("manual coordinates are marked as manual and invalid coordinate pairs are rejected", () => {
  assert.equal(normalizeCaptureLocation({ latitude: 27.7, longitude: 85.3, location_source: "manual" }).location_status, "manual");
  assert.throws(() => normalizeCaptureLocation({ latitude: 27.7 }), { statusCode: 400 });
  assert.throws(() => normalizeCaptureLocation({ latitude: 91, longitude: 85.3 }), { statusCode: 400 });
});

import test from "node:test";
import assert from "node:assert/strict";
import { createLocationManager, normalizePosition } from "./LocationManager.js";

function fixture() {
  let nextWatchId = 0;
  let now = 1_800_000_000_000;
  let intervalCallback;
  const watches = new Map();
  const cleared = [];
  const manager = createLocationManager({
    getGeolocation: () => ({
      watchPosition(success, failure, options) {
        const id = ++nextWatchId;
        watches.set(id, { success, failure, options });
        return id;
      },
      clearWatch(id) { cleared.push(id); },
      getCurrentPosition(success) {
        success({ timestamp: now, coords: { latitude: 27.7, longitude: 85.3, accuracy: 18 } });
      },
    }),
    getDocument: () => null,
    now: () => now,
    schedule: (callback) => { intervalCallback = callback; return 1; },
    cancelSchedule: () => {},
  });
  return { manager, watches, cleared, advance: (milliseconds) => { now += milliseconds; }, tick: () => intervalCallback?.() };
}

test("location snapshots mark fresh fixes and later mark them stale", () => {
  const { manager, watches, advance, tick } = fixture();
  const unsubscribe = manager.subscribe(() => {});
  const watch = watches.get(1);
  assert.equal(watch.options.enableHighAccuracy, true);
  watch.success({ timestamp: 1_800_000_000_000, coords: { latitude: 27.7, longitude: 85.3, accuracy: 18 } });
  assert.equal(manager.getSnapshot().location_status, "fresh");
  assert.equal(manager.getSnapshot().source, "gps");
  advance(3 * 60 * 1000);
  tick();
  assert.equal(manager.getSnapshot().location_status, "stale");
  unsubscribe();
});

test("location tracking stops when the last subscriber leaves", () => {
  const { manager, cleared } = fixture();
  const unsubscribe = manager.subscribe(() => {});
  unsubscribe();
  assert.deepEqual(cleared, [1]);
});

test("invalid coordinates are rejected before they can be attached to a report", () => {
  assert.throws(() => normalizePosition({ timestamp: 1, coords: { latitude: 91, longitude: 85, accuracy: 10 } }), /invalid coordinates/i);
});

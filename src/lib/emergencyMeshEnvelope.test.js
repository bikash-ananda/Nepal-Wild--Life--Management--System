import test from "node:test";
import assert from "node:assert/strict";
import { prepareEmergencyMeshEnvelope } from "./emergencyMeshEnvelope.js";

const base = {
  eventId: "sos-event-0001",
  teamId: "response-team-01",
  initiatedByUser: true,
  accountActive: true,
  teamAuthorized: true,
  occurredAt: "2026-12-13T03:00:00.000Z",
  encryptForResponseTeam: async (payload, context) => {
    assert.equal(context.purpose, "emergency-response");
    return `ciphertext:${JSON.stringify(payload)}`;
  },
};

test("SOS works without routine mesh consent flags and is encrypted for response team", async () => {
  const envelope = await prepareEmergencyMeshEnvelope(base);
  assert.equal(envelope.priority, "sos");
  assert.deepEqual(envelope.destination, { type: "team", id: "response-team-01" });
  assert.match(envelope.ciphertext, /^ciphertext:/);
  assert.equal(envelope.content_type, "application/vnd.wlms.emergency+ciphertext");
});

test("SOS never includes location unless explicitly selected in this SOS and OS permission is granted", async () => {
  const location = {
    latitude: 28.2,
    longitude: 83.98,
    accuracyMetres: 18,
    capturedAt: "2026-12-13T02:59:50.000Z",
  };
  const withoutChoice = await prepareEmergencyMeshEnvelope({
    ...base, currentLocation: location, osLocationPermissionGranted: true,
  });
  assert.equal(JSON.parse(withoutChoice.ciphertext.slice("ciphertext:".length)).location, undefined);

  const withChoice = await prepareEmergencyMeshEnvelope({
    ...base, currentLocation: location, includeCurrentLocation: true,
    osLocationPermissionGranted: true,
  });
  assert.deepEqual(JSON.parse(withChoice.ciphertext.slice("ciphertext:".length)).location, {
    latitude: 28.2,
    longitude: 83.98,
    accuracy_metres: 18,
    captured_at: "2026-12-13T02:59:50.000Z",
  });
});

test("SOS still sends when location is unavailable or denied", async () => {
  const envelope = await prepareEmergencyMeshEnvelope({
    ...base, includeCurrentLocation: true, osLocationPermissionGranted: false,
    currentLocation: null,
  });
  assert.ok(envelope.ciphertext);
  assert.equal(JSON.parse(envelope.ciphertext.slice("ciphertext:".length)).location, undefined);
});

test("SOS requires an explicit user action and an authorized team member", async () => {
  await assert.rejects(
    prepareEmergencyMeshEnvelope({ ...base, initiatedByUser: false }),
    /SOS_REQUIRES_EXPLICIT_USER_ACTION/,
  );
  await assert.rejects(
    prepareEmergencyMeshEnvelope({ ...base, teamAuthorized: false }),
    /SOS_REQUIRES_AUTHORIZED_TEAM_MEMBER/,
  );
});

test("SOS fails closed when response-team encryption is unavailable", async () => {
  await assert.rejects(
    prepareEmergencyMeshEnvelope({ ...base, encryptForResponseTeam: undefined }),
    /RESPONSE_TEAM_ENCRYPTION_REQUIRED/,
  );
});

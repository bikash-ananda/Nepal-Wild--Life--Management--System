import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateMeshPermissions,
  MESH_CONSENT_POLICY_VERSION,
} from "./meshConsentPolicy.js";

const now = Date.parse("2026-12-13T03:00:00.000Z");
const granted = (key) => ({
  [key]: {
    consented: true,
    policy_version: MESH_CONSENT_POLICY_VERSION,
    granted_at: "2026-12-13T02:00:00.000Z",
    withdrawn_at: null,
  },
});

test("no mesh capability is enabled without explicit purpose-specific consent", () => {
  const permissions = evaluateMeshPermissions({
    accountActive: true,
    teamAuthorized: true,
    now,
  });
  assert.deepEqual(permissions, {
    canDiscoverPeers: false,
    canSharePresence: false,
    canShareLocation: false,
    canRelayMessages: false,
    canRelayMedia: false,
    canActAsInternetGateway: false,
    canInitiateSOS: true,
    canAttachLocationToSOS: false,
  });
});

test("offline relay consent does not imply location, media or gateway consent", () => {
  const permissions = evaluateMeshPermissions({
    accountActive: true,
    teamAuthorized: true,
    consents: granted("offline_relay"),
    now,
  });
  assert.equal(permissions.canRelayMessages, true);
  assert.equal(permissions.canRelayMedia, false);
  assert.equal(permissions.canActAsInternetGateway, false);
  assert.equal(permissions.canShareLocation, false);
  assert.equal(permissions.canDiscoverPeers, false);
});

test("media and gateway require their own consent in addition to relay consent", () => {
  const consents = {
    ...granted("offline_relay"),
    ...granted("media_relay"),
    ...granted("internet_gateway"),
  };
  const permissions = evaluateMeshPermissions({
    accountActive: true,
    teamAuthorized: true,
    consents,
    now,
  });
  assert.equal(permissions.canRelayMedia, true);
  assert.equal(permissions.canActAsInternetGateway, true);
});

test("location sharing is independent; routine location opt-in does not silently attach GPS to SOS", () => {
  const permissions = evaluateMeshPermissions({
    accountActive: true,
    teamAuthorized: true,
    consents: granted("location_sharing"),
    now,
  });
  assert.equal(permissions.canInitiateSOS, true);
  assert.equal(permissions.canShareLocation, true);
  assert.equal(permissions.canAttachLocationToSOS, false);
  assert.equal(permissions.canRelayMessages, false);
});

test("withdrawn, stale-policy, future and malformed consent are denied", () => {
  const consents = {
    offline_relay: { ...granted("offline_relay").offline_relay, withdrawn_at: "2026-12-13T02:30:00.000Z" },
    location_sharing: { ...granted("location_sharing").location_sharing, policy_version: "old-policy" },
    internet_gateway: { ...granted("internet_gateway").internet_gateway, granted_at: "2026-12-13T04:00:00.000Z" },
    media_relay: { consented: true, policy_version: MESH_CONSENT_POLICY_VERSION, granted_at: "not-a-date" },
  };
  const permissions = evaluateMeshPermissions({
    accountActive: true,
    teamAuthorized: true,
    consents,
    now,
  });
  assert.equal(permissions.canRelayMessages, false);
  assert.equal(permissions.canShareLocation, false);
  assert.equal(permissions.canActAsInternetGateway, false);
  assert.equal(permissions.canRelayMedia, false);
});

test("inactive or unauthorized accounts cannot use any mesh capability", () => {
  const consents = {
    ...granted("team_presence"),
    ...granted("location_sharing"),
    ...granted("offline_relay"),
    ...granted("media_relay"),
    ...granted("internet_gateway"),
  };
  for (const context of [
    { accountActive: false, teamAuthorized: true },
    { accountActive: true, teamAuthorized: false },
  ]) {
    const permissions = evaluateMeshPermissions({ ...context, consents, now });
    assert.equal(permissions.canDiscoverPeers, false);
    assert.equal(permissions.canShareLocation, false);
    assert.equal(permissions.canRelayMessages, false);
    assert.equal(permissions.canRelayMedia, false);
    assert.equal(permissions.canActAsInternetGateway, false);
    assert.equal(permissions.canInitiateSOS, false);
  }
});

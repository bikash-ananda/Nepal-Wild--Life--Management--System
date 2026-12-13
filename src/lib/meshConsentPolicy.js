export const MESH_CONSENT_POLICY_VERSION = "wlms-mesh-consent-v1";

function isGranted(consents, key, policyVersion, now) {
  const consent = consents?.[key];
  if (!consent || consent.consented !== true) return false;
  if (consent.policy_version !== policyVersion || consent.withdrawn_at != null) return false;
  const grantedAt = Date.parse(consent.granted_at);
  return Number.isFinite(grantedAt) && grantedAt <= now;
}

/**
 * Evaluate independent, purpose-specific permissions for the offline mesh.
 * This is a policy contract: native discovery, relay, location and gateway
 * adapters must call it immediately before performing each protected action.
 * No permission is inferred from another permission or from SOS priority.
 */
export function evaluateMeshPermissions({
  accountActive = false,
  teamAuthorized = false,
  consents = {},
  policyVersion = MESH_CONSENT_POLICY_VERSION,
  now = Date.now(),
} = {}) {
  const eligible = accountActive === true && teamAuthorized === true;
  const teamPresence = eligible && isGranted(consents, "team_presence", policyVersion, now);
  const locationSharing = eligible && isGranted(consents, "location_sharing", policyVersion, now);
  const offlineRelay = eligible && isGranted(consents, "offline_relay", policyVersion, now);
  const internetGateway = eligible && isGranted(consents, "internet_gateway", policyVersion, now);
  const mediaRelay = eligible && isGranted(consents, "media_relay", policyVersion, now);

  return Object.freeze({
    canDiscoverPeers: teamPresence,
    canSharePresence: teamPresence,
    canShareLocation: locationSharing,
    canRelayMessages: offlineRelay,
    canRelayMedia: offlineRelay && mediaRelay,
    canActAsInternetGateway: offlineRelay && internetGateway,
    // SOS can be initiated by an authorized active user without silently
    // attaching GPS. Location is included only when separately consented.
    canInitiateSOS: eligible,
    canAttachLocationToSOS: locationSharing,
  });
}

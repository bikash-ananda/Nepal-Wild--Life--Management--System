export const MESH_CONSENT_POLICY_VERSION = "wlms-mesh-consent-v1";

/**
 * Consent records are purpose-specific for routine mesh participation.
 * Emergency SOS is a distinct user action and is never blocked by routine
 * location/relay/media/gateway opt-ins.
 */
function isGranted(consents, key, policyVersion, now) {
  const consent = consents?.[key];
  if (!consent || consent.consented !== true) return false;
  if (consent.policy_version !== policyVersion || consent.withdrawn_at != null) return false;
  const grantedAt = Date.parse(consent.granted_at);
  return Number.isFinite(grantedAt) && grantedAt <= now;
}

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
    // SOS is a deliberate emergency action; routine opt-ins never gate it.
    canInitiateSOS: eligible,
    // A location may accompany this SOS only when the OS grants location access
    // and the user explicitly chooses "send my current location" in the SOS flow.
    canAttachLocationToSOS: false,
  });
}

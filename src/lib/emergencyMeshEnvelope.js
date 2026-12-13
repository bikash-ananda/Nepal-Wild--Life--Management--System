const MAX_EMERGENCY_TEXT = 500;
const MAX_LOCATION_ACCURACY_METRES = 10000;
const ID_PATTERN = /^[A-Za-z0-9:_-]{8,128}$/;

function validLocation(location) {
  if (!location || typeof location !== "object") return false;
  const { latitude, longitude, accuracyMetres, capturedAt } = location;
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 &&
    Number.isFinite(accuracyMetres) && accuracyMetres >= 0 &&
    accuracyMetres <= MAX_LOCATION_ACCURACY_METRES &&
    Number.isFinite(Date.parse(capturedAt));
}

/**
 * Build an end-to-end encrypted SOS payload for the configured response team.
 * SOS is an explicit action, so it does not depend on routine mesh opt-ins.
 * Location is included only when the user explicitly selected it in this SOS
 * action and the OS location permission is currently granted.
 *
 * encryptForResponseTeam must be backed by the reviewed native crypto/key
 * management adapter. This module deliberately contains no home-grown crypto.
 */
export async function prepareEmergencyMeshEnvelope({
  eventId,
  teamId,
  initiatedByUser = false,
  accountActive = false,
  teamAuthorized = false,
  message = "",
  includeCurrentLocation = false,
  osLocationPermissionGranted = false,
  currentLocation = null,
  occurredAt = new Date().toISOString(),
  encryptForResponseTeam,
}) {
  if (initiatedByUser !== true) throw new Error("SOS_REQUIRES_EXPLICIT_USER_ACTION");
  if (accountActive !== true || teamAuthorized !== true) throw new Error("SOS_REQUIRES_AUTHORIZED_TEAM_MEMBER");
  if (!ID_PATTERN.test(String(eventId || "")) || !ID_PATTERN.test(String(teamId || ""))) throw new Error("SOS_INVALID_EVENT_OR_TEAM_ID");
  if (typeof occurredAt !== "string" || !Number.isFinite(Date.parse(occurredAt))) throw new Error("SOS_INVALID_TIMESTAMP");
  if (typeof message !== "string" || message.length > MAX_EMERGENCY_TEXT) throw new Error("SOS_MESSAGE_TOO_LONG");
  if (typeof encryptForResponseTeam !== "function") throw new Error("RESPONSE_TEAM_ENCRYPTION_REQUIRED");

  const payload = {
    schema: "wlms-emergency-event-v1",
    event_id: eventId,
    event_type: "sos",
    team_id: teamId,
    occurred_at: new Date(occurredAt).toISOString(),
    message: message.trim(),
  };

  if (includeCurrentLocation === true && osLocationPermissionGranted === true && validLocation(currentLocation)) {
    payload.location = {
      latitude: currentLocation.latitude,
      longitude: currentLocation.longitude,
      accuracy_metres: currentLocation.accuracyMetres,
      captured_at: new Date(currentLocation.capturedAt).toISOString(),
    };
  }

  const ciphertext = await encryptForResponseTeam(payload, { teamId, purpose: "emergency-response" });
  if (typeof ciphertext !== "string" || ciphertext.length === 0) throw new Error("SOS_ENCRYPTION_FAILED");

  return Object.freeze({
    protocol: "wlms-emergency-envelope-v1",
    message_id: eventId,
    destination: { type: "team", id: teamId },
    priority: "sos",
    expires_at: new Date(Date.parse(occurredAt) + 24 * 60 * 60 * 1000).toISOString(),
    ciphertext,
    content_type: "application/vnd.wlms.emergency+ciphertext",
  });
}

import { api } from "@/api/apiClient";
import {
  verifyResponseTeamKeyBundle,
  verifyResponseTeamRevocationSnapshot,
} from "@/lib/communicationBridge";

const CACHE_PREFIX = "wlms.response-team-trust.v1.";
const TEAM_ID = /^[A-Za-z0-9:_-]{1,128}$/;

function normalizeBundle(raw, teamId) {
  const value = raw?.bundle;
  if (!value || value.team_id !== teamId || value.protocol !== "WLMS_RESPONSE_TEAM_KEY_V1") {
    throw new Error("Response-team key bundle is missing or belongs to another team.");
  }
  return {
    teamId,
    keyId: value.id,
    keyVersion: Number(value.key_version),
    hpkePublicKeySpki: value.hpke_public_key_spki,
    signingPublicKeySpki: value.signing_public_key_spki,
    hpkeFingerprint: value.hpke_fingerprint,
    signingFingerprint: value.signing_fingerprint,
    issuerSignature: value.issuer_signature,
    issuerFingerprint: value.issuer_fingerprint,
    issuedAt: new Date(value.issued_at).toISOString(),
    expiresAt: new Date(value.expires_at).toISOString(),
  };
}

function normalizeSnapshot(raw, teamId) {
  const value = raw?.snapshot;
  if (!value || raw.teamId !== teamId || value.protocol !== "WLMS_RESPONSE_TEAM_REVOCATION_SNAPSHOT_V1" ||
      !Array.isArray(value.entries)) {
    throw new Error("Signed response-team revocation snapshot is missing or malformed.");
  }
  return {
    teamId,
    snapshotVersion: Number(value.snapshot_version),
    issuedAt: new Date(value.issued_at).toISOString(),
    expiresAt: new Date(value.expires_at).toISOString(),
    issuerSignature: value.issuer_signature,
    issuerFingerprint: value.issuer_fingerprint,
    entries: value.entries,
  };
}

function assertBundlePresentAndActive(bundle, snapshot, now) {
  if (!bundle.keyId || !Number.isSafeInteger(bundle.keyVersion) || bundle.keyVersion < 1 ||
      !/^[a-f0-9]{64}$/.test(bundle.hpkeFingerprint || "") ||
      !/^[a-f0-9]{64}$/.test(bundle.signingFingerprint || "") ||
      !bundle.issuerSignature || Date.parse(bundle.expiresAt) <= now ||
      Date.parse(bundle.issuedAt) > now + 300000) {
    throw new Error("Response-team key bundle is invalid, expired or not yet valid.");
  }
  if (!Number.isSafeInteger(snapshot.snapshotVersion) || snapshot.snapshotVersion < 1 ||
      Date.parse(snapshot.issuedAt) < now - 86400000 ||
      Date.parse(snapshot.issuedAt) > now + 300000 ||
      Date.parse(snapshot.expiresAt) <= now ||
      Date.parse(snapshot.expiresAt) > Date.parse(snapshot.issuedAt) + 86400000 ||
      !snapshot.issuerSignature) {
    throw new Error("Signed revocation snapshot is stale or invalid.");
  }
  const entry = snapshot.entries.find((item) => item.keyId === bundle.keyId);
  if (!entry || entry.keyVersion !== bundle.keyVersion ||
      entry.hpkeFingerprint !== bundle.hpkeFingerprint ||
      entry.signingFingerprint !== bundle.signingFingerprint ||
      !["active", "rotated"].includes(entry.status) || entry.revokedAt !== null ||
      Date.parse(entry.expiresAt) <= now) {
    throw new Error("Response-team key is absent, revoked, expired or mismatched in the signed revocation snapshot.");
  }
}

async function verifyPair(bundle, snapshot, now) {
  assertBundlePresentAndActive(bundle, snapshot, now);
  const [bundleResult, snapshotResult] = await Promise.all([
    verifyResponseTeamKeyBundle({
      teamId: bundle.teamId,
      keyVersion: bundle.keyVersion,
      hpkeFingerprint: bundle.hpkeFingerprint,
      signingFingerprint: bundle.signingFingerprint,
      issuedAt: bundle.issuedAt,
      expiresAt: bundle.expiresAt,
      issuerSignature: bundle.issuerSignature,
    }),
    verifyResponseTeamRevocationSnapshot(snapshot),
  ]);
  if (bundleResult?.verified !== true || snapshotResult?.verified !== true ||
      bundleResult.teamId !== bundle.teamId || snapshotResult.teamId !== bundle.teamId ||
      snapshotResult.snapshotVersion !== snapshot.snapshotVersion) {
    throw new Error("Native offline issuer signature verification failed. Trust was not established.");
  }
  return {
    verified: true,
    teamId: bundle.teamId,
    bundle,
    snapshot,
    trustAnchorFingerprint: bundleResult.trustAnchorFingerprint,
    verifiedAt: new Date(now).toISOString(),
    offline: false,
  };
}

export async function fetchAndVerifyResponseTeamTrust(teamId, options = {}) {
  if (!TEAM_ID.test(String(teamId || ""))) throw new Error("A valid response-team ID is required.");
  const client = options.client || api;
  const now = (options.now || Date.now)();
  const [bundleRaw, snapshotRaw] = await Promise.all([
    client.responseTeams.currentKeyBundle(teamId),
    client.responseTeams.revocationSnapshot(teamId),
  ]);
  const bundle = normalizeBundle(bundleRaw, teamId);
  const snapshot = normalizeSnapshot(snapshotRaw, teamId);
  const verified = await verifyPair(bundle, snapshot, now);
  const storage = options.storage ?? globalThis.localStorage;
  if (storage) storage.setItem(CACHE_PREFIX + teamId, JSON.stringify({ bundle, snapshot }));
  return verified;
}

/** Re-verify cached signed public material; cached data is never trusted by itself. */
export async function verifyCachedResponseTeamTrust(teamId, options = {}) {
  if (!TEAM_ID.test(String(teamId || ""))) throw new Error("A valid response-team ID is required.");
  const storage = options.storage ?? globalThis.localStorage;
  if (!storage) throw new Error("Offline trust cache is unavailable on this device.");
  const raw = storage.getItem(CACHE_PREFIX + teamId);
  if (!raw) throw new Error("No previously verified response-team trust material is cached.");
  let cached;
  try { cached = JSON.parse(raw); } catch { throw new Error("Cached response-team trust material is corrupt."); }
  if (cached?.bundle?.teamId !== teamId || cached?.snapshot?.teamId !== teamId) {
    throw new Error("Cached response-team trust material is not bound to this team.");
  }
  const now = (options.now || Date.now)();
  const verified = await verifyPair(cached.bundle, cached.snapshot, now);
  return { ...verified, offline: true };
}

export function clearCachedResponseTeamTrust(teamId, storage = globalThis.localStorage) {
  if (!TEAM_ID.test(String(teamId || ""))) throw new Error("A valid response-team ID is required.");
  storage?.removeItem(CACHE_PREFIX + teamId);
}

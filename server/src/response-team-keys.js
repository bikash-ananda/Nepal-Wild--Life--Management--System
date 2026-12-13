import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import { parseEd25519PublicKey } from "./device-registry.js";

const X25519_SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function parseX25519PublicKey(value) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw fail("Invalid X25519 public key encoding.");
  }
  const der = Buffer.from(value, "base64");
  if (der.toString("base64") !== value || der.length !== X25519_SPKI_PREFIX.length + 32 ||
      !der.subarray(0, X25519_SPKI_PREFIX.length).equals(X25519_SPKI_PREFIX)) {
    throw fail("An X25519 SubjectPublicKeyInfo key is required.");
  }
  let key;
  try { key = createPublicKey({ key: der, format: "der", type: "spki" }); }
  catch { throw fail("The X25519 public key is invalid."); }
  if (key.asymmetricKeyType !== "x25519") throw fail("An X25519 recipient key is required.");
  return { der, fingerprint: createHash("sha256").update(der).digest("hex") };
}

export function buildResponseTeamKeyBundleMessage({ teamId, keyVersion, hpkeFingerprint, signingFingerprint, issuedAt, expiresAt }) {
  if (typeof teamId !== "string" || !/^[A-Za-z0-9:_-]{1,128}$/.test(teamId) ||
      !Number.isSafeInteger(keyVersion) || keyVersion < 1 ||
      !/^[a-f0-9]{64}$/.test(hpkeFingerprint || "") ||
      !/^[a-f0-9]{64}$/.test(signingFingerprint || "") ||
      ![issuedAt, expiresAt].every((value) => typeof value === "string" && Number.isFinite(Date.parse(value)))) {
    throw fail("Response-team key signature fields are invalid.");
  }
  const issued = new Date(issuedAt);
  const expires = new Date(expiresAt);
  if (issued.toISOString() !== issuedAt || expires.toISOString() !== expiresAt ||
      expires <= issued || expires.getTime() - issued.getTime() > 365 * 86400000) {
    throw fail("Response-team key validity window is invalid.");
  }
  return Buffer.from(["WLMS_RESPONSE_TEAM_KEY_BUNDLE_V1", teamId, String(keyVersion), hpkeFingerprint, signingFingerprint, issuedAt, expiresAt].join("\n"), "utf8");
}

export function verifyResponseTeamKeyBundleSignature({ publicKey, signature, message }) {
  if (typeof signature !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)$/.test(signature)) return false;
  const bytes = Buffer.from(signature, "base64");
  if (bytes.length !== 64 || bytes.toString("base64") !== signature) return false;
  try { return verifySignature(null, message, publicKey, bytes); } catch { return false; }
}

function canonicalSnapshotEntries(entries) {
  if (!Array.isArray(entries) || entries.length > 1000) throw fail("Revocation snapshot entries are invalid.");
  const normalized = entries.map((entry) => {
    if (!entry || typeof entry !== "object" ||
        typeof entry.keyId !== "string" || !/^[0-9a-f-]{36}$/i.test(entry.keyId) ||
        !Number.isSafeInteger(entry.keyVersion) || entry.keyVersion < 1 ||
        !/^[a-f0-9]{64}$/.test(entry.hpkeFingerprint || "") ||
        !/^[a-f0-9]{64}$/.test(entry.signingFingerprint || "") ||
        !["active", "rotated", "revoked"].includes(entry.status) ||
        typeof entry.expiresAt !== "string" || !Number.isFinite(Date.parse(entry.expiresAt)) ||
        (entry.revokedAt !== null && (typeof entry.revokedAt !== "string" || !Number.isFinite(Date.parse(entry.revokedAt))))) {
      throw fail("Revocation snapshot contains an invalid key entry.");
    }
    const expiry = new Date(entry.expiresAt);
    const revoked = entry.revokedAt === null ? null : new Date(entry.revokedAt);
    if (expiry.toISOString() !== entry.expiresAt || (revoked && revoked.toISOString() !== entry.revokedAt) ||
        (entry.status === "revoked" && !revoked) || (entry.status !== "revoked" && revoked)) {
      throw fail("Revocation snapshot timestamps or key status are inconsistent.");
    }
    return {
      keyId: entry.keyId, keyVersion: entry.keyVersion,
      hpkeFingerprint: entry.hpkeFingerprint, signingFingerprint: entry.signingFingerprint,
      status: entry.status, revokedAt: entry.revokedAt, expiresAt: entry.expiresAt,
    };
  }).sort((a, b) => a.keyVersion - b.keyVersion || a.keyId.localeCompare(b.keyId));
  if (new Set(normalized.map((entry) => entry.keyId)).size !== normalized.length) {
    throw fail("Revocation snapshot contains duplicate key identifiers.");
  }
  return normalized;
}

export function buildResponseTeamRevocationSnapshotMessage({ teamId, snapshotVersion, issuedAt, expiresAt, entries }) {
  if (typeof teamId !== "string" || !/^[A-Za-z0-9:_-]{1,128}$/.test(teamId) ||
      !Number.isSafeInteger(snapshotVersion) || snapshotVersion < 1) throw fail("Revocation snapshot identity is invalid.");
  const issued = new Date(issuedAt);
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(issued.getTime()) || !Number.isFinite(expiry.getTime()) ||
      issued.toISOString() !== issuedAt || expiry.toISOString() !== expiresAt ||
      expiry <= issued || expiry.getTime() - issued.getTime() > 24 * 60 * 60 * 1000) {
    throw fail("Revocation snapshot freshness window is invalid.");
  }
  const canonical = canonicalSnapshotEntries(entries);
  return Buffer.from([
    "WLMS_RESPONSE_TEAM_REVOCATION_SNAPSHOT_V1", teamId, String(snapshotVersion),
    issuedAt, expiresAt, JSON.stringify(canonical),
  ].join("\n"), "utf8");
}

async function currentRevocationEntries(pool, teamId) {
  const result = await pool.query(
    "SELECT id,key_version,hpke_fingerprint,signing_fingerprint,status,revoked_at,expires_at FROM wlms_response_team_keys WHERE team_id=$1 ORDER BY key_version,id",
    [teamId],
  );
  return canonicalSnapshotEntries(result.rows.map((row) => ({
    keyId: row.id, keyVersion: Number(row.key_version),
    hpkeFingerprint: row.hpke_fingerprint, signingFingerprint: row.signing_fingerprint,
    status: row.status, revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    expiresAt: new Date(row.expires_at).toISOString(),
  })));
}


function loadIssuerKey() {
  const encoded = String(process.env.WLMS_RESPONSE_TEAM_ISSUER_PUBLIC_KEY_SPKI || "");
  if (!encoded) throw fail("Response-team offline issuer public key is not configured.", 503);
  try { return parseEd25519PublicKey(encoded); }
  catch { throw fail("Response-team offline issuer public key configuration is invalid.", 503); }
}
export function authorizedTeam(request, reply, teamId) {
  if (typeof teamId !== "string" || !/^[A-Za-z0-9:_-]{1,128}$/.test(teamId)) {
    reply.code(400).send({ error: "Invalid response-team identifier." });
    return false;
  }
  if (request.user.role !== "admin" && !(request.user.site_ids || []).includes(teamId)) {
    reply.code(403).send({ error: "Response-team access is not permitted." });
    return false;
  }
  return true;
}

async function ensureSite(pool, teamId) {
  const result = await pool.query(
    "SELECT id FROM app_records WHERE entity='Site' AND id=$1",
    [teamId],
  );
  if (!result.rowCount) throw fail("Response team does not map to an existing WLMS site.", 404);
}

export function registerResponseTeamKeyRoutes(app, pool, requireAuth, checkOrigin, addAudit = async () => {}) {
  app.get("/api/v1/response-teams/:teamId/key-bundles/current", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    const teamId = String(request.params.teamId || "");
    if (!authorizedTeam(request, reply, teamId)) return;
    await ensureSite(pool, teamId);
    const result = await pool.query(
      "SELECT id,team_id,key_version,encode(hpke_public_key_spki,'base64') AS hpke_public_key_spki,hpke_fingerprint,encode(signing_public_key_spki,'base64') AS signing_public_key_spki,signing_fingerprint,encode(issuer_signature,'base64') AS issuer_signature,issuer_fingerprint,issued_at,expires_at,activated_at FROM wlms_response_team_keys WHERE team_id=$1 AND status='active' AND issuer_signature IS NOT NULL AND expires_at>now() ORDER BY key_version DESC LIMIT 1",
      [teamId],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "No active response-team key bundle is available." });
    return { bundle: { ...result.rows[0], protocol: "WLMS_RESPONSE_TEAM_KEY_V1", encryption: "HPKE-X25519-HKDF-SHA256-AES256GCM", signing: "Ed25519" } };
  });

  app.get("/api/v1/response-teams/:teamId/key-revocations", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    const teamId = String(request.params.teamId || "");
    if (!authorizedTeam(request, reply, teamId)) return;
    await ensureSite(pool, teamId);
    const result = await pool.query(
      "SELECT snapshot_version,issued_at,expires_at,encode(signature,'base64') AS issuer_signature,issuer_fingerprint,entries FROM wlms_response_team_revocation_snapshots WHERE team_id=$1 ORDER BY snapshot_version DESC LIMIT 1",
      [teamId],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "A signed revocation snapshot is not available.", code: "REVOCATION_SNAPSHOT_REQUIRED" });
    const snapshot = result.rows[0];
    return { teamId, snapshot: { ...snapshot, fresh: new Date(snapshot.expires_at).getTime() > Date.now(), protocol: "WLMS_RESPONSE_TEAM_REVOCATION_SNAPSHOT_V1" } };
  });

  app.post("/api/v1/response-teams/:teamId/key-bundles", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    if (request.user.role !== "admin") return reply.code(403).send({ error: "Administrator approval is required to provision response-team keys." });
    const teamId = String(request.params.teamId || "");
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(teamId)) return reply.code(400).send({ error: "Invalid response-team identifier." });
    await ensureSite(pool, teamId);
    const body = request.body || {};
    const hpke = parseX25519PublicKey(body.hpkePublicKeySpki);
    const signing = parseEd25519PublicKey(body.signingPublicKeySpki);
    const keyVersion = Number(body.keyVersion);
    const issuedAt = String(body.issuedAt || "");
    const expiresAt = String(body.expiresAt || "");
    const message = buildResponseTeamKeyBundleMessage({ teamId, keyVersion, hpkeFingerprint: hpke.fingerprint, signingFingerprint: signing.fingerprint, issuedAt, expiresAt });
    const issuedTime = Date.parse(issuedAt);
    if (issuedTime > Date.now() + 5 * 60 * 1000 || issuedTime < Date.now() - 24 * 60 * 60 * 1000 || Date.parse(expiresAt) <= Date.now()) {
      return reply.code(400).send({ error: "Issuer signature timestamp is stale or key bundle has expired." });
    }
    let issuer;
    try { issuer = loadIssuerKey(); }
    catch (error) { return reply.code(error.statusCode || 503).send({ error: error.message }); }
    if (!verifyResponseTeamKeyBundleSignature({ publicKey: issuer.key, signature: body.issuerSignature, message })) {
      return reply.code(401).send({ error: "Offline issuer signature verification failed." });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`wlms-response-team-state:${teamId}`]);
      const current = await client.query(
        "SELECT key_version FROM wlms_response_team_keys WHERE team_id=$1 ORDER BY key_version DESC LIMIT 1 FOR UPDATE",
        [teamId],
      );
      const version = Number(current.rows[0]?.key_version || 0) + 1;
      if (keyVersion !== version) throw fail("Expected response-team key version " + version + ".", 409);
      await client.query(
        "UPDATE wlms_response_team_keys SET status='rotated' WHERE team_id=$1 AND status='active'",
        [teamId],
      );
      const inserted = await client.query(
        "INSERT INTO wlms_response_team_keys (team_id,key_version,hpke_public_key_spki,hpke_fingerprint,signing_public_key_spki,signing_fingerprint,created_by,issuer_signature,issuer_fingerprint,issued_at,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,team_id,key_version,hpke_fingerprint,signing_fingerprint,status,issuer_fingerprint,issued_at,expires_at,activated_at",
        [teamId, version, hpke.der, hpke.fingerprint, signing.der, signing.fingerprint, request.user.id, Buffer.from(body.issuerSignature, "base64"), issuer.fingerprint, issuedAt, expiresAt],
      );
      await client.query("COMMIT");
      await addAudit(request.user.id, "response_team.key_bundle.provisioned", "ResponseTeamKey", inserted.rows[0].id, {
        team_id: teamId, key_version: version, hpke_fingerprint: hpke.fingerprint, signing_fingerprint: signing.fingerprint, issuer_fingerprint: issuer.fingerprint, expires_at: expiresAt,
      });
      return reply.code(201).send({ bundle: inserted.rows[0] });
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/v1/response-teams/:teamId/key-revocations/draft", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    const teamId = String(request.params.teamId || "");
    if (request.user.role !== "admin") return reply.code(403).send({ error: "Administrator approval is required to prepare a revocation snapshot." });
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(teamId)) return reply.code(400).send({ error: "Invalid response-team identifier." });
    await ensureSite(pool, teamId);
    const [entries, version] = await Promise.all([
      currentRevocationEntries(pool, teamId),
      pool.query("SELECT COALESCE(MAX(snapshot_version),0)+1 AS next_version FROM wlms_response_team_revocation_snapshots WHERE team_id=$1", [teamId]),
    ]);
    const issuedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const snapshotVersion = Number(version.rows[0].next_version);
    const message = buildResponseTeamRevocationSnapshotMessage({ teamId, snapshotVersion, issuedAt, expiresAt, entries });
    return { teamId, snapshotVersion, issuedAt, expiresAt, entries, message: message.toString("utf8"), protocol: "WLMS_RESPONSE_TEAM_REVOCATION_SNAPSHOT_V1" };
  });

  app.post("/api/v1/response-teams/:teamId/key-revocations/snapshots", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    if (request.user.role !== "admin") return reply.code(403).send({ error: "Administrator approval is required to publish a signed revocation snapshot." });
    const teamId = String(request.params.teamId || "");
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(teamId)) return reply.code(400).send({ error: "Invalid response-team identifier." });
    await ensureSite(pool, teamId);
    const body = request.body || {};
    let entries, message;
    try {
      entries = canonicalSnapshotEntries(body.entries);
      message = buildResponseTeamRevocationSnapshotMessage({
        teamId, snapshotVersion: Number(body.snapshotVersion),
        issuedAt: String(body.issuedAt || ""), expiresAt: String(body.expiresAt || ""), entries,
      });
    } catch (error) { return reply.code(error.statusCode || 400).send({ error: error.message }); }
    const issuedTime = Date.parse(body.issuedAt);
    const expiresTime = Date.parse(body.expiresAt);
    if (issuedTime > Date.now() + 5 * 60 * 1000 || issuedTime < Date.now() - 24 * 60 * 60 * 1000 ||
        expiresTime <= Date.now() || expiresTime > issuedTime + 24 * 60 * 60 * 1000) {
      return reply.code(400).send({ error: "Revocation snapshot is stale or outside its 24-hour freshness window." });
    }
    let issuer;
    try { issuer = loadIssuerKey(); }
    catch (error) { return reply.code(error.statusCode || 503).send({ error: error.message }); }
    if (!verifyResponseTeamKeyBundleSignature({ publicKey: issuer.key, signature: body.issuerSignature, message })) {
      return reply.code(401).send({ error: "Offline issuer signature verification failed for the revocation snapshot." });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["wlms-response-team-state:" + teamId]);
      const current = await currentRevocationEntries(client, teamId);
      if (JSON.stringify(current) !== JSON.stringify(entries)) throw fail("Response-team key state changed after snapshot preparation. Prepare and sign a new snapshot.", 409);
      const version = await client.query("SELECT COALESCE(MAX(snapshot_version),0)+1 AS next_version FROM wlms_response_team_revocation_snapshots WHERE team_id=$1", [teamId]);
      if (Number(body.snapshotVersion) !== Number(version.rows[0].next_version)) throw fail("Revocation snapshot version is stale.", 409);
      const saved = await client.query(
        "INSERT INTO wlms_response_team_revocation_snapshots (team_id,snapshot_version,issued_at,expires_at,entries,signature,issuer_fingerprint,created_by) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8) RETURNING id,team_id,snapshot_version,issued_at,expires_at,issuer_fingerprint,created_at",
        [teamId, Number(body.snapshotVersion), body.issuedAt, body.expiresAt, JSON.stringify(entries), Buffer.from(body.issuerSignature, "base64"), issuer.fingerprint, request.user.id],
      );
      await client.query("COMMIT");
      await addAudit(request.user.id, "response_team.revocation_snapshot.published", "ResponseTeamRevocationSnapshot", saved.rows[0].id, {
        team_id: teamId, snapshot_version: Number(body.snapshotVersion), entry_count: entries.length, expires_at: body.expiresAt, issuer_fingerprint: issuer.fingerprint,
      });
      return reply.code(201).send({ snapshot: saved.rows[0] });
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      if (error.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      throw error;
    } finally { client.release(); }
  });

  app.post("/api/v1/response-teams/:teamId/key-bundles/:keyId/revoke", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    if (request.user.role !== "admin") return reply.code(403).send({ error: "Administrator approval is required to revoke response-team keys." });
    const teamId = String(request.params.teamId || "");
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(teamId)) return reply.code(400).send({ error: "Invalid response-team identifier." });
    await ensureSite(pool, teamId);
    const client = await pool.connect();
    let result;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["wlms-response-team-state:" + teamId]);
      result = await client.query(
        "UPDATE wlms_response_team_keys SET status='revoked',revoked_at=now(),revoked_by=$3 WHERE id=$1 AND team_id=$2 AND status IN ('active','rotated') RETURNING id,key_version,hpke_fingerprint,signing_fingerprint,status,revoked_at",
        [request.params.keyId, teamId, request.user.id],
      );
      if (!result.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Active response-team key not found." });
      }
      await client.query("COMMIT");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally { client.release(); }
    await addAudit(request.user.id, "response_team.key_bundle.revoked", "ResponseTeamKey", result.rows[0].id, { team_id: teamId, key_version: result.rows[0].key_version });
    return { key: result.rows[0] };
  });
}

export { parseX25519PublicKey };

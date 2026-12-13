import { createHash, createPublicKey } from "node:crypto";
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
      "SELECT id,team_id,key_version,encode(hpke_public_key_spki,'base64') AS hpke_public_key_spki,hpke_fingerprint,encode(signing_public_key_spki,'base64') AS signing_public_key_spki,signing_fingerprint,activated_at FROM wlms_response_team_keys WHERE team_id=$1 AND status='active' ORDER BY key_version DESC LIMIT 1",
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
      "SELECT id,key_version,hpke_fingerprint,signing_fingerprint,status,created_at,revoked_at FROM wlms_response_team_keys WHERE team_id=$1 AND status<>'active' ORDER BY key_version DESC LIMIT 100",
      [teamId],
    );
    return { teamId, revocations: result.rows };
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
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`wlms-response-team-key:${teamId}`]);
      const current = await client.query(
        "SELECT key_version FROM wlms_response_team_keys WHERE team_id=$1 ORDER BY key_version DESC LIMIT 1 FOR UPDATE",
        [teamId],
      );
      const version = Number(current.rows[0]?.key_version || 0) + 1;
      await client.query(
        "UPDATE wlms_response_team_keys SET status='rotated' WHERE team_id=$1 AND status='active'",
        [teamId],
      );
      const inserted = await client.query(
        "INSERT INTO wlms_response_team_keys (team_id,key_version,hpke_public_key_spki,hpke_fingerprint,signing_public_key_spki,signing_fingerprint,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,team_id,key_version,hpke_fingerprint,signing_fingerprint,status,activated_at",
        [teamId, version, hpke.der, hpke.fingerprint, signing.der, signing.fingerprint, request.user.id],
      );
      await client.query("COMMIT");
      await addAudit(request.user.id, "response_team.key_bundle.provisioned", "ResponseTeamKey", inserted.rows[0].id, {
        team_id: teamId, key_version: version, hpke_fingerprint: hpke.fingerprint, signing_fingerprint: signing.fingerprint,
      });
      return reply.code(201).send({ bundle: inserted.rows[0] });
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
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
    const result = await pool.query(
      "UPDATE wlms_response_team_keys SET status='revoked',revoked_at=now(),revoked_by=$3 WHERE id=$1 AND team_id=$2 AND status='active' RETURNING id,key_version,hpke_fingerprint,signing_fingerprint,status,revoked_at",
      [request.params.keyId, teamId, request.user.id],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Active response-team key not found." });
    await addAudit(request.user.id, "response_team.key_bundle.revoked", "ResponseTeamKey", result.rows[0].id, { team_id: teamId, key_version: result.rows[0].key_version });
    return { key: result.rows[0] };
  });
}

export { parseX25519PublicKey };

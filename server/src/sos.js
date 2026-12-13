import { createHash, verify as verifySignature } from "node:crypto";
import { parseEd25519PublicKey } from "./device-registry.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TEAM_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const MAX_CIPHERTEXT_BYTES = 16 * 1024;
const RESPONDER_ROLES = new Set(["admin", "super_admin", "wildlife_admin", "government_officer", "field_officer", "field_worker"]);

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function decodeCanonicalBase64(value, lengthMin, lengthMax) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw fail("SOS ciphertext or signature encoding is invalid.");
  }
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value || bytes.length < lengthMin || bytes.length > lengthMax) {
    throw fail("SOS ciphertext or signature length is invalid.");
  }
  return bytes;
}

function canonicalTimestamp(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw fail(`Invalid SOS ${field} timestamp.`);
  const date = new Date(value);
  if (date.toISOString() !== value) throw fail(`SOS ${field} timestamp must be canonical UTC ISO-8601.`);
  return date;
}

export function buildSosEnvelopeMessage({ eventId, teamId, deviceId, keyId, keyVersion, occurredAt, expiresAt, ciphertextSha256 }) {
  if (!UUID.test(eventId || "") || !TEAM_ID.test(teamId || "") ||
      !UUID.test(deviceId || "") || !UUID.test(keyId || "") ||
      !Number.isSafeInteger(keyVersion) || keyVersion < 1 ||
      !/^[a-f0-9]{64}$/.test(ciphertextSha256 || "")) {
    throw fail("SOS envelope signature metadata is invalid.");
  }
  const occurred = canonicalTimestamp(occurredAt, "occurred_at");
  const expires = canonicalTimestamp(expiresAt, "expires_at");
  if (expires <= occurred || expires.getTime() - occurred.getTime() > 24 * 60 * 60 * 1000) {
    throw fail("SOS envelope validity window is invalid.");
  }
  return Buffer.from([
    "WLMS_SOS_ENVELOPE_V1", eventId, teamId, deviceId, keyId,
    String(keyVersion), occurredAt, expiresAt, ciphertextSha256,
  ].join("\n"), "utf8");
}

export function verifySosEnvelopeSignature(publicKey, signature, message) {
  try {
    const bytes = decodeCanonicalBase64(signature, 64, 64);
    return verifySignature(null, message, publicKey, bytes);
  } catch {
    return false;
  }
}

export function registerSosRoutes(app, pool, requireAuth, checkOrigin, addAudit = async () => {}) {
  app.post("/api/v1/sos", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const body = request.body || {};
    const eventId = String(body.eventId || "");
    const teamId = String(body.teamId || "");
    const deviceId = String(body.deviceId || "");
    const keyId = String(body.keyId || "");
    const keyVersion = Number(body.keyVersion);
    if (!UUID.test(eventId) || !TEAM_ID.test(teamId) || !UUID.test(deviceId) || !UUID.test(keyId) ||
        !Number.isSafeInteger(keyVersion) || keyVersion < 1) {
      return reply.code(400).send({ error: "SOS event, team, device and key identifiers are invalid." });
    }
    if (!(request.user.site_ids || []).includes(teamId) && request.user.role !== "admin") {
      return reply.code(403).send({ error: "SOS destination team is not authorized for this account." });
    }
    let ciphertext;
    try { ciphertext = decodeCanonicalBase64(body.ciphertext, 1, MAX_CIPHERTEXT_BYTES); }
    catch (error) { return reply.code(error.statusCode || 400).send({ error: error.message }); }
    const ciphertextSha256 = createHash("sha256").update(ciphertext).digest("hex");
    let occurredAt, expiresAt, message;
    try {
      occurredAt = canonicalTimestamp(body.occurredAt, "occurred_at");
      expiresAt = canonicalTimestamp(body.expiresAt, "expires_at");
      message = buildSosEnvelopeMessage({
        eventId, teamId, deviceId, keyId, keyVersion,
        occurredAt: body.occurredAt, expiresAt: body.expiresAt, ciphertextSha256,
      });
    } catch (error) { return reply.code(error.statusCode || 400).send({ error: error.message }); }
    const now = Date.now();
    if (occurredAt.getTime() > now + 5 * 60 * 1000 ||
        occurredAt.getTime() < now - 24 * 60 * 60 * 1000 ||
        expiresAt.getTime() <= now) {
      return reply.code(410).send({ error: "SOS envelope is expired or outside the accepted clock window." });
    }

    const deviceResult = await pool.query(
      "SELECT id,public_key_spki,key_fingerprint FROM wlms_devices WHERE id=$1 AND user_id=$2 AND status='active'",
      [deviceId, request.user.id],
    );
    if (!deviceResult.rowCount) return reply.code(403).send({ error: "An active enrolled device belonging to this account is required." });
    const device = deviceResult.rows[0];
    let parsedDeviceKey;
    try { parsedDeviceKey = parseEd25519PublicKey(Buffer.from(device.public_key_spki).toString("base64")); }
    catch { return reply.code(503).send({ error: "The enrolled device signing key is invalid." }); }
    if (parsedDeviceKey.fingerprint !== device.key_fingerprint ||
        !verifySosEnvelopeSignature(parsedDeviceKey.key, body.signature, message)) {
      return reply.code(401).send({ error: "SOS device signature verification failed." });
    }

    const keyResult = await pool.query(
      "SELECT id,team_id,key_version,status,expires_at FROM wlms_response_team_keys WHERE id=$1 AND team_id=$2 AND key_version=$3 AND status IN ('active','rotated') AND issuer_signature IS NOT NULL AND expires_at>now()",
      [keyId, teamId, keyVersion],
    );
    if (!keyResult.rowCount) return reply.code(409).send({ error: "The response-team recipient key is unknown, revoked or expired." });

    const snapshotResult = await pool.query(
      "SELECT entries,expires_at FROM wlms_response_team_revocation_snapshots WHERE team_id=$1 ORDER BY snapshot_version DESC LIMIT 1",
      [teamId],
    );
    if (!snapshotResult.rowCount || new Date(snapshotResult.rows[0].expires_at).getTime() <= Date.now()) {
      return reply.code(409).send({ error: "A fresh offline-issuer-signed response-team revocation snapshot is required.", code: "REVOCATION_SNAPSHOT_STALE" });
    }
    const snapshotEntry = (snapshotResult.rows[0].entries || []).find((entry) => entry.keyId === keyId);
    if (!snapshotEntry || !["active", "rotated"].includes(snapshotEntry.status) ||
        new Date(snapshotEntry.expiresAt).getTime() <= Date.now()) {
      return reply.code(409).send({ error: "Recipient key is revoked, expired or absent from the latest signed revocation snapshot." });
    }

    const existing = await pool.query(
      "SELECT event_id,user_id,team_id,ciphertext_sha256,status,accepted_at,expires_at FROM wlms_sos_events WHERE event_id=$1",
      [eventId],
    );
    if (existing.rowCount) {
      const row = existing.rows[0];
      if (row.user_id !== request.user.id || row.team_id !== teamId || row.ciphertext_sha256 !== ciphertextSha256) {
        return reply.code(409).send({ error: "SOS event ID was already used with different content." });
      }
      return { receipt: { eventId, ciphertextSha256, status: row.status, acceptedAt: row.accepted_at, expiresAt: row.expires_at, duplicate: true } };
    }

    try {
      const inserted = await pool.query(
        `INSERT INTO wlms_sos_events
          (event_id,user_id,device_id,team_id,response_team_key_id,key_version,protocol,ciphertext,ciphertext_sha256,sender_signature,occurred_at,expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,'wlms-sos-envelope-v1',$7,$8,$9,$10,$11)
         RETURNING event_id,ciphertext_sha256,status,accepted_at,expires_at`,
        [eventId, request.user.id, deviceId, teamId, keyId, keyVersion, ciphertext, ciphertextSha256,
          Buffer.from(body.signature, "base64"), occurredAt, expiresAt],
      );
      const row = inserted.rows[0];
      await addAudit(request.user.id, "sos.server_accepted", "SosEvent", eventId, {
        team_id: teamId, device_id: deviceId, key_version: keyVersion, ciphertext_sha256: ciphertextSha256,
      });
      return reply.code(201).send({ receipt: { ...row, duplicate: false } });
    } catch (error) {
      if (error.code === "23505") {
        const duplicate = await pool.query(
          "SELECT event_id,user_id,team_id,ciphertext_sha256,status,accepted_at,expires_at FROM wlms_sos_events WHERE event_id=$1",
          [eventId],
        );
        const row = duplicate.rows[0];
        if (row && row.user_id === request.user.id && row.team_id === teamId && row.ciphertext_sha256 === ciphertextSha256) {
          return { receipt: { ...row, duplicate: true } };
        }
        return reply.code(409).send({ error: "SOS event ID conflicts with an existing event." });
      }
      throw error;
    }
  });

  app.get("/api/v1/sos/:eventId/receipt", { preHandler: requireAuth }, async (request, reply) => {
    const eventId = String(request.params.eventId || "");
    if (!UUID.test(eventId)) return reply.code(400).send({ error: "Invalid SOS event identifier." });
    const result = await pool.query(
      `SELECT e.event_id,e.user_id,e.team_id,e.ciphertext_sha256,e.status,e.accepted_at,e.expires_at,
              COALESCE(jsonb_agg(jsonb_build_object('responderId',a.responder_id,'status',a.response_status,'message',a.message,'createdAt',a.created_at) ORDER BY a.created_at) FILTER (WHERE a.id IS NOT NULL),'[]'::jsonb) AS acknowledgements
       FROM wlms_sos_events e LEFT JOIN wlms_sos_response_acknowledgements a ON a.event_id=e.event_id
       WHERE e.event_id=$1 AND (e.user_id=$2 OR $3='admin' OR e.team_id=ANY($4::text[]))
       GROUP BY e.event_id`,
      [eventId, request.user.id, request.user.role, request.user.site_ids || []],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "SOS receipt not found or not authorized." });
    const row = result.rows[0];
    return { receipt: { eventId: row.event_id, teamId: row.team_id, ciphertextSha256: row.ciphertext_sha256,
      status: row.status, acceptedAt: row.accepted_at, expiresAt: row.expires_at,
      acknowledgements: row.acknowledgements } };
  });

  app.post("/api/v1/sos/:eventId/response-acknowledgements", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    if (!RESPONDER_ROLES.has(request.user.role)) return reply.code(403).send({ error: "An authorized response-team role is required." });
    const eventId = String(request.params.eventId || "");
    if (!UUID.test(eventId)) return reply.code(400).send({ error: "Invalid SOS event identifier." });
    const status = String(request.body?.status || "received");
    const message = typeof request.body?.message === "string" ? request.body.message.trim() : "";
    if (!["received", "responding", "resolved"].includes(status) || message.length > 500) {
      return reply.code(400).send({ error: "Acknowledgement status or message is invalid." });
    }
    const event = await pool.query(
      "SELECT event_id,team_id,status FROM wlms_sos_events WHERE event_id=$1",
      [eventId],
    );
    if (!event.rowCount || (!(request.user.site_ids || []).includes(event.rows[0].team_id) && request.user.role !== "admin")) {
      return reply.code(404).send({ error: "SOS event not found for this response team." });
    }
    const saved = await pool.query(
      `INSERT INTO wlms_sos_response_acknowledgements (event_id,responder_id,response_status,message)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (event_id,responder_id) DO UPDATE SET response_status=EXCLUDED.response_status,message=EXCLUDED.message,created_at=now()
       RETURNING id,event_id,responder_id,response_status,message,created_at`,
      [eventId, request.user.id, status, message],
    );
    await pool.query("UPDATE wlms_sos_events SET status='human_acknowledged' WHERE event_id=$1 AND status='server_accepted'", [eventId]);
    await addAudit(request.user.id, "sos.response_acknowledged", "SosEvent", eventId, { status });
    return reply.code(200).send({ acknowledgement: saved.rows[0] });
  });
}

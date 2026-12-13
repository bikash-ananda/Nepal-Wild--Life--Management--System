import {
  createHash,
  createPublicKey,
  randomBytes,
  verify as verifySignature,
} from "node:crypto";

const MAX_LABEL_LENGTH = 80;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const SPKI_ED25519_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function decodeBase64(value, expectedLength) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw fail("Invalid base64 encoding.");
  }
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value || (expectedLength && decoded.length !== expectedLength)) {
    throw fail("Invalid encoded key or signature length.");
  }
  return decoded;
}

export function parseEd25519PublicKey(spkiBase64) {
  const der = decodeBase64(spkiBase64);
  if (der.length !== SPKI_ED25519_PREFIX.length + 32 ||
      !der.subarray(0, SPKI_ED25519_PREFIX.length).equals(SPKI_ED25519_PREFIX)) {
    throw fail("An Ed25519 SubjectPublicKeyInfo key is required.");
  }
  let key;
  try {
    key = createPublicKey({ key: der, format: "der", type: "spki" });
  } catch {
    throw fail("The device public key is invalid.");
  }
  if (key.asymmetricKeyType !== "ed25519") throw fail("An Ed25519 device key is required.");
  return { key, der, fingerprint: createHash("sha256").update(der).digest("hex") };
}

export function buildDeviceEnrollmentMessage({ userId, challengeId, nonce, fingerprint, expiresAt }) {
  if (![userId, challengeId, nonce, fingerprint, expiresAt].every((part) => typeof part === "string" && part.length > 0)) {
    throw fail("Enrollment proof fields are incomplete.");
  }
  return Buffer.from([
    "WLMS_DEVICE_ENROLL_V1",
    userId,
    challengeId,
    nonce,
    fingerprint,
    expiresAt,
  ].join("\n"), "utf8");
}

export function verifyDeviceEnrollmentProof({ publicKey, signature, message }) {
  const bytes = decodeBase64(signature, 64);
  try {
    return verifySignature(null, message, publicKey, bytes);
  } catch {
    return false;
  }
}

function validPlatform(value) {
  return ["android", "ios", "other"].includes(value) ? value : null;
}

export function registerDeviceRoutes(app, pool, requireAuth, checkOrigin, addAudit = async () => {}) {
  app.post("/api/v1/devices/enroll-challenge", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const parsed = parseEd25519PublicKey(request.body?.publicKeySpki);
    const nonce = randomBytes(32);
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
    const result = await pool.query(
      "INSERT INTO wlms_device_enrollment_challenges (user_id,key_fingerprint,nonce_hash,expires_at) VALUES ($1,$2,$3,$4) RETURNING id",
      [request.user.id, parsed.fingerprint, createHash("sha256").update(nonce).digest(), expiresAt],
    );
    return reply.code(201).send({
      challengeId: result.rows[0].id,
      nonce: nonce.toString("base64"),
      fingerprint: parsed.fingerprint,
      expiresAt,
      algorithm: "Ed25519",
      protocol: "WLMS_DEVICE_ENROLL_V1",
    });
  });

  app.post("/api/v1/devices/enroll", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const body = request.body || {};
    const parsed = parseEd25519PublicKey(body.publicKeySpki);
    const nonce = decodeBase64(body.nonce, 32);
    const signature = decodeBase64(body.signature, 64);
    const challengeId = String(body.challengeId || "");
    if (!/^[0-9a-f-]{36}$/i.test(challengeId)) return reply.code(400).send({ error: "Invalid enrollment challenge." });
    const challengeResult = await pool.query(
      "SELECT id,user_id,key_fingerprint,nonce_hash,expires_at,consumed_at FROM wlms_device_enrollment_challenges WHERE id=$1 AND user_id=$2",
      [challengeId, request.user.id],
    );
    const challenge = challengeResult.rows[0];
    if (!challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) {
      return reply.code(409).send({ error: "Enrollment challenge is invalid, expired, or already used." });
    }
    if (challenge.key_fingerprint !== parsed.fingerprint ||
        !createHash("sha256").update(nonce).digest().equals(challenge.nonce_hash)) {
      return reply.code(400).send({ error: "Enrollment challenge does not match this device key." });
    }
    const expiresAt = new Date(challenge.expires_at).toISOString();
    const message = buildDeviceEnrollmentMessage({
      userId: request.user.id,
      challengeId,
      nonce: nonce.toString("base64"),
      fingerprint: parsed.fingerprint,
      expiresAt,
    });
    if (!verifyDeviceEnrollmentProof({ publicKey: parsed.key, signature: body.signature, message })) {
      return reply.code(401).send({ error: "Device proof-of-possession verification failed." });
    }

    const platform = validPlatform(body.platform);
    if (!platform) return reply.code(400).send({ error: "A supported device platform is required." });
    const label = String(body.deviceLabel || "").trim().slice(0, MAX_LABEL_LENGTH);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const consumed = await client.query(
        "UPDATE wlms_device_enrollment_challenges SET consumed_at=now() WHERE id=$1 AND user_id=$2 AND key_fingerprint=$3 AND consumed_at IS NULL AND expires_at>now() RETURNING id",
        [challengeId, request.user.id, parsed.fingerprint],
      );
      if (!consumed.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "Enrollment challenge has already been used or expired." });
      }
      const inserted = await client.query(
        "INSERT INTO wlms_devices (user_id,public_key_spki,key_fingerprint,platform,device_label) VALUES ($1,$2,$3,$4,$5) RETURNING id,user_id,key_fingerprint,platform,device_label,status,key_version,enrolled_at,last_seen_at",
        [request.user.id, parsed.der, parsed.fingerprint, platform, label],
      );
      await client.query("COMMIT");
      await addAudit(request.user.id, "device.enrolled", "Device", inserted.rows[0].id, { fingerprint: parsed.fingerprint, platform });
      return reply.code(201).send({ device: inserted.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error.code === "23505") return reply.code(409).send({ error: "This device key is already enrolled for this account." });
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/v1/devices/me", { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(
      "SELECT id,key_fingerprint,platform,device_label,status,key_version,enrolled_at,last_seen_at,revoked_at FROM wlms_devices WHERE user_id=$1 ORDER BY enrolled_at DESC",
      [request.user.id],
    );
    return { devices: result.rows };
  });

  app.post("/api/v1/devices/:deviceId/revoke", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 20, timeWindow: "15 minutes" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const result = await pool.query(
      "UPDATE wlms_devices SET status='revoked',revoked_at=now(),revoked_by=$2,updated_at=now() WHERE id=$1 AND (user_id=$2 OR $3='admin') AND status='active' RETURNING id,user_id,key_fingerprint,status,revoked_at",
      [request.params.deviceId, request.user.id, request.user.role],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Active device not found for this account." });
    await addAudit(request.user.id, "device.revoked", "Device", result.rows[0].id, { fingerprint: result.rows[0].key_fingerprint, owner_user_id: result.rows[0].user_id, actor_role: request.user.role });
    return { device: result.rows[0] };
  });
}

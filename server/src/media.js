import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { addAudit, mediaRoot } from "./db.js";
import { canReadSite } from "./records.js";
import { audioEvidenceEnabled } from "./audio-policy.js";

const extensions = new Map([
  ["image/jpeg", ".jpg"], ["image/png", ".png"], ["image/webp", ".webp"], ["image/gif", ".gif"],
  ["video/mp4", ".mp4"], ["video/webm", ".webm"], ["application/pdf", ".pdf"],
  ["text/plain", ".txt"], ["text/csv", ".csv"],
  ["audio/webm", ".webm"], ["audio/mp4", ".m4a"], ["audio/ogg", ".ogg"], ["audio/mpeg", ".mp3"],
]);

export function mediaIdFromUri(uri) {
  const match = String(uri || "").match(/(?:media:\/\/|\/api\/media\/)?([0-9a-f-]{36})/i);
  return match ? match[1] : null;
}

async function saveUpload(request, pool, visibility, actorId, requireConsent = false) {
  const part = await request.file();
  if (!part) throw Object.assign(new Error("Choose a file to upload."), { statusCode: 400 });
  if (requireConsent && part.fields?.consent?.value !== "true") {
    part.file.resume();
    throw Object.assign(new Error("Consent is required before uploading public wildlife photos."), { statusCode: 400 });
  }
  const contentType = String(part.mimetype || "").split(";")[0].toLowerCase();
  if (contentType.startsWith("audio/") && !audioEvidenceEnabled()) {
    part.file.resume();
    throw Object.assign(new Error("Audio evidence is disabled for the current image-only pilot."), { statusCode: 415 });
  }
  if (requireConsent) {
    const isImage = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(contentType);
    const isConsentedAudio = ["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"].includes(contentType)
      && part.fields?.audio_consent?.value === "true";
    if (!isImage && !isConsentedAudio) {
      part.file.resume();
      throw Object.assign(new Error("Public submissions accept supported images, or audio with separate recording consent."), { statusCode: 415 });
    }
  }
  const extension = extensions.get(contentType);
  if (!extension) {
    part.file.resume();
    throw Object.assign(new Error("This file type is not allowed."), { statusCode: 415 });
  }
  const id = randomUUID();
  const storageKey = id + extension;
  const destination = path.join(mediaRoot, storageKey);
  try {
    await mkdir(mediaRoot, { recursive: true });
    await pipeline(part.file, createWriteStream(destination, { flags: "wx" }));
    if (part.file.truncated) throw Object.assign(new Error("File exceeds the upload limit."), { statusCode: 413 });
    const fileStat = await stat(destination);
    const sha256 = createHash("sha256").update(await readFile(destination)).digest("hex");
    await pool.query(
      "INSERT INTO media_assets (id, storage_key, original_name, content_type, size_bytes, sha256, visibility, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
      [id, storageKey, path.basename(part.filename || "upload" + extension).slice(0, 240), contentType, fileStat.size, sha256, visibility, actorId || null]
    );
    await addAudit(actorId, "media.upload", "MediaAsset", id, { content_type: contentType, size_bytes: fileStat.size });
    return { id, file_uri: "media://" + id, file_url: "/api/media/" + id, sha256, size_bytes: fileStat.size };
  } catch (error) {
    await unlink(destination).catch(() => {});
    if (error.code === "FST_REQ_FILE_TOO_LARGE") {
      throw Object.assign(new Error("File exceeds the upload limit."), { statusCode: 413 });
    }
    throw error;
  }
}

/** Store a camera-triggered JPEG using the same private media path as field uploads. */
export async function saveCameraSnapshot(pool, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer.length > 8 * 1024 * 1024 ||
      buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
    throw Object.assign(new Error("The camera response was not a valid JPEG snapshot."), { statusCode: 502 });
  }
  const id = randomUUID();
  const storageKey = `${id}.jpg`;
  const destination = path.join(mediaRoot, storageKey);
  await mkdir(mediaRoot, { recursive: true });
  try {
    await writeFile(destination, buffer, { flag: "wx" });
    await pool.query(
      "INSERT INTO media_assets (id, storage_key, original_name, content_type, size_bytes, sha256, visibility, uploaded_by) VALUES ($1,$2,$3,'image/jpeg',$4,$5,'private',NULL)",
      [id, storageKey, `camera-event-${id}.jpg`, buffer.length, createHash("sha256").update(buffer).digest("hex")]
    );
  } catch (error) {
    await unlink(destination).catch(() => {});
    throw error;
  }
  return { id, file_uri: `media://${id}`, file_url: `/api/media/${id}`, size_bytes: buffer.length };
}

/**
 * Conservative reference check. The JSONB text scan intentionally errs on the
 * side of retaining an asset until legacy JSON references are normalized.
 */
async function hasMediaReferences(client, id, excludeCameraEventId = null) {
  const result = await client.query(
    `SELECT
       EXISTS (
         SELECT 1 FROM app_records r
         WHERE r.data::text LIKE '%' || $1::text || '%'
           AND NOT (r.entity = 'CameraEvent' AND r.id = COALESCE($2::text, ''))
       ) AS record_reference,
       EXISTS (
         SELECT 1 FROM wildlife_ai_jobs j WHERE j.media_asset_id = $1::uuid
       ) AS ai_job_reference`,
    [id, excludeCameraEventId]
  );
  return Boolean(result.rows[0]?.record_reference || result.rows[0]?.ai_job_reference);
}

export function normalizeCameraSnapshotRetentionDays(value) {
  const requestedDays = Number(value);
  return Number.isFinite(requestedDays) ? Math.max(1, Math.min(365, Math.trunc(requestedDays))) : 30;
}

/**
 * Delete an unreferenced camera snapshot safely. Database metadata is removed
 * and committed before the physical file is unlinked. Any uncertainty retains
 * the asset; an unlink failure leaves a reconcilable orphan rather than a
 * database row pointing at bytes that were already removed.
 */
export async function deleteCameraSnapshot(pool, id) {
  const client = await pool.connect();
  let storageKey = null;
  try {
    await client.query("BEGIN");
    const asset = await client.query(
      "SELECT storage_key FROM media_assets WHERE id=$1 FOR UPDATE",
      [id]
    );
    if (!asset.rowCount) {
      await client.query("COMMIT");
      return false;
    }
    if (await hasMediaReferences(client, id)) {
      await client.query("COMMIT");
      return false;
    }
    const deleted = await client.query(
      "DELETE FROM media_assets WHERE id=$1 RETURNING storage_key",
      [id]
    );
    storageKey = deleted.rows[0]?.storage_key || null;
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  if (storageKey) {
    try {
      await unlink(path.join(mediaRoot, path.basename(storageKey)));
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.error("Camera snapshot file cleanup deferred:", error.message);
      }
    }
  }
  return Boolean(storageKey);
}

/**
 * Retire expired CameraEvent rows in bounded batches. Dry-run is read-only.
 * Referenced media is retained. The caller can safely rerun after interruption.
 */
export async function pruneCameraSnapshots(pool, retentionDays = 30, { dryRun = false, limit = 500 } = {}) {
  const days = normalizeCameraSnapshotRetentionDays(retentionDays);
  const batchLimit = Math.max(1, Math.min(5000, Math.trunc(Number(limit) || 500)));
  const candidates = await pool.query(
    `SELECT id AS event_id
     FROM app_records
     WHERE entity='CameraEvent'
       AND created_at < now() - make_interval(days => $1::int)
     ORDER BY created_at ASC
     LIMIT $2`,
    [days, batchLimit]
  );

  const report = {
    dryRun: Boolean(dryRun),
    retentionDays: days,
    examinedEvents: candidates.rowCount,
    eligibleEvents: 0,
    deletedEvents: 0,
    retainedReferencedAssets: 0,
    deletedAssets: 0,
    deferredFiles: 0,
  };

  for (const candidate of candidates.rows) {
    const client = await pool.connect();
    let storageKey = null;
    let assetDeleted = false;
    try {
      await client.query("BEGIN");
      const event = await client.query(
        `SELECT r.id, r.data->>'snapshot_asset_id' AS media_id,
                m.storage_key
         FROM app_records r
         LEFT JOIN media_assets m ON m.id::text = r.data->>'snapshot_asset_id'
         WHERE r.entity='CameraEvent' AND r.id=$1
           AND r.created_at < now() - make_interval(days => $2::int)
         FOR UPDATE OF r`,
        [candidate.event_id, days]
      );
      if (!event.rowCount) {
        await client.query("COMMIT");
        continue;
      }

      const mediaId = event.rows[0].media_id;
      const referenced = mediaId
        ? await hasMediaReferences(client, mediaId, candidate.event_id)
        : false;

      report.eligibleEvents += 1;
      if (dryRun) {
        if (mediaId && referenced) report.retainedReferencedAssets += 1;
        else if (mediaId && event.rows[0].storage_key) report.deletedAssets += 1;
        await client.query("ROLLBACK");
        continue;
      }

      await client.query(
        "DELETE FROM app_records WHERE entity='CameraEvent' AND id=$1",
        [candidate.event_id]
      );

      if (mediaId && !referenced && event.rows[0].storage_key) {
        const deletedAsset = await client.query(
          "DELETE FROM media_assets WHERE id=$1 RETURNING storage_key",
          [mediaId]
        );
        if (deletedAsset.rowCount) {
          storageKey = deletedAsset.rows[0].storage_key;
          assetDeleted = true;
        }
      } else if (mediaId && referenced) {
        report.retainedReferencedAssets += 1;
      }

      await client.query("COMMIT");
      report.deletedEvents += 1;
      if (assetDeleted) report.deletedAssets += 1;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    if (storageKey) {
      try {
        await unlink(path.join(mediaRoot, path.basename(storageKey)));
      } catch (error) {
        if (error.code !== "ENOENT") {
          report.deferredFiles += 1;
          console.error("Expired camera snapshot file cleanup deferred:", error.message);
        }
      }
    }
  }

  return report;
}

export function registerMediaRoutes(app, pool, requireAuth, checkOrigin) {
  app.post("/api/uploads", { preHandler: requireAuth }, async (request, reply) => {
    const result = await saveUpload(request, pool, "private", request.user.id);
    return reply.code(201).send(result);
  });

  app.post("/api/public/uploads", { config: { rateLimit: { max: 8, timeWindow: "1 hour" } } }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    const result = await saveUpload(request, pool, "private", null, true);
    return reply.code(201).send(result);
  });

  app.post("/api/media/signed-url", { preHandler: requireAuth }, async (request, reply) => {
    const id = mediaIdFromUri(request.body?.file_uri);
    if (!id) return reply.code(400).send({ error: "Invalid file reference." });
    const result = await pool.query("SELECT id, uploaded_by FROM media_assets WHERE id = $1", [id]);
    if (!result.rowCount || !(await canAccessMedia(pool, request.user, id, result.rows[0].uploaded_by))) {
      return reply.code(404).send({ error: "File not found." });
    }
    return { signed_url: "/api/media/" + id, file_url: "/api/media/" + id };
  });

  app.get("/api/media/:id", { preHandler: requireAuth }, async (request, reply) => {
    const result = await pool.query("SELECT storage_key, content_type, uploaded_by FROM media_assets WHERE id = $1", [request.params.id]);
    if (!result.rowCount || !(await canAccessMedia(pool, request.user, request.params.id, result.rows[0].uploaded_by))) {
      return reply.code(404).send({ error: "File not found." });
    }
    const filePath = path.join(mediaRoot, path.basename(result.rows[0].storage_key));
    reply.header("Cache-Control", "private, no-store");
    reply.type(result.rows[0].content_type);
    return reply.send(createReadStream(filePath));
  });
}

export async function canAccessMedia(pool, user, id, uploadedBy) {
  if (String(uploadedBy || "") === String(user.id)) return true;
  const uri = "media://" + id;
  const url = "/api/media/" + id;
  const result = await pool.query(
    `SELECT entity, id, data FROM app_records
     WHERE data->'photos' @> jsonb_build_array($1::text)
        OR data->>'image_uri' = $1
        OR data->>'photo_uri' = $1
        OR data->>'audio_uri' = $1
        OR data->>'image_url' = $2
        OR data->>'media_asset_id' = $3`,
    [uri, url, id]
  );
  return result.rows.some((row) => {
    const record = { ...row.data, id: row.id };
    if (["admin", "researcher", "reviewer"].includes(user.role)) return canReadSite(user, record);
    return Boolean(record.site_id) && canReadSite(user, record);
  });
}

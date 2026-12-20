import { randomUUID } from "node:crypto";
import path from "node:path";
import { Readable } from "node:stream";
import { addAudit, objectStorage } from "./db.js";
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
  let objectStored = false;
  try {
    const stored = await objectStorage.put(storageKey, part.file);
    objectStored = true;
    if (part.file.truncated) throw Object.assign(new Error("File exceeds the upload limit."), { statusCode: 413 });
    await pool.query(
      "INSERT INTO media_assets (id, storage_key, original_name, content_type, size_bytes, sha256, visibility, uploaded_by, storage_provider, object_key) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
      [id, storageKey, path.basename(part.filename || "upload" + extension).slice(0, 240), contentType, stored.size_bytes, stored.sha256, visibility, actorId || null, stored.provider || "local", storageKey]
    );
    await addAudit(actorId, "media.upload", "MediaAsset", id, { content_type: contentType, size_bytes: stored.size_bytes });
    return { id, file_uri: "media://" + id, file_url: "/api/media/" + id, sha256: stored.sha256, size_bytes: stored.size_bytes };
  } catch (error) {
    if (objectStored) await objectStorage.delete(storageKey).catch(() => {});
    if (error.code === "FST_REQ_FILE_TOO_LARGE") {
      throw Object.assign(new Error("File exceeds the upload limit."), { statusCode: 413 });
    }
    throw error;
  }
}

/** Store a camera-triggered JPEG using the same private media path as field uploads. */
export async function saveCameraSnapshot(pool, buffer, storage = objectStorage) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer.length > 8 * 1024 * 1024 ||
      buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
    throw Object.assign(new Error("The camera response was not a valid JPEG snapshot."), { statusCode: 502 });
  }
  const id = randomUUID();
  const storageKey = `${id}.jpg`;
  let objectStored = false;
  try {
    const stored = await storage.put(storageKey, Readable.from(buffer));
    objectStored = true;
    await pool.query(
      "INSERT INTO media_assets (id, storage_key, original_name, content_type, size_bytes, sha256, visibility, uploaded_by, storage_provider, object_key) VALUES ($1,$2,$3,'image/jpeg',$4,$5,'private',NULL,$6,$2)",
      [id, storageKey, `camera-event-${id}.jpg`, stored.size_bytes, stored.sha256, stored.provider || "local"]
    );
  } catch (error) {
    if (objectStored) await storage.delete(storageKey).catch(() => {});
    throw error;
  }
  return { id, file_uri: `media://${id}`, file_url: `/api/media/${id}`, size_bytes: buffer.length };
}

export async function deleteCameraSnapshot(pool, id, storage = objectStorage) {
  // Camera event creation may fail after a snapshot upload. Never remove bytes
  // if any record or AI job has already adopted this asset reference.
  const references = await pool.query(
    `SELECT 1
     WHERE EXISTS (
       SELECT 1 FROM app_records r
       WHERE r.data->>'image_uri' = 'media://' || $1::text
          OR r.data->>'photo_uri' = 'media://' || $1::text
          OR r.data->>'audio_uri' = 'media://' || $1::text
          OR r.data->>'image_url' = '/api/media/' || $1::text
          OR r.data->>'photo_url' = '/api/media/' || $1::text
          OR r.data->>'media_asset_id' = $1::text
          OR r.data->>'snapshot_asset_id' = $1::text
          OR r.data->'photos' @> jsonb_build_array('media://' || $1::text)
          OR r.data->'photos' @> jsonb_build_array('/api/media/' || $1::text)
     )
     OR EXISTS (SELECT 1 FROM wildlife_ai_jobs WHERE media_asset_id=$1::uuid)`,
    [id]
  );
  if (references.rowCount) return false;

  // Persist intent before touching the object store. If deletion fails, the
  // metadata remains as a retryable tombstone instead of losing its reference.
  const result = await pool.query(
    "UPDATE media_assets SET storage_state='delete_pending' WHERE id=$1 AND storage_state <> 'deleted' RETURNING COALESCE(object_key, storage_key) AS storage_key",
    [id]
  );
  if (!result.rowCount) return false;
  await storage.delete(result.rows[0].storage_key);
  await pool.query("UPDATE media_assets SET storage_state='deleted' WHERE id=$1", [id]);
  return true;
}

export async function pruneCameraSnapshots(pool, retentionDays = 30, options = {}) {
  const requestedDays = Number(retentionDays);
  const days = Number.isFinite(requestedDays) ? Math.max(1, Math.min(365, requestedDays)) : 30;
  const apply = options.apply === true;
  const requestedLimit = Number(options.limit ?? 100);
  const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(500, Math.floor(requestedLimit))) : 100;
  const result = await pool.query(
    `SELECT id AS event_id
     FROM app_records
     WHERE entity='CameraEvent' AND created_at < now() - make_interval(days => $1::int)
     ORDER BY created_at ASC
     LIMIT $2`, [days, limit]
  );

  // Dry-run is the default. Event pruning never deletes media bytes or metadata.
  if (!apply) return result.rows.length;

  let deletedEvents = 0;
  for (const row of result.rows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const deleted = await client.query(
        `DELETE FROM app_records
         WHERE entity='CameraEvent' AND id=$1 AND created_at < now() - make_interval(days => $2::int)
         RETURNING id`, [row.event_id, days]
      );
      if (!deleted.rowCount) {
        await client.query("COMMIT");
        continue;
      }
      await client.query("COMMIT");
      deletedEvents += 1;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  return deletedEvents;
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
    const result = await pool.query("SELECT id, uploaded_by FROM media_assets WHERE id = $1 AND storage_state = 'ready'", [id]);
    if (!result.rowCount || !(await canAccessMedia(pool, request.user, id, result.rows[0].uploaded_by))) {
      return reply.code(404).send({ error: "File not found." });
    }
    return { signed_url: "/api/media/" + id, file_url: "/api/media/" + id };
  });

  app.get("/api/media/:id", { preHandler: requireAuth }, async (request, reply) => {
    const result = await pool.query("SELECT COALESCE(object_key, storage_key) AS storage_key, content_type, uploaded_by FROM media_assets WHERE id = $1 AND storage_state = 'ready'", [request.params.id]);
    if (!result.rowCount || !(await canAccessMedia(pool, request.user, request.params.id, result.rows[0].uploaded_by))) {
      return reply.code(404).send({ error: "File not found." });
    }
    reply.header("Cache-Control", "private, no-store");
    reply.type(result.rows[0].content_type);
    return reply.send(await objectStorage.get(result.rows[0].storage_key));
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
        OR data->>'photo_url' = $2
        OR data->>'media_asset_id' = $3
        OR data->>'snapshot_asset_id' = $3
        OR data->'photos' @> jsonb_build_array($2)`,
    [uri, url, id]
  );
  return result.rows.some((row) => {
    const record = { ...row.data, id: row.id };
    if (["admin", "researcher", "reviewer"].includes(user.role)) return canReadSite(user, record);
    return Boolean(record.site_id) && canReadSite(user, record);
  });
}

import { createHash, timingSafeEqual } from "node:crypto";
import { createRecord, getRecord, listRecords, updateRecord, canReadSite } from "./records.js";
import { mediaIdFromUri } from "./media.js";
import { ensureAudioEvidenceEnabled } from "./audio-policy.js";
import { enqueueSitePush } from "./notifications.js";
import { sanitizeSpeciesNetResult } from "./speciesnet-policy.js";

const monkeyLabels = new Set(["monkey", "macaque", "rhesus macaque", "rhesus monkey"]);

function fieldPhotoReportResult(value) {
  const safe = sanitizeSpeciesNetResult(value);
  if (!safe || typeof safe !== "object" || Array.isArray(safe)) return { identification: null, detections: [], candidates: [] };
  const finite = (input, max = 1) => {
    const number = Number(input);
    return input !== null && input !== undefined && input !== "" && Number.isFinite(number) && number >= 0 && number <= max ? number : null;
  };
  return {
    identification: typeof safe.identification === "string" ? safe.identification.slice(0, 160) : null,
    confidence: finite(safe.confidence),
    confidence_percent: finite(safe.confidence_percent, 100),
    reason: typeof safe.reason === "string" && /^[a-z0-9_]{1,100}$/i.test(safe.reason) ? safe.reason : null,
    detections: Array.isArray(safe.detections) ? safe.detections.slice(0, 20).map((entry) => ({
      identification: typeof entry?.identification === "string" ? entry.identification.slice(0, 160) : null,
      confidence: finite(entry?.confidence),
      confidence_percent: finite(entry?.confidence_percent, 100),
      requires_expert_review: Boolean(entry?.requires_expert_review),
    })) : [],
    candidates: Array.isArray(safe.candidates) ? safe.candidates.slice(0, 10).map((entry) => ({
      label: typeof entry?.label === "string" ? entry.label.slice(0, 160) : "",
      score: finite(entry?.score),
    })).filter((entry) => entry.label) : [],
  };
}

function normalizeReviewBoxes(boxes, label) {
  if (String(label).toLowerCase() === "false detection" || !Array.isArray(boxes)) return [];
  return boxes.slice(0, 200).flatMap((box) => {
    if (!box || typeof box !== "object" || Array.isArray(box)) return [];
    const x = Number(box.x_norm ?? box.x_min ?? Number(box.x || 0) / 640);
    const y = Number(box.y_norm ?? box.y_min ?? Number(box.y || 0) / 360);
    const width = Number(box.width_norm ?? (box.x_max != null ? Number(box.x_max) - x : Number(box.w || 0) / 640));
    const height = Number(box.height_norm ?? (box.y_max != null ? Number(box.y_max) - y : Number(box.h || 0) / 360));
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return [];
    const left = Math.max(0, Math.min(1, x));
    const top = Math.max(0, Math.min(1, y));
    const right = Math.max(left, Math.min(1, x + width));
    const bottom = Math.max(top, Math.min(1, y + height));
    if (right <= left || bottom <= top) return [];
    const candidateLabel = String(box.label || "").trim();
    const genericLabel = !candidateLabel || /^unknown$|^animal(?:\s*\(\d+%\))?$/i.test(candidateLabel);
    return [{
      ...box,
      label: genericLabel ? label : candidateLabel,
      x_norm: left,
      y_norm: top,
      width_norm: right - left,
      height_norm: bottom - top,
      x_min: left,
      y_min: top,
      x_max: right,
      y_max: bottom,
    }];
  });
}

async function notifyVerifiedMonkey(pool, sample, observation, label, user) {
  if (!observation?.site_id || !monkeyLabels.has(String(label).trim().toLowerCase())) return null;
  let alert;
  try {
    alert = await createRecord(pool, "Alert", {
      verification_sample_id: sample.id,
      observation_id: observation.id,
      title: "Reviewer-confirmed monkey sighting",
      species_name: label,
      site_id: String(observation.site_id),
      site_name: String(observation.site_name || "Research site"),
      status: "verified",
      acknowledged: false,
      triggered_at: new Date().toISOString(),
      is_demo: false,
    }, user.id);
  } catch (error) {
    if (error.code !== "23505") throw error;
    const previous = await pool.query(
      "SELECT id, data FROM app_records WHERE entity = 'Alert' AND data->>'verification_sample_id' = $1 LIMIT 1",
      [sample.id]
    );
    alert = previous.rowCount ? { ...previous.rows[0].data, id: previous.rows[0].id } : null;
  }
  if (!alert) return null;
  const delivery = await enqueueSitePush(pool, observation.site_id, "verified-monkey-" + sample.id, {
    title: "Verified monkey sighting",
    body: "A reviewer confirmed monkey activity at a site you follow. Keep a safe distance and check the app for approved local guidance.",
  });
  return { alert, delivery };
}

export function normalizeCaptureLocation(body = {}) {
  const latitude = body.latitude == null || body.latitude === "" ? null : Number(body.latitude);
  const longitude = body.longitude == null || body.longitude === "" ? null : Number(body.longitude);
  if ((latitude == null) !== (longitude == null) ||
      (latitude != null && (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180))) {
    throw Object.assign(new Error("Latitude and longitude must be provided together and within valid ranges."), { statusCode: 400 });
  }
  const hasLocation = latitude != null && longitude != null;
  const requestedLocationStatus = String(body.location_status || "").slice(0, 24);
  const requestedLocationSource = String(body.location_source || "").slice(0, 24);
  const manual = requestedLocationStatus === "manual" || requestedLocationSource === "manual";
  const locationStatus = !hasLocation ? "pending"
    : manual ? "manual"
      : requestedLocationStatus === "stale" ? "stale" : "fresh";
  const locationSource = !hasLocation ? "none" : manual ? "manual" : "gps";
  const locationCapturedAt = hasLocation && body.location_captured_at && Number.isFinite(Date.parse(body.location_captured_at))
    ? new Date(body.location_captured_at).toISOString() : null;
  let timezone = "UTC";
  try {
    const candidateTimezone = String(body.timezone || "UTC").slice(0, 80);
    Intl.DateTimeFormat("en-US", { timeZone: candidateTimezone });
    timezone = candidateTimezone;
  } catch { /* Persist a safe timezone when a device sends an invalid zone name. */ }
  const rawAccuracy = Number(body.accuracy);
  return {
    latitude,
    longitude,
    location_accuracy_m: hasLocation && Number.isFinite(rawAccuracy) && rawAccuracy >= 0 ? rawAccuracy : null,
    location_captured_at: locationCapturedAt,
    location_status: locationStatus,
    location_source: locationSource,
    timezone,
  };
}

async function createCapture(pool, body, user, isPublic = false, hooks = {}) {
  if (isPublic && body.consent !== true) {
    throw Object.assign(new Error("Consent is required before submitting a public wildlife photo."), { statusCode: 400 });
  }
  if (user && !["admin", "researcher", "reviewer", "field_officer", "field_worker", "community_reporter", "user", "farmer"].includes(user.role)) {
    throw Object.assign(new Error("Your account cannot submit field observations."), { statusCode: 403 });
  }
  const reportToken = String(body.report_access_token || "");
  if (isPublic && !/^[a-f0-9]{64}$/i.test(reportToken)) throw Object.assign(new Error("A secure report access token is required."), { statusCode: 400 });
  const reportTokenHash = reportToken ? createHash("sha256").update(reportToken).digest("hex") : null;
  const photoUri = String(body.photo_uri || body.file_uri || "");
  const mediaId = mediaIdFromUri(photoUri);
  if (!mediaId) throw Object.assign(new Error("A valid uploaded photo is required."), { statusCode: 400 });
  const media = await pool.query("SELECT id FROM media_assets WHERE id = $1 AND content_type LIKE 'image/%'", [mediaId]);
  if (!media.rowCount) throw Object.assign(new Error("Uploaded photo was not found."), { statusCode: 404 });
  const audioUri = String(body.audio_uri || "");
  if (audioUri) ensureAudioEvidenceEnabled();
  if (isPublic && audioUri && body.audio_consent !== true) {
    throw Object.assign(new Error("Separate consent is required before sharing a voice recording."), { statusCode: 400 });
  }
  const audioMediaId = audioUri ? mediaIdFromUri(audioUri) : null;
  if (audioUri && !audioMediaId) throw Object.assign(new Error("The voice recording reference is invalid."), { statusCode: 400 });
  if (audioMediaId) {
    const audio = await pool.query("SELECT id FROM media_assets WHERE id = $1 AND content_type LIKE 'audio/%'", [audioMediaId]);
    if (!audio.rowCount) throw Object.assign(new Error("The voice recording was not found."), { statusCode: 404 });
  }

  const captureId = String(body.capture_id || body.event_id || mediaId);
  if (captureId.length > 180) throw Object.assign(new Error("Capture ID is too long."), { statusCode: 400 });
  const duplicate = await pool.query(
    "SELECT id FROM app_records WHERE entity = 'WildlifeObservation' AND data->>'capture_id' = $1 LIMIT 1",
    [captureId]
  );
  if (duplicate.rowCount) {
    const observationId = String(duplicate.rows[0].id);
    let existingJob = await pool.query(
      "SELECT status, result, model_version, updated_at, report_token_hash FROM wildlife_ai_jobs WHERE capture_id = $1",
      [captureId]
    );

    // Recover an interrupted first submission: an observation may have been saved
    // before its verification sample or durable AI job was created.
    if (!existingJob.rowCount) {
      const savedObservation = await pool.query(
        "SELECT data FROM app_records WHERE entity = 'WildlifeObservation' AND id = $1",
        [observationId]
      );
      const observationData = savedObservation.rows[0]?.data || {};
      const mediaIdForJob = String(observationData.media_asset_id || mediaIdFromUri(observationData.photos?.[0]) || mediaId || "");
      if (!mediaIdForJob) throw Object.assign(new Error("The saved photo reference is missing; please submit the photo again."), { statusCode: 409 });

      let savedSample = await pool.query(
        "SELECT id FROM app_records WHERE entity = 'VerificationSample' AND data->>'capture_id' = $1 LIMIT 1",
        [captureId]
      );
      let verificationSampleId = savedSample.rows[0]?.id;
      if (!verificationSampleId) {
        const recoveredSample = await createRecord(pool, "VerificationSample", {
          capture_id: captureId,
          observation_id: observationId,
          image_uri: observationData.photos?.[0] || photoUri,
          image_url: "/api/media/" + mediaIdForJob,
          audio_uri: observationData.audio_uri || null,
          species_name: "Unverified",
          status: "pending",
          source: "recovered_capture",
          captured_at: observationData.observed_at || new Date().toISOString(),
          site_id: observationData.site_id || "",
          site_name: observationData.site_name || "",
          latitude: observationData.latitude ?? null,
          longitude: observationData.longitude ?? null,
          visibility: observationData.visibility || "reviewer_only",
        }, null);
        verificationSampleId = recoveredSample.id;
      }
      await pool.query(
        "INSERT INTO wildlife_ai_jobs (capture_id, observation_id, verification_sample_id, media_asset_id, report_token_hash) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (capture_id) DO NOTHING",
        [captureId, observationId, String(verificationSampleId), mediaIdForJob, reportTokenHash]
      );
      existingJob = await pool.query(
        "SELECT status, result, model_version, updated_at, report_token_hash FROM wildlife_ai_jobs WHERE capture_id = $1",
        [captureId]
      );
    }

    if (isPublic) {
      const stored = String(existingJob.rows[0]?.report_token_hash || "");
      const supplied = String(reportTokenHash || "");
      const matches = stored.length === supplied.length && stored.length > 0 &&
        timingSafeEqual(Buffer.from(stored, "hex"), Buffer.from(supplied, "hex"));
      if (!matches) throw Object.assign(new Error("This report ID is already in use. Start a new capture to protect report privacy."), { statusCode: 409 });
    }
    const job = existingJob.rows[0];
    return {
      observation: { id: observationId },
      duplicate: true,
      photo_report: {
        capture_id: captureId,
        status: job.status,
        result: sanitizeSpeciesNetResult(job.result),
        model_version: job.model_version,
        updated_at: job.updated_at,
      },
    };
  }

  let siteId = isPublic ? "" : String(body.site_id || "");
  if (user && !["admin", "researcher"].includes(user.role)) {
    if (siteId && !(user.site_ids || []).includes(siteId)) {
      throw Object.assign(new Error("You can only submit reports for sites assigned to your account."), { statusCode: 403 });
    }
    if (!siteId && (user.site_ids || []).length === 1) siteId = String(user.site_ids[0]);
  }
  const site = siteId ? await getRecord(pool, "Site", siteId) : null;
  if (siteId && !site) throw Object.assign(new Error("Selected research site was not found."), { statusCode: 404 });
  const visibility = siteId ? "site" : "reviewer_only";

  const observedAt = body.captured_at || new Date().toISOString();
  const location = normalizeCaptureLocation(body);
  let observation;
  try {
    observation = await createRecord(pool, "WildlifeObservation", {
    observation_id: "FC-" + captureId.slice(-14).toUpperCase(),
    capture_id: captureId,
    source: isPublic ? "public_mobile_capture" : "field_mobile_capture",
    species: "",
    species_name: "Unverified",
    count: null,
    observation_type: "wildlife_sighting",
    behavior: "",
    ...location,
    location_name: String(body.location_name || ""),
    province: String(body.province || ""),
    district: String(body.district || ""),
    site_id: siteId,
    site_name: String(site?.name || ""),
    plot_id: String(body.plot_id || ""),
    photos: [photoUri],
    media_asset_id: mediaId,
    audio_uri: audioUri || null,
    audio_media_asset_id: audioMediaId,
    consent_given: isPublic ? true : undefined,
    consent_at: isPublic && body.consent_at && Number.isFinite(Date.parse(body.consent_at)) ? new Date(body.consent_at).toISOString() : null,
    consent_text_version: isPublic ? String(body.consent_text_version || "wlms-public-capture-v1").slice(0, 80) : null,
    notes: String(body.notes || "").slice(0, 4000),
    observed_by: user?.id || null,
    observer_name: String(body.submitter_name || user?.full_name || user?.email || "Community Reporter"),
    verified: false,
    review_status: "pending",
    observed_at: observedAt,
    is_demo: false,
    visibility,
    }, user?.id || null);
  } catch (error) {
    if (error.code !== "23505") throw error;
    const existing = await pool.query(
      "SELECT id FROM app_records WHERE entity = 'WildlifeObservation' AND data->>'capture_id' = $1 LIMIT 1",
      [captureId]
    );
    if (!existing.rowCount) throw error;
    return { observation: { id: existing.rows[0].id }, duplicate: true };
  }

  const verification = await createRecord(pool, "VerificationSample", {
    capture_id: captureId,
    observation_id: observation.id,
    image_uri: photoUri,
    image_url: "/api/media/" + mediaId,
    audio_uri: audioUri || null,
    species_name: "Unverified",
    status: "pending",
    source: isPublic ? "public_capture" : "field_capture",
    captured_at: observedAt,
    site_id: siteId,
    site_name: String(site?.name || ""),
    latitude: observation.latitude,
    longitude: observation.longitude,
    location_accuracy_m: observation.location_accuracy_m,
    location_captured_at: observation.location_captured_at,
    location_status: observation.location_status,
    location_source: observation.location_source,
    timezone: observation.timezone,
    visibility,
  }, user?.id || null);

  const aiJob = await pool.query(
    "INSERT INTO wildlife_ai_jobs (capture_id, observation_id, verification_sample_id, media_asset_id, report_token_hash) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (capture_id) DO NOTHING RETURNING id, status",
    [captureId, String(observation.id), String(verification.id), mediaId, reportTokenHash]
  );
  const photoReport = { capture_id: captureId, status: aiJob.rows[0]?.status || "queued", message: "Photo received. AI analysis is queued; identification remains unverified until expert review." };

  let agentTaskSync = { created: false, status: "not_configured" };
  if (typeof hooks.onCaptureCreated === "function") {
    try {
      agentTaskSync = await hooks.onCaptureCreated({ observation, verificationSample: verification, requesterId: user?.id || null });
    } catch {
      agentTaskSync = { created: false, status: "pending_reconciliation" };
    }
  }
  return {
    observation,
    classification: { species_name: "Unverified", confidence: null, status: "pending_human_review" },
    classifier_source: "human_review_pending",
    escalated: false,
    verification_sample: verification,
    photo_report: photoReport,
    agent_task_sync: agentTaskSync,
    duplicate: false,
  };
}

async function handleVerification(pool, body, user, hooks = {}) {
  const action = String(body.action || "");
  if (action === "serveNext" || action === "reviewQueue") {
    const queue = await listRecords(pool, "VerificationSample", { status: "pending" }, {
      sort: "created_date", limit: action === "serveNext" ? 1 : 100,
    }, user);
    const votes = await listRecords(pool, "ClassificationVote", { user_id: user.id }, { limit: 1000 }, user);
    if (action === "serveNext") return { sample: queue[0] || null, queueCount: queue.length, playerStats: { votes: votes.length } };
    const queueWithVotes = await Promise.all(queue.map(async (sample) => {
      const sampleVotes = await listRecords(pool, "ClassificationVote", { sample_id: sample.id }, { limit: 500 }, user);
      const distribution = sampleVotes.reduce((counts, vote) => {
        const label = String(vote.voted_label || "");
        if (label) counts[label] = (counts[label] || 0) + 1;
        return counts;
      }, {});
      const consensus = Object.entries(distribution).sort((a, b) => b[1] - a[1])[0];
      return { ...sample, votes: sampleVotes, consensus_label: sample.consensus_label || consensus?.[0] || "" };
    }));
    return { queue: queueWithVotes };
  }
  if (action === "getPlayerStats") {
    const votes = await listRecords(pool, "ClassificationVote", { user_id: user.id }, { limit: 1000 }, user);
    return { stats: { votes: votes.length, total_points: 0, verified_count: 0, accuracy_pct: 0, current_streak: 0, best_streak: 0, progress: 0 } };
  }
  if (action === "getLeaderboard") return { leaderboard: [] };
  if (action === "submitVote" || action === "vote" || action === "castVote") {
    const sampleId = String(body.sample_id || "");
    const sample = sampleId ? await getRecord(pool, "VerificationSample", sampleId) : null;
    if (!sample) throw Object.assign(new Error("Review sample not found."), { statusCode: 404 });
    if (!canReadSite(user, sample)) throw Object.assign(new Error("Review sample not found."), { statusCode: 404 });
    const votedLabel = String(body.voted_label || body.label || "").trim().slice(0, 120);
    if (!votedLabel) throw Object.assign(new Error("Choose a label before submitting your vote."), { statusCode: 400 });
    const priorVotes = await listRecords(pool, "ClassificationVote", { sample_id: sampleId, user_id: user.id }, { limit: 10 }, user);
    const vote = priorVotes[0]
      ? await updateRecord(pool, "ClassificationVote", priorVotes[0].id, {
          voted_label: votedLabel,
          training_comment: String(body.training_comment || "").slice(0, 2000),
        }, user.id)
      : await createRecord(pool, "ClassificationVote", {
      sample_id: sampleId,
      user_id: user.id,
      voted_label: votedLabel,
      training_comment: String(body.training_comment || "").slice(0, 2000),
      created_at: new Date().toISOString(),
      }, user.id);
    const allVotes = await listRecords(pool, "ClassificationVote", { sample_id: sampleId }, { limit: 500 }, user);
    const counts = allVotes.reduce((map, entry) => {
      map[entry.voted_label] = (map[entry.voted_label] || 0) + 1;
      return map;
    }, {});
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    const consensusLabel = top?.[0] || "";
    await updateRecord(pool, "VerificationSample", sampleId, {
      consensus_label: consensusLabel,
      vote_count: allVotes.length,
      consensus_count: top?.[1] || 0,
    }, user.id);
    return { success: true, confirmed: false, pointsAwarded: 0, vote, consensus: { label: consensusLabel, count: top?.[1] || 0, total: allVotes.length, needsExpert: allVotes.length > 1 } };
  }
  if (action === "confirmLabel" || action === "overrideLabel") {
    if (!["admin", "researcher", "reviewer"].includes(user.role)) {
      throw Object.assign(new Error("Reviewer access is required."), { statusCode: 403 });
    }
    const sampleId = String(body.sample_id || "");
    const sample = sampleId ? await getRecord(pool, "VerificationSample", sampleId) : null;
    if (!sample) throw Object.assign(new Error("Review sample not found."), { statusCode: 404 });
    if (!canReadSite(user, sample)) throw Object.assign(new Error("Review sample not found."), { statusCode: 404 });
    const label = String(body.label || sample.consensus_label || "").trim().slice(0, 120);
    if (!label) throw Object.assign(new Error("A review label is required. Choose a consensus label or use the override action."), { statusCode: 400 });
    const reviewedAt = new Date().toISOString();
    const boundingBoxes = normalizeReviewBoxes(body.bounding_boxes || sample.bounding_boxes, label);
    const datasetPayload = {
      image_url: sample.image_url || "",
      image_uri: sample.image_uri || "",
      media_id: sample.media_id || "",
      video_url: sample.video_url || "",
      correct_label: label,
      species: label,
      bounding_boxes: boundingBoxes,
      site_id: sample.site_id || "",
      site_name: sample.site_name || "",
      latitude: sample.latitude ?? null,
      longitude: sample.longitude ?? null,
      captured_at: sample.captured_at || sample.created_date || reviewedAt,
      verified_by: user.id,
      verified_at: reviewedAt,
      status: "verified",
      source_sample_id: sampleId,
      ai_prediction: sample.ai_prediction || null,
      ai_confidence: sample.ai_confidence !== null && sample.ai_confidence !== undefined && Number.isFinite(Number(sample.ai_confidence))
        ? Number(sample.ai_confidence) : null,
      ai_model_version: sample.ai_model_version || null,
      queued_for_training: false,
      is_demo: false,
    };
    const priorDataset = await pool.query(
      "SELECT id FROM app_records WHERE entity = 'DatasetRecord' AND data->>'source_sample_id' = $1 LIMIT 1",
      [sampleId]
    );
    const datasetRecord = priorDataset.rowCount
      ? await updateRecord(pool, "DatasetRecord", priorDataset.rows[0].id, datasetPayload, user.id)
      : await createRecord(pool, "DatasetRecord", datasetPayload, user.id);
    const updated = await updateRecord(pool, "VerificationSample", sampleId, {
      status: "verified", verified: true, verified_by: user.id,
      verified_at: reviewedAt, verified_label: label, bounding_boxes: boundingBoxes,
    }, user.id);
    const aiJob = await pool.query("SELECT id FROM wildlife_ai_jobs WHERE verification_sample_id = $1", [sampleId]);
    if (aiJob.rowCount) {
      await pool.query("INSERT INTO wildlife_ai_reviews (job_id, reviewer_id, decision, verified_label, notes) VALUES ($1, $2, $3, $4, $5)", [aiJob.rows[0].id, user.id, action === "confirmLabel" ? "confirmed" : "corrected", label, String(body.review_notes || body.training_comment || "").slice(0, 2000)]);
      await pool.query(
        `UPDATE wildlife_ai_jobs
         SET status = 'expert_verified',
             result = COALESCE(result, '{}'::jsonb) || jsonb_build_object(
               'human_review', jsonb_build_object(
                 'decision', $2::text,
                 'verified_label', $3::text,
                 'reviewed_at', $4::text
               )
             ),
             updated_at = now()
         WHERE id = $1`,
        [aiJob.rows[0].id, action === "confirmLabel" ? "confirmed" : "corrected", label, reviewedAt]
      );
    }
    await updateRecord(pool, "WildlifeObservation", String(sample.observation_id), {
      verified: true, review_status: "verified", species_name: label,
    }, user.id).catch(() => null);
    const observation = sample.observation_id
      ? await getRecord(pool, "WildlifeObservation", String(sample.observation_id))
      : null;
    let alert = null;
    let notificationError = null;
    try {
      alert = await notifyVerifiedMonkey(pool, sample, observation, label, user);
    } catch {
      notificationError = "notification_outbox_unavailable";
    }
    let taskSync = { updated: 0 };
    if (typeof hooks.onHumanReview === "function") {
      try {
        taskSync = await hooks.onHumanReview({
          sampleId,
          reviewerId: user.id,
          verifiedLabel: label,
          outbox: alert?.delivery || null,
        });
      } catch {
        taskSync = { updated: 0, status: "pending_reconciliation" };
      }
    }
    return { sample: updated, dataset_record: datasetRecord, success: true, alert, notification_status: notificationError || (alert?.delivery ? "queued_or_not_configured" : "not_applicable"), agent_task_sync: taskSync };
  }
  throw Object.assign(new Error("Unsupported verification action."), { statusCode: 400 });
}

export async function handleFunction(pool, name, body, user, hooks = {}) {
  if (name === "publicCapture") return createCapture(pool, body, null, true, hooks);
  if (!user) throw Object.assign(new Error("Authentication required"), { statusCode: 401 });

  if (name === "fieldPhotoReport") {
    const captureId = String(body.capture_id || "");
    if (!captureId || captureId.length > 180) {
      throw Object.assign(new Error("Photo report not found."), { statusCode: 404 });
    }
    const result = await pool.query(
      `SELECT job.status, job.result, job.model_version, job.updated_at,
              observation.created_by, observation.data->>'observed_by' AS observed_by,
              observation.data->>'site_id' AS site_id
         FROM wildlife_ai_jobs AS job
         JOIN app_records AS observation
           ON observation.entity = 'WildlifeObservation'
          AND observation.id = job.observation_id
        WHERE job.capture_id = $1`,
      [captureId]
    );
    const row = result.rows[0];
    if (!row) throw Object.assign(new Error("Photo report not found."), { statusCode: 404 });
    const privileged = ["admin", "researcher", "reviewer"].includes(user.role);
    const isOwner = [row.created_by, row.observed_by].some((owner) => owner != null && String(owner) === String(user.id));
    const hasSiteAccess = row.site_id && (user.site_ids || []).map(String).includes(String(row.site_id));
    if (!privileged && !isOwner && !hasSiteAccess) {
      throw Object.assign(new Error("Photo report not found."), { statusCode: 404 });
    }
    return {
      report: {
        capture_id: captureId,
        status: row.status,
        result: fieldPhotoReportResult(row.result),
        model_version: typeof row.model_version === "string" ? row.model_version.slice(0, 80) : null,
        updated_at: row.updated_at,
        verified: row.status === "expert_verified",
      },
    };
  }

  if (name === "fieldCapture") {
    if ((body.action || "processCapture") !== "processCapture") {
      throw Object.assign(new Error("Unsupported field-capture action."), { statusCode: 400 });
    }
    return createCapture(pool, body, user, false, hooks);
  }
  if (name === "individualId") {
    return { status: "pending_human_review", matches: [], message: "Automatic individual matching is not configured. Reviewers must compare images manually." };
  }
  if (name === "yoloRetrain") {
    return { status: "not_configured", message: "Model training is not configured. Human-reviewed labels are retained for a later local model." };
  }
  if (name === "flagshipAlert") {
    const alert = await createRecord(pool, "Alert", {
      title: "Wildlife observation requires review",
      species_name: String(body.species_name || "Unknown"),
      location_name: String(body.location || ""),
      latitude: body.latitude ?? null,
      longitude: body.longitude ?? null,
      image_url: String(body.image_url || ""),
      status: "pending_review",
      triggered_at: new Date().toISOString(),
      is_demo: false,
    }, user.id);
    return { alert, status: "created" };
  }
  if (name === "verificationGame") return handleVerification(pool, body, user, hooks);
  throw Object.assign(new Error("Unknown server function: " + name), { statusCode: 404 });
}

export function registerFunctionRoutes(app, pool, requireAuth, checkOrigin, hooks = {}) {
  app.get("/api/public/photo-reports/:captureId", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request, reply) => {
    const captureId = String(request.params.captureId || "");
    const token = String(request.headers["x-wlms-report-token"] || "");
    if (!captureId || captureId.length > 180 || !/^[a-f0-9]{64}$/i.test(token)) return reply.code(404).send({ error: "Photo report not found." });
    const found = await pool.query("SELECT status, result, model_version, updated_at, report_token_hash FROM wildlife_ai_jobs WHERE capture_id = $1", [captureId]);
    if (!found.rowCount) return reply.code(404).send({ error: "Photo report not found." });
    const stored = String(found.rows[0].report_token_hash || "");
    const supplied = createHash("sha256").update(token).digest("hex");
    const valid = stored.length === supplied.length && stored.length > 0 && timingSafeEqual(Buffer.from(stored, "hex"), Buffer.from(supplied, "hex"));
    if (!valid) return reply.code(404).send({ error: "Photo report not found." });
    const row = found.rows[0];
    return { report: { status: row.status, result: sanitizeSpeciesNetResult(row.result), model_version: row.model_version, updated_at: row.updated_at, verified: row.status === "expert_verified" } };
  });
  app.post("/api/functions/:name", async (request, reply) => {
    const name = String(request.params.name);
    if (name !== "publicCapture") {
      await requireAuth(request, reply);
      if (reply.sent) return;
    }
    if (!checkOrigin(request, reply)) return;
    const result = await handleFunction(pool, name, request.body || {}, request.user || null, hooks);
    return { data: result, ...result };
  });
}

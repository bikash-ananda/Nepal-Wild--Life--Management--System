// Read-only storage and retention inspection. Results are computed on demand and never persisted.
const MAX_DAYS = 3650;
function boundedDays(value, fallback) {
  const number = Number(value);
  if (!Number.isInteger(number)) return fallback;
  if (number === 0) return fallback;
  return Math.max(1, Math.min(MAX_DAYS, number));
}

const MEDIA_SUMMARY_SQL = `
SELECT
  count(*)::bigint AS asset_count,
  COALESCE(sum(size_bytes),0)::bigint AS total_bytes,
  count(*) FILTER (WHERE created_at < now() - make_interval(days => $1::int))::bigint AS older_than_policy_count,
  COALESCE(sum(size_bytes) FILTER (WHERE created_at < now() - make_interval(days => $1::int)),0)::bigint AS older_than_policy_bytes,
  count(*) FILTER (WHERE visibility='private')::bigint AS private_count
FROM media_assets
`;
const ORPHAN_MEDIA_SQL = `
SELECT count(*)::bigint AS orphan_count,
       COALESCE(sum(m.size_bytes),0)::bigint AS orphan_bytes
FROM media_assets m
WHERE NOT EXISTS (
 SELECT 1 FROM app_records r
 WHERE r.data->>'image_uri' = 'media://' || m.id::text
    OR r.data->>'photo_uri' = 'media://' || m.id::text
    OR r.data->>'audio_uri' = 'media://' || m.id::text
    OR r.data->>'image_url' = '/api/media/' || m.id::text
    OR r.data->>'photo_url' = '/api/media/' || m.id::text
    OR r.data->>'media_asset_id' = m.id::text
    OR r.data->'photos' @> jsonb_build_array('media://' || m.id::text)
    OR r.data->'photos' @> jsonb_build_array('/api/media/' || m.id::text)
)
`;
const AUDIT_SUMMARY_SQL = `
SELECT count(*)::bigint AS total_count,
 count(*) FILTER (WHERE created_at < now() - make_interval(days => $1::int))::bigint AS older_than_policy_count
FROM audit_events
`;
const CAMERA_EVENT_SQL = `
SELECT count(*)::bigint AS total_count,
 count(*) FILTER (WHERE created_at < now() - make_interval(days => $1::int))::bigint AS older_than_policy_count
FROM app_records WHERE entity='CameraEvent'
`;

export async function inspectDataLifecycle(pool, {
  now = () => new Date(),
  mediaRetentionDays = 365,
  auditRetentionDays = 180,
  cameraEventRetentionDays = 30,
} = {}) {
  const policy = {
    mediaRetentionDays: boundedDays(mediaRetentionDays, 365),
    auditRetentionDays: boundedDays(auditRetentionDays, 180),
    cameraEventRetentionDays: boundedDays(cameraEventRetentionDays, 30),
  };
  const client = await pool.connect();
  let transaction = false;
  try {
    await client.query("BEGIN");
    transaction = true;
    await client.query("SET TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout='5s'");
    await client.query("SET LOCAL lock_timeout='1s'");
    const [media, orphan, audit, camera] = await Promise.all([
      client.query(MEDIA_SUMMARY_SQL, [policy.mediaRetentionDays]),
      client.query(ORPHAN_MEDIA_SQL),
      client.query(AUDIT_SUMMARY_SQL, [policy.auditRetentionDays]),
      client.query(CAMERA_EVENT_SQL, [policy.cameraEventRetentionDays]),
    ]);
    await client.query("COMMIT");
    transaction = false;
    const bytes = value => Number(value || 0);
    return {
      engine: "data_lifecycle",
      mode: "read_only_on_demand",
      inspectedAt: now().toISOString(),
      persistedReport: false,
      policy,
      storage: {
        media: {
          assets: bytes(media.rows[0]?.asset_count),
          totalBytes: bytes(media.rows[0]?.total_bytes),
          olderThanPolicy: bytes(media.rows[0]?.older_than_policy_count),
          olderThanPolicyBytes: bytes(media.rows[0]?.older_than_policy_bytes),
          privateAssets: bytes(media.rows[0]?.private_count),
        },
        unreferencedMediaCandidates: {
          assets: bytes(orphan.rows[0]?.orphan_count),
          bytes: bytes(orphan.rows[0]?.orphan_bytes),
        },
      },
      records: {
        auditEvents: {
          total: bytes(audit.rows[0]?.total_count),
          olderThanPolicy: bytes(audit.rows[0]?.older_than_policy_count),
        },
        cameraEvents: {
          total: bytes(camera.rows[0]?.total_count),
          olderThanPolicy: bytes(camera.rows[0]?.older_than_policy_count),
        },
      },
      recommendations: [
        "Unreferenced media is only a candidate: verify references and legal/incident holds before deletion.",
        "Do not retain continuous CCTV footage by default; retain only approved incident evidence under a documented case policy.",
        "Do not create additional copies of the lifecycle report; it is generated on demand and not stored.",
        "Apply retention changes only through an approved, reversible, bounded cleanup operation with a dry-run and audit record.",
      ],
      limitations: [
        "This report counts metadata and bytes; it does not inspect or copy media contents.",
        "Unreferenced detection covers known WLMS media reference fields; unknown external references must be checked before deletion.",
        "No records, files, logs, or backups are deleted by this engine.",
      ],
    };
  } catch (error) {
    if (transaction) { try { await client.query("ROLLBACK"); } catch {} }
    throw error;
  } finally {
    client.release();
  }
}

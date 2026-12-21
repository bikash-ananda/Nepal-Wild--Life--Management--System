# WLMS Media Storage and Data Lifecycle Architecture

**Status:** approved implementation direction; provider integration and destructive automation remain gated.

## Goals

WLMS must support high-volume public wildlife photography, researcher galleries, protected field evidence, and reusable AI training datasets without turning the application server disk into the media warehouse. PostgreSQL stores metadata, permissions, provenance, references, and workflow state; object storage holds binary media.

## Media classes

1. **Public gallery media** — researcher-contributed or otherwise licensed media approved for public viewing. Store in public-read object storage/CDN only after moderation and rights review. Keep attribution, license, contributor, source, and consent records. Public visibility does not imply permission for AI training or redistribution.
2. **Protected evidence** — citizen reports, sensitive species/locality records, conflict evidence, and restricted research media. Private object storage, least-privilege access, short-lived signed URLs, and independent recovery copy for critical evidence.
3. **AI dataset media** — only explicitly licensed/consented and reviewed media. Dataset manifests reference immutable asset IDs and checksums; annotations, taxonomy, reviewer, model/dataset versions, split, and provenance remain structured records. Training/validation/test splits must avoid leakage by site, camera, time, or individual where feasible.
4. **Derived media** — thumbnails, resized previews, crops, embeddings, and transcodes are reproducible derivatives with parent asset IDs and processing versions. They can have shorter retention than originals.
5. **Temporary media** — failed/incomplete uploads, caches, and processing intermediates. Expire automatically only after age, job state, and reference checks pass.

## Storage topology

- **Application server:** API, PostgreSQL, queues, metadata, and bounded temporary staging only.
- **Primary object storage:** S3-compatible provider for public and private objects. Provider adapters must keep the application independent of one vendor.
- **Public delivery:** CDN/public object URL for explicitly public assets; never proxy large public originals through the API server.
- **Protected delivery:** authenticated API authorization followed by short-lived signed object URLs; do not expose bucket credentials to clients.
- **Secondary copy/archive:** independent provider or region for critical evidence and database backups. A free tier is suitable for experiments or non-critical derivatives, not as the sole durable copy.
- **Provider policy:** record quotas, request limits, egress, lifecycle rules, region, durability terms, and cost alerts. Never assume “free” means unlimited or permanent.

## Metadata and provenance contract

Every unique asset should have an immutable asset ID, SHA-256, byte size, MIME type, dimensions/duration, storage provider/bucket/key, visibility, class, uploader/contributor, created/uploaded time, observed time and timezone, source device/site, location and accuracy where permitted, consent/license, retention class, legal/evidence hold, processing state, and replica/checksum status.

Keep the following separate:
- original uploaded evidence;
- AI predictions with model/version/confidence;
- expert-confirmed observation and reviewer/audit trail.

An observation may reference an asset without owning its bytes. Multiple reports or gallery collections may reference one deduplicated binary object while retaining separate observation and attribution records.

## Duplicate and quality workflow

- Exact duplicate: SHA-256 match. Reuse the same immutable blob but preserve each submission/observation and attribution.
- Near duplicate: perceptual hash or visual similarity is a review/grouping signal only; never automatically delete based on similarity.
- Quality checks: corrupt/unsupported file, blur, darkness, resolution, empty-frame likelihood, and metadata completeness.
- Model non-detection is not proof that an image is empty or valueless. Rare species, poor lighting, and out-of-distribution media require conservative review.
- Use a quarantine state before deletion. Keep a reason code, detector/version, actor, decision timestamp, and reversible window.
- Delete bytes only after checking every structured reference, active processing job, gallery/dataset membership, evidence/legal hold, and required replica. Unknown references mean retain.

## Lifecycle state machine

`received -> validated -> stored -> processing -> reviewed -> classified -> active/archive/quarantine -> deletion_approved -> deleted`

Failed uploads and derived caches can use shorter, explicit TTLs. Original evidence must not inherit a generic media TTL. Continuous CCTV recording remains disabled unless an approved use case and capacity budget are established; event snapshots follow their own evidence policy.

## Safe deletion requirements

- Dry-run by default for new cleanup policies.
- Use a durable deletion queue with idempotency, bounded batches, leases, retries, and audit events.
- Commit metadata deletion/tombstone before unlinking the local file or deleting a remote object. If object deletion fails, leave a retryable orphan/tombstone; never roll back metadata after bytes have already been irreversibly removed.
- Enforce foreign keys and a normalized media-reference registry. Until all legacy JSON references are migrated, use conservative reference detection and retain uncertain assets.
- Never delete an asset referenced by `wildlife_ai_jobs`, an observation, a camera event, a public gallery, a dataset manifest, or a protected case.
- Test restore and checksum verification before deleting a secondary copy.

## Implementation phases

1. Inventory current media tables, JSON reference fields, local volume usage, object counts, daily ingestion, and existing gallery/research workflows. No deletion or migration.
2. Add normalized asset/reference/replica/provenance metadata and compatibility readers for existing `media://` IDs.
3. Add an S3-compatible storage adapter and a small, non-production provider proof-of-concept. Keep local storage as a fallback during migration.
4. Add researcher gallery publication, attribution/license/consent controls, and separate AI-training permission.
5. Add duplicate grouping, quality scoring, quarantine, review, and dry-run reports.
6. Add approved bounded cleanup and archive/replication automation after tests and restore drills.
7. Measure cost, throughput, queue lag, storage growth, and restore time before scaling.

## Initial acceptance criteria

- Public media can be served from object storage/CDN without loading the API server disk.
- Protected evidence is not publicly addressable and sensitive coordinates are not exposed in gallery metadata.
- A single binary blob can be referenced by multiple observations/collections without losing their provenance.
- AI-training consent/license is independent from public display permission.
- Duplicate detection never merges distinct observations.
- Quality/model non-detection never triggers automatic original deletion.
- A dry-run lists exact candidates and reasons; a live deletion requires all reference/hold/replica checks.
- A failed object deletion is retried without losing its metadata trail.
- Database and media restore are verified together.

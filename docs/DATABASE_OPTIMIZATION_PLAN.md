# WLMS Database Optimization and Implementation Plan

**Baseline:** `main` at `a9be3216bb70bcfd4c0a1e76ac9c4e02eee006ae`  
**Companion:** [FRONTEND_FEATURE_DATABASE_MAP.md](./FRONTEND_FEATURE_DATABASE_MAP.md)  
**Status:** Phase 0 design artifact. No schema migration is included in this change.

## 1. Current-state findings

The current system is a hybrid PostgreSQL design:

- Generic business records use `app_records` with composite key `(entity, id)` and JSONB `data`.
- The generic table already has entity/time, entity/site, entity/alert-recipient indexes, a JSONB GIN index, and a unique capture-id index for `WildlifeObservation`.
- `media_assets` stores a local `storage_key`, filename, content type, byte size, SHA-256, visibility and uploader.
- `wildlife_ai_jobs` references `media_assets` and has queue/status indexes. `wildlife_ai_reviews` stores reviewer decisions separately.
- Dedicated tables already cover operational/security-sensitive data such as camera credentials, notification delivery, alert subscriptions, audit events, agent orchestration and DBA approvals.

This is not a blank database design. The goal is to extend the existing system only where frontend workflows, query patterns or integrity rules prove the need.

## 2. Problems to address in priority order

### P0 — Correctness and access control

- Trace every page to its actual backend route and role check; navigation visibility alone is not authorization.
- Define explicit schemas/validation for each `app_records.entity` payload and reject unknown/invalid fields for critical records.
- Confirm site/farm ownership and tenant boundaries for observations, cameras, devices, media and notifications.
- Move media reference relationships toward explicit IDs/relations rather than relying on JSON text matching for lifecycle safety.
- Keep camera/API credentials, report access tokens, provider secrets and private contact details out of generic records and logs.

### P1 — Scientific data integrity

- Establish one canonical observation contract as documented in the feature map.
- Add stable source/provenance and timestamps without overwriting legacy values.
- Keep observation, model prediction, and human review as linked but separate records.
- Ensure species/taxon IDs are versioned against a governed taxonomy source; preserve the original user-entered label where relevant.
- Restrict exact sensitive-species coordinates by role; public maps must use approved generalized locations.

### P2 — Storage and media efficiency

- Introduce a provider-neutral object-storage interface. Keep the current local adapter for tests/development and compatibility.
- Store media bytes outside the API container in a future provider adapter; PostgreSQL keeps metadata and object key only.
- Add independent permissions for public gallery display, protected evidence access, and AI training.
- Keep derived thumbnails/previews/embeddings rebuildable and short-lived.
- Use SHA-256 for exact duplicate blob detection. Similarity hashes are human-review hints only.
- Avoid a new storage vendor or account dependency until a small end-to-end pilot passes access-control, checksum, egress, restore and portability tests.

### P3 — High-volume data

- Device telemetry: identify frequency and consumer queries first; then choose bounded raw retention plus hourly/daily aggregates where justified.
- AI jobs: keep bounded retry history and compact error codes; do not store large model payloads in queue rows.
- Notifications: cap retry attempts and payload size; retain delivery outcomes needed for audit and operations.
- Audit: retain security-relevant event metadata, redact secrets/PII and avoid storing entire request bodies.
- Analytics: derive from source-of-truth records; use expiring cache/materialized summaries only for measured expensive queries.

## 3. Data placement decision

| Information | Authoritative location |
|---|---|
| User identity, role, session, access grants | Dedicated relational/auth tables |
| Observation, incident, patrol and flexible domain records | Existing `app_records` initially; promote high-value queried fields after API compatibility analysis |
| Species taxonomy/master reference | Governed master reference tables or versioned import, with provenance |
| Media bytes | External object storage when adapter/pilot is approved |
| Media identity, hash, access class, consent, retention and object location | PostgreSQL metadata |
| AI job/lease/retry state | Dedicated `wildlife_ai_jobs` table |
| AI model prediction | Prediction/job result with immutable model/version provenance |
| Expert review | Dedicated review record with reviewer and timestamp |
| Device high-frequency telemetry | Separate time-series-friendly table/partition only after volume/query evidence; not arbitrary JSONB growth |
| Temporary browser capture | IndexedDB until acknowledged sync; minimal server receipt after successful sync |
| Rebuildable analytics | Query/expiring cache; not duplicate authoritative records |

## 4. Migration strategy (not yet executed)

Do not add a large normalized schema in one migration. Use small expand-and-contract changes:

1. Add nullable fields or new relation tables while keeping current API payloads valid.
2. Dual-read or backfill only after a deterministic mapping is proven; do not dual-write indefinitely.
3. Validate counts, nulls, duplicates, referential integrity and sample records in disposable PostgreSQL staging.
4. Switch one API workflow at a time with compatibility tests.
5. Remove old JSON keys/columns only in a later reviewed migration after all readers/writers are gone and rollback is no longer needed.
6. Every migration must be idempotent, bounded for large tables, observable, and have a tested recovery/rollback plan.

## 5. Performance rules

- Do not add an index just because a column exists. Capture representative SQL and `EXPLAIN (ANALYZE, BUFFERS)` in staging.
- Prefer indexes aligned with filters and sort order, and partial indexes for active queues where appropriate.
- Keep JSONB GIN only if actual containment/path queries use it; it adds write and storage cost.
- Use cursor/keyset pagination for growing observation, event, task and audit lists; avoid unbounded `SELECT *` and large offsets.
- Select only needed columns; cap page sizes and upload size.
- Use connection pooling and bounded worker concurrency. Keep inference out of API request processes.
- Cache public immutable thumbnails at the edge; never publicly cache private evidence or signed URLs beyond their expiry.
- Measure database size, table/index bloat, slow queries, queue depth, object storage bytes/requests and egress. Alert on growth rather than collecting verbose telemetry indefinitely.

## 6. Free-tier and low-cost policy

Provider selection is an explicit decision gate, not a hardcoded dependency. Compare current provider terms at implementation time. A provider must support:
- private object access and short-lived signed URLs;
- predictable request/storage/egress costs and usage visibility;
- checksum and lifecycle support;
- bulk export and account-independent portability;
- an acceptable region, security and service continuity model.

The public gallery may use a free/low-cost CDN tier for public derivatives. Protected evidence needs private access and an independent recovery copy; do not treat a free tier as durable backup. Keep a local development adapter and provider-independent object key format to avoid lock-in.

## 7. Work packages and release gates

| Work package | Output | Gate |
|---|---|---|
| WP0 Frontend/data trace | Page/API/entity/permission map, UI-only and incomplete workflow list | All navigation pages reviewed |
| WP1 Schema/API audit | Entity payload catalog, field usage, query patterns, indexes and retention inventory | No speculative schema change |
| WP2 Media adapter | Interface + local test adapter + tests | Upload/read/private signed access/checksum/retry/restore tests |
| WP3 Media metadata & references | Backward-compatible migration proposal | Existing `media://` and local asset references still resolve |
| WP4 Gallery and consent | Contributor, license, visibility, public-display and AI-training permission workflow | No public exposure without explicit approval |
| WP5 Observation/review integrity | Canonical observation contract and review provenance | Model cannot overwrite expert result |
| WP6 Telemetry and retention | Bounded telemetry/job/notification policies | Load tests and restore drill pass |
| WP7 Production rollout | Reviewed migration, release notes and rollback plan | Explicit owner approval required |

## 8. Immediate next engineering tasks

1. Trace the remaining frontend pages and all backend handlers, not only the sidebar.
2. Build an entity payload catalog from the actual API write/read code and schema validators.
3. Identify all high-volume writes (camera events, sensor/device logs, AI jobs, notifications, agent events).
4. Identify media URI formats and every consumer before changing `media_assets`.
5. Add tests for the data contracts before adding migrations.
6. Keep PR #33's media cleanup safety work separate for review; do not merge or run cleanup as part of this design step.

## 9. Explicit safeguards

- No production SQL writes, migrations, object migration, deletion, retention scheduler, camera recording enablement, credentials or paid services.
- No bulk duplicate scan on the new Azure server; the owner reports only one or two evaluation samples are present.
- No merge/deploy until CI and staging acceptance are reviewed and the owner approves release.

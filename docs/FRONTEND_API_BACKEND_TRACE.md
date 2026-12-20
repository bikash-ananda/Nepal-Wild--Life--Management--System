# WLMS Frontend → API → Backend Trace (baseline main)

**Baseline:** `main` at `a9be3216bb70bcfd4c0a1e76ac9c4e02eee006ae`.
**Scope:** source-code trace, not a live production authorization penetration test.

## Route inventory

The route list below is taken from `src/App.jsx` and `src/lib/navigation.js`. Authenticated routes are grouped by their data/API domains. Shared page components and detail routes are called out separately.

| Frontend route family | Pages | API client / endpoint family | Backend handler | Primary persistence |
|---|---|---|---|---|
| Overview | `/`, `/map`, `/analytics`, `/detection-trends`, `/site-comparison`, `/leaderboard` | `api.entities.*`, report/analytics functions | `/api/entities/:entity`, function routes | `app_records` domain entities |
| Wildlife | `/detections`, `/incidents`, `/hwc`, `/field-capture`, `/sightings`, `/individuals`, `/sighting-history`, `/movement-map`, `/national-wildlife`, `/patrols` and detail routes | Entity CRUD; `/api/functions/:name`; `/api/public/reports`; `/api/public/uploads`; capture queue sync | `records.js`, `functions.js`, `public.js`, `media.js` | `app_records`, `wildlife_ai_jobs`, `wildlife_ai_reviews`, `media_assets` |
| Alerts / response | `/notifications`, `/predictions`, `/decision-engine`, `/ai-response`, `/deterrents`, `/automation` | Entity CRUD; notification/push API; alert subscription API | `records.js`, `notifications.js`, `alert-subscriptions.js`, `functions.js` | `app_records`, `push_subscriptions`, `notification_deliveries`, `automation_runs`, alert subscription tables |
| AI & learning | `/ai-verification`, `/verification-game`, `/expert-review`, `/ai-self-learning`, `/ai-models`, `/dataset-builder`, `/species-learning`, `/knowledge-base` | Entity CRUD; `/api/ai/*`; function routes | `records.js`, `ai.js`, `functions.js` | `app_records`, `wildlife_ai_jobs`, `wildlife_ai_reviews` |
| Farms / devices | `/sites`, `/cameras`, `/cameras/:id`, `/cameras/:id/live`, `/sensors`, `/devices`, `/devices/:id`, `/device-dashboard`, `/edge-devices`, `/device-admin`, `/device-setup` | Entity CRUD; `/api/cameras/*`; device functions | `records.js`, `cameras.js`, `functions.js` | `app_records`, camera connection/credential tables, device logs |
| Team / administration | `/team*`, `/accounts`, `/alert-subscribers`, `/whatsapp-agent`, `/software-engineering`, `/agent-operations`, `/research-manager`, `/api-integrations`, `/reports`, `/detection-reports`, `/voice-bot` | Admin users, agent tasks, engineering, WhatsApp, alert subscriptions, research and entity APIs | `auth.js`, `server.js`, `agents.js`, `research.js`, `alert-subscriptions.js`, dedicated handlers | `app_users`, `app_records`, audit, agent, research, call-log tables |
| Public | `/public-capture`, `/welcome`, `/public`, `/research`, `/species-library`, auth routes | `/api/public/*`, `/api/public/research`, `/api/auth/*` | `public.js`, `research.js`, `auth.js`, `media.js` | reports/observations, research records, auth tables |

## Shared API contract

- `src/api/apiClient.js` uses cookie-authenticated `fetch` with `credentials: include`.
- Generic CRUD maps to `GET/POST /api/entities/:entity`, `GET/PATCH/DELETE /api/entities/:entity/:id`.
- `User` CRUD is deliberately redirected to `/api/admin/users`; deletion is a disable operation.
- Uploads map to `/api/uploads` and `/api/public/uploads`; media reads resolve through `/api/media/:id`.
- AI live viewfinder frames use `/api/ai/live-detect` and are documented in the client as transient, not persisted as observations.
- Public capture queues photo/audio blobs in browser IndexedDB until acknowledged sync; the browser queue is transport staging, not the source of truth.

## Confirmed entity registry

The registry contains **37** entity names (not 38). The evidence-based field, relationship, validation and role-scope inventory is maintained in [ENTITY_DATA_DICTIONARY.md](./ENTITY_DATA_DICTIONARY.md). That document separates frontend payload fields from server-enforced rules and explicitly marks unresolved contracts.

The backend registry contains: `AIModel`, `Alert`, `AnimalIndividual`, `AuditLog`, `AutomationRule`, `Camera`, `CameraEvent`, `CameraPreset`, `ClassificationVote`, `DatasetRecord`, `DetectionEvent`, `DeterrentDevice`, `DeterrentRule`, `Device`, `DeviceLog`, `DeviceTemplate`, `EdgeDevice`, `HwcCase`, `Incident`, `KnowledgeBase`, `NotificationContact`, `NotificationRule`, `Patrol`, `Prediction`, `ResearchStudy`, `ResponseAction`, `ResponseProtocol`, `Sensor`, `Site`, `Species`, `StreamSession`, `TeamMember`, `TrainingJob`, `User`, `VerificationSample`, `VoiceCallLog`, `WildlifeObservation`.

Most domain entities are stored as `app_records(entity,id,data jsonb)`; this registry does not imply each has a database-enforced field schema. The implementation currently applies common coordinate validation, generic filter validation, pilot-action restrictions and entity/role/site checks. Per-entity strict field schemas and complete relationship validation are not yet implemented.

## Access-control findings requiring remediation/tests

1. Navigation filtering is UI-only. Backend enforcement is in `requireAuth`, `canReadRecord`, `canWrite`, `canChangeRecordSite`, and dedicated route guards.
2. `requireAuth` reloads active user role/site grants from PostgreSQL on each request and validates session version.
3. Generic record reads are site/owner/recipient/reviewer visibility scoped; writes are role-scoped. Admin/researcher have broad generic access. User management is admin-only.
4. Some dedicated endpoints use literal `role === 'admin'`; others use their own policy. They need endpoint-specific tests; the nav role list is not authoritative.
5. Generic JSONB records do not have foreign keys for most cross-entity IDs. `camera_connections` and camera credentials have explicit camera foreign keys; `media_assets` are referenced by AI jobs with RESTRICT.
6. Field validation confirmed in code: latitude/longitude paired and range checked; accuracy 0–100000m; filter depth/size/operators constrained; inventory fields allowlisted; automation/deterrent actions pilot-restricted; user email/password/role/site IDs validated. Required field rules vary by dedicated workflow and need explicit schemas.

## Known correctness risks

- Generic PATCH still has no per-entity field allowlist. Client-supplied ownership/audit timestamps (`created_by`, `updated_by`, `created_at`, `updated_at`, `created_date`, `updated_date`, `__created_by`) are now stripped; full entity-specific validation remains outstanding.
- Generic delete remains available to roles that pass `canWrite` for non-protected entities. Scientific, review, taxonomy and evidence entities are blocked from generic deletion; remaining entities need explicit archive/retention policy.
- Generic read authorization and database-side pagination predicates must remain equivalent; add regression tests for role/site/owner combinations.
- `canReadMedia` currently infers access by scanning JSON references and ownership, now including camera snapshot IDs and URL aliases. This remains a compatibility scan, not an explicit reference registry; any future media reclamation must fail closed when references are unknown.
- Current media response is private and no-store. Public gallery publishing is not equivalent to setting a generic visibility flag; requires explicit approval and separate public-display consent.
- The current `/api/media/signed-url` handler returns an application-relative `/api/media/:id` URL after authorization; it is not a provider-generated time-limited signed URL. Remote object storage must remain disabled until a real private signed-read implementation exists.
- Camera-event bulk pruning removes aged event records but deliberately does not delete media bytes or metadata. Snapshot cleanup invoked after a failed event creation checks known record and AI-job references before marking an asset delete-pending; a full explicit reference registry and orphan reconciliation are still required before automated bulk media reclamation.

## Data placement decision

| Class | Authoritative location | Rule |
|---|---|---|
| Users, roles, site grants, sessions, audit, approvals | PostgreSQL relational tables | Strong constraints and least privilege |
| Observation, incident, HWC, patrol, species/individual, prediction/review | PostgreSQL (initially existing `app_records` plus dedicated AI tables) | Preserve IDs, provenance, event time/timezone, source, exact protected GPS and review state; add typed columns only for demonstrated query needs |
| Device identity/configuration and secrets | PostgreSQL relational tables / secret manager | Camera credentials stay in dedicated encrypted credential tables; never generic JSON |
| High-rate telemetry | PostgreSQL only for bounded operational window; aggregate for long-term analysis | Separate time-series/partition only after measured volume justifies it |
| Media bytes (photos/audio/video/documents) | External object storage once a remote driver is configured | Do not store binary in PostgreSQL; local filesystem remains dev/compatibility adapter |
| Media metadata, object identity, checksum, permissions, provenance, lifecycle | PostgreSQL | Object key + provider; distinct protected/public/training permissions |
| Derived thumbnails/crops/embeddings/transcodes | External object storage or cache | Rebuildable and shorter retention |
| Temporary uploads, incomplete multipart, inference intermediates | Bounded local temp / worker scratch | TTL after checking active jobs and references |
| Browser offline capture | IndexedDB until acknowledged server sync | Delete local binary only after server receipt; minimal bounded receipt remains |
| Aggregates and cache | Expiring cache/materialized view | Rebuild from authoritative records |

## Small migration and adapter policy

- Migration is expand-only and additive: keep `storage_key` unchanged; add nullable `storage_bucket` and `object_key`, plus defaulted `storage_provider='local'`, `storage_state='ready'`, and independent false-by-default `public_display_allowed` / `ai_training_allowed`.
- Existing rows remain valid and resolve via legacy `storage_key`; no bulk rewrite, data copy, deletion or production migration.
- Adapter includes local filesystem implementation and an injected S3-compatible driver contract. No cloud vendor, SDK, bucket, credentials or account is selected/configured in this change.
- Remote activation is blocked until a provider driver, private access policy, real signed-read implementation, checksum/restore tests, per-asset provider routing (the current runtime selects one global adapter while rows carry `storage_provider`), and explicit deployment approval exist.
- `server/src/db.js:migrate()` currently executes `server/schema.sql`; the similarly named `server/migrations/001_media_storage_adapter.sql` is a standalone idempotent migration artifact and is not independently invoked by the startup runner. The same additive DDL is present in `schema.sql`, which is what CI/staging exercises.

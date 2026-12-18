# WLMS Entity Data Dictionary — evidence-based contract inventory

**Audited ref:** `work/data-contract-storage-adapter-v1` (PR #35).  
**Purpose:** establish what the current code demonstrably stores and validates before introducing strict schemas or destructive migrations.

> Important: the backend registry contains **37 entities**. The generic `app_records.data` JSONB model does not define a strict per-entity schema. This document distinguishes observed frontend payload fields from server-enforced rules; it does not promote UI-only checks into database guarantees. “Not established” means the repository evidence inspected so far does not prove a contract.

## 1. Persistence and common record envelope

| Entity family | Current authoritative storage | Notes |
|---|---|---|
| Generic domain records | `app_records(entity, id, data jsonb, created_at, updated_at, created_by)` | All registry entries except the special `User` read/write path use this generic envelope. Most domain attributes remain JSONB. |
| User accounts | `app_users` | Dedicated account fields, role, status, site grants and timestamps; returned through `publicUser()`. |
| AI jobs/reviews | `wildlife_ai_jobs`, `wildlife_ai_reviews` | Dedicated AI workflow tables; do not treat model output as expert confirmation. |
| Media metadata | `media_assets` | Metadata/checksum/provider/key in PostgreSQL; bytes in configured object storage adapter. |
| Camera connectivity/secrets | Dedicated camera connection and credential tables | Do not move credentials into generic JSONB. |
| Audit | Dedicated append-only audit service/table | Generic `AuditLog` writes are denied. |

Common returned envelope: `id`, `created_date`, `created_at`, `updated_date`, `updated_at`. The server synthesizes date aliases from relational timestamps when absent. `__created_by` is a non-enumerable server-side ownership aid.

## 2. Entity registry and contract maturity

The names below are copied from `server/src/entities.js`. “Generic JSONB” is a persistence fact, not proof of a stable schema.

| # | Entity | Domain grouping | Current contract status |
|---:|---|---|---|
| 1 | AIModel | AI/model catalogue | Generic JSONB; privileged configuration/read policy; exact field schema not enforced |
| 2 | Alert | Alerts | Generic JSONB; exact field schema/relationships not enforced |
| 3 | AnimalIndividual | Wildlife identity | Generic JSONB; protected from generic deletion |
| 4 | AuditLog | Governance/audit | Generic registry name; writes only through append-only audit service |
| 5 | AutomationRule | Automation | Generic JSONB; action list restricted to pilot-safe actions |
| 6 | Camera | Camera inventory | Technician inventory allowlist; forced safe/not-connected defaults |
| 7 | CameraEvent | Camera evidence | Generic JSONB; sensitive-location visibility policy; protected delete |
| 8 | CameraPreset | Camera configuration | Generic JSONB; privileged access policy |
| 9 | ClassificationVote | Human/AI classification | Generic JSONB; protected from generic deletion |
| 10 | DatasetRecord | Curated dataset | Generic JSONB; write restricted to admin/researcher; protected delete |
| 11 | DetectionEvent | Detection evidence | Generic JSONB; sensitive-location visibility policy; protected delete |
| 12 | DeterrentDevice | Deterrent inventory | Generic JSONB; no complete typed schema established |
| 13 | DeterrentRule | Deterrent rules | Generic JSONB; active rule types restricted to pilot-safe values |
| 14 | Device | Device inventory | Technician inventory allowlist; forced inventory-only/disabled defaults |
| 15 | DeviceLog | Device telemetry/log | Generic JSONB; no retention/partition contract established |
| 16 | DeviceTemplate | Device templates | Generic JSONB; privileged read policy |
| 17 | EdgeDevice | Edge hardware inventory | Generic JSONB; technician inventory write policy; no operational gateway service implied |
| 18 | HwcCase | Human-wildlife conflict | Generic JSONB; field/reviewer write policy; sensitive-location visibility; protected delete |
| 19 | Incident | Incident reporting | Generic JSONB; field/reviewer write policy; sensitive-location visibility; protected delete |
| 20 | KnowledgeBase | Research/knowledge | Generic JSONB; no strict schema established |
| 21 | NotificationContact | Notification recipients | Generic JSONB; privileged entity policy |
| 22 | NotificationRule | Notification rules | Generic JSONB; privileged entity policy |
| 23 | Patrol | Field patrol | Generic JSONB; field/reviewer write policy; sensitive-location visibility; protected delete |
| 24 | Prediction | Model predictions | Generic JSONB; protected delete; keep separate from verified observation |
| 25 | ResearchStudy | Research projects | Generic JSONB; privileged entity policy |
| 26 | ResponseAction | Response workflow | Generic JSONB; field/reviewer write policy; protected delete |
| 27 | ResponseProtocol | Response protocols | Generic JSONB; actions restricted to pilot-safe actions |
| 28 | Sensor | Sensor inventory | Generic JSONB; technician inventory write policy |
| 29 | Site | Geographic/site scope | Generic JSONB; non-admin reads restricted to assigned site IDs |
| 30 | Species | Taxonomy reference | Generic JSONB; reference entity; protected delete |
| 31 | StreamSession | Streaming session | Generic JSONB; privileged entity policy |
| 32 | TeamMember | Team directory | Generic JSONB; privileged entity policy |
| 33 | TrainingJob | Model training workflow | Generic JSONB; privileged entity policy |
| 34 | User | Account identity | Dedicated `app_users`; admin-only generic user listing; public-safe projection |
| 35 | VerificationSample | Human verification sample | Generic JSONB; reviewer/admin/researcher policy; protected delete |
| 36 | VoiceCallLog | Call workflow evidence | Generic JSONB; no strict schema established |
| 37 | WildlifeObservation | Wildlife observation | Generic JSONB; field/reviewer write policy; sensitive-location visibility; protected delete |

## 3. Fields directly observed in frontend payloads

These are fields sent or consumed by the inspected page components. They are not all server-required and are not all database-constrained.

### WildlifeObservation — `src/pages/Sightings.jsx`

Observed create payload:
- `observation_id`, `species`, `species_name`, `count`, `observation_type`
- `behavior`, `latitude`, `longitude`, `location_name`, `photos`, `notes`
- `observed_by`, `observer_name`, `verified`, `observed_at`, `is_demo`

UI check: species is required; count defaults to 1; observation type options include individual/group/tracks/footprints/droppings/nest/feeding_sign/other. The page sets `verified:false` for newly created sightings. Do not interpret that boolean as expert review; a typed review state and reviewer provenance are needed for authoritative analysis.

### Incident — `src/pages/Incidents.jsx`

Observed form fields:
- `type`, `severity`, `species`, `description`
- `latitude`, `longitude`, `location_name`, `occurred_at`, `site_id`
- Media/audio fields are maintained by the page; exact payload assembly must be rechecked in the remainder of the handler before a strict contract is written.

UI type choices include wildlife harm/rescue, poaching/illegal activity, habitat/fire/encroachment, conflict and other. These choices are UI options, not a server enum guarantee.

### CameraEvent — `server/src/cameras.js`

Observed snapshot references written on camera-triggered events include `photo_uri`, `image_uri`, `photo_url` and `snapshot_asset_id`. The media read authorization predicate now recognizes both URI and URL forms, `snapshot_asset_id`, and `photos[]` URL entries. Camera snapshot cleanup now checks these known references plus `wildlife_ai_jobs.media_asset_id` before deleting object bytes; this is a defensive scan, not a complete explicit media-reference registry.

### Offline FieldCapture — `src/pages/FieldCapture.jsx`

Observed queued capture fields:
- `photoDataUrl`, optional `audioBlob`
- `latitude`, `longitude`, `accuracy`
- `site_id`, `location_name`, `notes`, `captured_at`

The browser capture queue stages binary and metadata offline. It must retain the local item until the server acknowledges durable media + record creation. A live viewfinder frame sent to `/api/ai/live-detect` is documented as transient and must not silently become a persisted observation.

## 4. Relationships: proven vs unresolved

| From | To | Evidence / current mechanism | Integrity status |
|---|---|---|---|
| FieldCapture | Site | `site_id` selected from `api.entities.Site.list()` | JSON reference; must validate assignment server-side |
| Incident | Site | Incident form includes `site_id` and filters visible sites by assigned grants | JSON reference; no general FK proven |
| WildlifeObservation | Species | UI currently submits species text in `species` and `species_name` | Text association; no canonical Species FK proven |
| CameraEvent / AI job | MediaAsset | Media references and dedicated AI/media paths | Dedicated references exist in parts of schema; all event-to-media paths need registry |
| Camera credentials/connections | Camera | Dedicated camera tables | Explicit relational FK in schema |
| Audit events | Actor/User and target entity/id | Dedicated audit service payload | Polymorphic target; not a normal FK to every entity |
| Agent task | Input refs (observation/verification sample) | Task orchestration input references | Typed references in payload; validate existence/authorization at execution |

No general foreign-key integrity is established for arbitrary IDs embedded in `app_records.data`. Before adding FKs, inventory real-world IDs, legacy orphan rates and write paths; do not assume every string called `site_id`, `species` or `camera_id` is canonical.

## 5. Server-enforced validation currently confirmed in `records.js`

- Latitude and longitude must be supplied together; latitude range -90..90; longitude -180..180.
- `location_accuracy_m` requires coordinates and is bounded 0..100000 metres.
- Generic filter validation limits depth, node count, field count, field-name length, list length and supported operators.
- Camera and Device inventory writes are field-allowlisted. Camera and Device statuses are forced to safe inventory defaults.
- `AutomationRule` and `ResponseProtocol` actions are restricted to an explicit pilot-safe action set.
- Active `DeterrentRule` types are restricted to human-review/notification/draft/escalation types.
- Generic `AuditLog` writes are blocked; `DatasetRecord` writes are admin/researcher only; `User` writes admin-only; `VerificationSample` writes admin/researcher/reviewer.
- Field/reviewer write roles for `HwcCase`, `Incident`, `Patrol`, `ResponseAction`, `WildlifeObservation` are explicit.
- Sensitive report reads use owner/site checks; when relational `app_records.created_by` exists it is authoritative over client-supplied legacy aliases such as `reported_by`/`user_id`. Legacy aliases are fallback-only for rows without a relational owner. Privileged entity reads are restricted to approved roles and/or site scope.

## 6. Access-control matrix (generic entity API)

| Role | Generic read scope | Generic write scope |
|---|---|---|
| admin | Broad; user listing admin-only | Broad except append-only AuditLog; protected-delete rules still apply |
| researcher | Broad research access | Broad except AuditLog; DatasetRecord allowed |
| reviewer | Site-scoped; may read selected unscoped reference entities and reviewer-only records | VerificationSample and field workflow entities |
| field_officer | Assigned-site and owned sensitive reports | HwcCase, Incident, Patrol, ResponseAction, WildlifeObservation |
| field_worker | Assigned-site and owned sensitive reports | Same field workflow allowlist |
| community_reporter | Assigned-site and owned sensitive reports | Same field workflow allowlist |
| technician | Assigned-site; selected unscoped AI/device reference reads | Camera, Device, EdgeDevice, Sensor inventory |
| technical_operator | Selected unscoped AIModel/CameraPreset/DeviceTemplate reads | No generic write grant established by `canWrite` |
| other/legacy roles | No generic write unless explicitly matched | No generic write grant established |

The UI navigation role arrays are not authorization. `server/src/auth.js:allowedRoles` accepts only `admin`, `researcher`, `reviewer`, `field_officer`, `field_worker`, `community_reporter`, and `technician`. UI navigation additionally lists `super_admin`, `wildlife_admin`, `government_officer`, `farm_owner`, `farm_worker`, `technical_operator`, and `user`; these are not assignable through the current account-role allowlist. Some dedicated handlers also use their own exact role checks. Keep the UI aliases out of backend authorization until a deliberate, tested role migration maps them to canonical roles.

## 7. Required contract gaps before a schema migration

1. Define per-entity JSON Schema/Zod validators from observed write paths, including old-client compatibility.
2. Server-own immutable fields (`id`, `created_by`, timestamps, review decision provenance); reject or ignore client attempts to spoof them. Relational `created_by` is the authoritative owner when available.
3. Add typed review state and provenance fields; never rely on a single client-controlled `verified` boolean.
4. Establish canonical `species_id` while preserving existing species labels for old clients and unresolved taxonomy.
5. Validate `site_id` against the authenticated user's grants on create and update; preserve owner-scoped unassigned public reports.
6. Add an explicit media-reference registry/relationship table. Unknown or unindexed references must block deletion.
7. Audit every dedicated endpoint and all 37 entity writers before enabling strict allowlists or required fields.
8. Keep migrations additive and reversible; do not backfill/rename/drop columns until legacy rows and running versions have been measured.

## 8. Source files inspected

- `server/src/entities.js` — canonical registry
- `server/src/records.js` — generic CRUD, validation and authorization
- `server/src/server.js` — route registration and dedicated route groups
- `server/src/media.js` — upload/read/delete and camera snapshot lifecycle
- `server/src/object-storage.js` — local and injected remote adapter
- `src/pages/Sightings.jsx`, `src/pages/Incidents.jsx`, `src/pages/FieldCapture.jsx`
- `src/api/apiClient.js`, `src/App.jsx`, `src/lib/navigation.js`

This is a first evidence-based inventory, not a claim that all pages, dedicated routes, entity payloads or production rows have been exhaustively validated.

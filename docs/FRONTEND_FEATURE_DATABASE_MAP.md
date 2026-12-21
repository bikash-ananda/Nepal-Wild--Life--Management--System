# WLMS Frontend Feature-to-Database Map

**Baseline:** `main` at `a9be3216bb70bcfd4c0a1e76ac9c4e02eee006ae`  
**Purpose:** Map the existing frontend surface to current API/entity/storage responsibilities before changing the production schema.  
**Status:** Repository-code audit; no production database inspection or mutation is performed by this document.

## 1. Design rules

1. A visible frontend page is not proof that its workflow is complete. Mark each feature as implemented, partial, or UI-only only after tracing its page, API route, backend handler, and schema.
2. Keep one authoritative copy of each fact. Store relationships as IDs, not repeated display objects or duplicated image bytes.
3. Preserve scientific provenance: original observation, model prediction, and expert-confirmed determination are separate records/states with actor, timestamp, model/version, and evidence references.
4. Keep high-volume binary media out of PostgreSQL and the application container. PostgreSQL stores metadata, authorization, relationships, processing state, and object references.
5. Avoid speculative tables and indexes. Add them only when a real workflow and measured query pattern require them.
6. No destructive cleanup, production migration, storage provider activation, or deployment is authorized by this audit.

## 2. Frontend feature map

The navigation is grouped by user workflow. The listed entity names are confirmed from the current backend entity registry and frontend references where noted. Some pages call dedicated APIs or aggregate data rather than directly using an entity SDK.

| Frontend group / routes | Main user data | Current backend/entity evidence | Data management requirement |
|---|---|---|---|
| Overview: Dashboard, Live Map, Analytics, Detection Trends, Site Comparison, Leaderboard | Counts, time series, map points, site summaries | Reads from observation/detection/site domains; exact query paths must be traced per page | Compute summaries from source records; cache only expensive, rebuildable aggregates with expiry |
| Wildlife: Detections, Incidents, HWC Cases, Field Capture, Sightings, Individuals, Sighting History, Movement Map, National Wildlife, Patrols | Observations, species, individuals, incidents, conflict cases, patrol activity | `DetectionEvent`, `Incident`, `HwcCase`, `WildlifeObservation`, `AnimalIndividual`, `Species`, `Patrol`, `Site`; public capture uses dedicated function routes | Preserve observed time/timezone, location and accuracy, source, species/count, media references, confidence, review state and links to related cases |
| Alerts and response: Notifications, Predictions, Decision Engine, AI Response, Deterrents, Automation | Predictions, alert subscriptions, notification delivery, response actions and rules | `Prediction`, `Alert`, `NotificationContact`, `NotificationRule`, `ResponseAction`, `ResponseProtocol`, `DeterrentRule`, `DeterrentDevice`, `AutomationRule`; notification delivery/outbox tables | Keep prediction separate from verified event; deduplicate alerts by stable event/rule/recipient key; retain delivery state only as long as operational/audit needs require |
| AI & Learning: AI Verify, Verification Game, Expert Review, Self-Learning, AI Models, Dataset Builder, Species Learning, Knowledge Base | Model registry, jobs, predictions, reviews, votes, dataset membership, knowledge records | `AIModel`, `TrainingJob`, `Prediction`, `ClassificationVote`, `DatasetRecord`, `VerificationSample`, `KnowledgeBase`; dedicated `wildlife_ai_jobs` and `wildlife_ai_reviews` | Store model version, input asset reference, output/confidence, annotation provenance, reviewer decision and dataset permission/version separately |
| Farms & Devices: Farms, Cameras, Sensors, Devices, Device Dashboard, Edge Devices, Device Admin, Device Setup | Sites, device identity/configuration, sensor readings, camera events and control logs | `Site`, `Camera`, `CameraEvent`, `Sensor`, `Device`, `DeviceLog`, `DeviceTemplate`, `EdgeDevice`, `StreamSession`, `CameraPreset`; dedicated camera connection/credential tables | Keep secrets outside generic JSON records; high-frequency telemetry needs bounded retention/aggregation; camera media remains object-backed |
| Team & Administration: Accounts & Site Access, Farmer Alert Registrations, WhatsApp AI Agent, Software Engineering Agent, Agent Operations, Research Manager, Team, API & Integrations, Reports, Detection Reports, Voice Bot | Users, roles, site access, contacts/consent, agent tasks, research studies, integration settings, reports and call logs | `User`, `TeamMember`, `ResearchStudy`, `VoiceCallLog`; dedicated `alert_subscriptions`, `whatsapp_agent_settings`, `engineering_tasks`, `agent_tasks`, `agent_task_events`, `audit_events`, notification delivery tables | Separate identity/authorization, contact preferences/consent, secrets, task state, audit and research metadata; never persist duplicate report exports as source data |

### Key public/offline capture path

The browser stores unsent capture/damage reports in IndexedDB, including photo/audio blobs while offline. On successful capture sync, the client minimizes the local capture record and removes the local blobs; synced receipts are retained for a bounded period. Server upload endpoints are `/api/public/uploads`, `/api/functions/publicCapture`, and `/api/public/reports`.

Implications:
- The browser queue is a transport buffer, not the authoritative archive.
- Server responses should return stable report/asset IDs and minimal receipts.
- Uploaded originals must be retained only according to consent, evidence purpose, legal hold, and review policy; do not infer permission for public gallery or model training from report submission alone.
- Audio consent and photo consent remain distinct.

## 3. Current backend storage shape

The current schema uses a hybrid model:

- `app_records(entity, id, data jsonb, created_at, updated_at)` is the generic record store for many domain entities.
- `media_assets` stores media metadata and a local storage key.
- `wildlife_ai_jobs` and `wildlife_ai_reviews` provide dedicated durable AI queue/review state.
- Dedicated relational tables exist for camera credentials/connections, notification delivery, push subscriptions, alert subscriptions, agent task orchestration, audit events, DBA approvals/findings/runs, and other operational workflows.
- Indexes include entity/time, entity/site, selected JSONB fields, and a JSONB GIN index. Their value must be checked against actual query plans and write volume before adding more.

### Important implications

- Do not replace the hybrid model wholesale. It is already the contract for many frontend features.
- Do not keep adding arbitrary JSON keys for fields that are frequently filtered, joined, permission-checked, or used for scientific analytics. Promote those fields to typed columns/relational tables only after tracing current API consumers and defining a backward-compatible migration.
- Generic `app_records` remains suitable for low-volume flexible configuration and less frequently queried records when schema validation is enforced.
- High-volume observations, telemetry, notification deliveries, AI jobs, and media lifecycle state need explicit query/retention/index policies based on actual volume and access patterns.
- JSONB text-search reference checks are conservative safeguards, not a substitute for explicit foreign-key/reference records.

## 4. Canonical wildlife observation contract

Any observation workflow must preserve, either directly or through normalized related records:

- stable observation ID and source type (citizen, field officer, camera trap, CCTV, sensor-assisted, research import);
- observed timestamp with timezone/offset and separately recorded server received timestamp;
- taxon/species identifier, count, identification status, and the original observer wording when supplied;
- latitude, longitude, coordinate reference/precision and GPS accuracy; site/ward/district/province linkage when known;
- observer/device/camera/site references with privacy controls;
- media asset references (not embedded file bytes);
- behavior, habitat/context and human-wildlife-conflict linkage where relevant;
- AI model name/version, prediction, confidence and processing status in separate prediction/job records;
- expert decision, reviewer identity, reviewed timestamp, rationale and evidence references in separate review records.

Never overwrite an original field observation with a model prediction or an expert's later determination. Corrections should be traceable.

## 5. Media data contract

Use one immutable asset ID and keep file bytes in external object storage when provider integration is approved. Metadata should be limited to fields needed for authorization, lifecycle, integrity and research provenance:

- asset ID, content SHA-256, MIME type, byte size, width/height/duration where relevant;
- provider, bucket/container, opaque object key and storage class;
- media class: public gallery, protected evidence, AI dataset, derived, temporary;
- visibility/access policy, uploader/contributor, source observation/report/camera;
- capture/observed time and optional restricted GPS metadata;
- license/attribution and independent permissions for public display and AI training;
- processing/replica/checksum state, retention class, legal/evidence hold.

Exact byte-identical objects may share one stored blob, but every report/observation/contribution keeps its own relationship and attribution. Perceptual similarity only groups candidates for human review; it must never trigger automatic deletion. Thumbnails, embeddings and transcodes are derived/rebuildable assets and should have shorter retention than original evidence.

## 6. Retention and resource policy

| Data | Proposed default policy (subject to legal/operational approval) |
|---|---|
| Public gallery originals | Retain while publication/license remains valid; keep attribution and takedown history |
| Protected evidence originals | Retain by evidence/research policy and legal hold; private access only |
| AI training membership/annotations | Keep compact metadata and provenance; do not duplicate original bytes |
| Derived thumbnails/previews | Rebuildable; cache/expire by policy |
| Temporary uploads/intermediates | Short TTL after confirming no active upload, job, or reference |
| Offline browser queue | Delete local binary blobs after confirmed sync; keep only minimal receipt for bounded period |
| Device telemetry | Prefer aggregation/downsampling and bounded raw retention; preserve incident-linked evidence |
| Notification delivery attempts | Bounded retry window and audit summary; avoid storing redundant full payloads indefinitely |
| Agent execution events | Keep actionable audit trail; cap verbose transient payloads and redact secrets/PII |

Retention values must be configured per data class and documented; a single global 30-day rule is not suitable for all scientific records.

## 7. Free/low-cost service selection gates

Evaluate providers against current published terms before choosing:
- free allowance and whether it is recurring, promotional, or capped;
- storage, operation, retrieval, egress and CDN pricing;
- private bucket support, signed URL expiry, IAM/access control and auditability;
- region/data residency, service availability, account suspension and export/portability;
- lifecycle rules, versioning, checksum verification and restore procedure;
- public media delivery versus protected evidence access.

Use a provider-neutral adapter in the application. Keep credentials in deployment secrets, never in source control or frontend bundles. A free tier is not the sole backup for irreplaceable protected evidence. No provider is selected or configured by this document.

## 8. Implementation sequence and acceptance gates

1. **Complete feature trace:** For each page, trace page -> API client -> backend route -> entity/schema -> authorization -> tests. Record gaps and UI-only/partial status.
2. **Query and data audit:** Review all `app_records` entity names, JSON keys, indexes, API filters, retention and write frequency. Use staging/test data; do not scan or mutate production media for this phase.
3. **Safe schema proposal:** Design only the smallest typed columns/tables needed for confirmed high-value query paths and explicit media references. Include migration down/rollback strategy and compatibility with existing IDs.
4. **Object adapter:** Implement provider-neutral interface and local test adapter first; test upload, multipart/large file handling, private/public policy, signed reads, checksum, retry, deletion tombstone and restore.
5. **Gallery workflow:** Add contributor attribution, license, publication approval and independent AI-training consent. Public delivery must not reveal protected coordinates or private evidence.
6. **Dataset and review workflow:** Enforce provenance and expert approval; do not silently include public gallery assets in training.
7. **Operational policies:** Only after restore drills and monitoring, enable automated retention/replication. Destructive jobs must be dry-run by default, bounded, idempotent, reference-aware and audited.

### Required acceptance tests

- Existing frontend CRUD and report submission remain backward-compatible.
- A public gallery asset cannot be fetched through a protected-evidence route and vice versa.
- Public display permission does not imply AI training permission.
- A model prediction cannot change the expert-verified observation fields.
- Deleting a media object is blocked while any observation, report, AI job, dataset membership, legal hold or unknown reference exists.
- Failed object deletion leaves a retryable tombstone/orphan record; it does not break metadata integrity.
- Offline capture sync removes local binary blobs only after server acknowledgement.
- Query plans and load tests show no unbounded scans or unbounded telemetry/job growth.
- Schema migrations are idempotent, backward-compatible and reversible before production rollout.

## 9. Explicit non-goals for this phase

- No mass duplicate-photo scan: the new server is reported by the project owner to contain only one or two evaluation samples.
- No camera continuous recording enablement.
- No production data deletion or migration.
- No storage provider credentials, paid subscription, or external account setup.
- No merge or production deployment until PR checks, review and explicit release approval.

# WLMS architecture and dependencies

**Verified runtime snapshot:** deployed application SHA 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62 (main push run #837). PR #45 agent-operation code is merged; external provider and hardware readiness remains partial.

## Current architecture

React/Vite installable web app → same-origin Fastify REST API → PostgreSQL and private media volume. Caddy provides the HTTPS entry point. MediaMTX bridges configured camera inputs to authorized WebRTC/WHEP/HLS playback. Optional wildlife-ai and SpeciesNet worker profiles are separate services.

The API persists generic domain records in app_records with JSONB payloads and uses typed side tables for accounts, private media, camera connections/events, notifications, AI jobs, agent tasks and other infrastructure. It provides authentication, site/role access checks, public reporting, media access, camera management, AI status/detection, review, notices, alert subscriptions, and agent/DBA routes.

Camera live view and camera event ingestion are different paths. The event listener/webhook writes CameraEvent and a private snapshot. There is no current event-to-AI/review/observation pipeline.

## Service map

| Component | Responsibility | Evidence |
|---|---|---|
| Browser PWA | Bilingual web workflows, public/field reporting, dashboards and offline queue | src/App.jsx, src/api/apiClient.js, src/lib/offlinePublicReports.js |
| Fastify API | Authentication, authorization, report/camera/AI/notification/agent routes | server/src/server.js and route modules |
| PostgreSQL | Users, generic JSONB records, media metadata, camera credentials/jobs/events, notification and agent state | server/schema.sql |
| Local private media | Uploaded images and camera snapshots, with media metadata/checksum in DB | server/src/media.js; Docker volume |
| MediaMTX | Camera stream proxy and browser playback | docker-compose.yml, mediamtx.yml, server/src/cameras.js |
| Optional general detector | General animal/object detection only | server/src/ai.js, ai_pipeline/wildlife_ai |
| Optional SpeciesNet worker | CPU photo analysis job profile; not enabled/verified by ordinary CI | ai_pipeline/speciesnet/worker.py, docker-compose.yml |
| Agent adapters | Scoped deterministic summaries and approved boundaries; main includes a separate Project Director, admin retry/audit visibility, and a read-only observation completeness check | server/src/agents.js, agent-orchestration.js, wlms-agent-adapters.js, project-director.js |

## Dependencies and constraints

- CI uses Node.js 22 for frontend and backend and Python 3.11 for AI contract tests. README local-development instructions currently say Node.js 24 LTS; align the supported development version.
- PostgreSQL 16 is the documented production baseline. Current CI backend job has no PostgreSQL service; it does not prove production schema/migration behavior.
- External environment: Docker Compose, Caddy/TLS, persistent PostgreSQL/media volumes, private MediaMTX configuration, deployment SSH secrets and an Azure override file not present in the tracked tree.
- Optional model profiles need vetted dependencies, model license/version/checksum, storage headroom and CPU/latency measurement. No weight download is performed by the current CI.
- Push requires VAPID keys and user opt-in. Email, WhatsApp, SMS and telephony provider accounts are not verified.
- Camera event/live paths require a reachable camera, known firmware and secure network route; CGNAT can prevent direct access.

## Shared agent task operations

The merged task service records correlation and parent IDs, lifecycle events, results, errors and attempt counts in PostgreSQL. PR #45 fixes the task-list query to use the existing plural attempts column, increments attempts on execution, caps work at three attempts, and exposes an admin-only retry for failed/blocked tasks. Retry is explicit; the adapter executor is not a background queue. The Agent Operations page adds task lineage and audit-event viewing.

The Project Director is a separate evidence-gated roadmap adapter. The Field Research Agent can inspect a referenced, site-scoped observation for missing scientific fields. Neither can certify a model prediction or change observation data.

The Project Director is a separate evidence-gated roadmap adapter. The Field Research Agent can inspect a referenced, site-scoped observation for missing scientific fields. Neither can certify a model prediction or change observation data.

## Trust boundaries

Never send secrets or provider credentials to the browser. Keep PostgreSQL, API internals, MediaMTX control plane, camera control and private media behind authorization/private networks. A generic agent must receive only scoped records and fixed capabilities; model text cannot grant itself SQL, shell, or device permissions.

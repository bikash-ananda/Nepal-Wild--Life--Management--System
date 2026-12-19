# WLMS architecture and dependencies

**Source snapshot:** main c390d18493e93ccf82e3437460e4b6ff0e52bb69.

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
| Agent adapters | Scoped deterministic summaries and approved boundaries | server/src/agents.js, agent-orchestration.js, wlms-agent-adapters.js |

## Dependencies and constraints

- CI uses Node.js 22 for frontend and backend and Python 3.11 for AI contract tests. README local-development instructions currently say Node.js 24 LTS; align the supported development version.
- PostgreSQL 16 is the documented production baseline. Current CI backend job has no PostgreSQL service; it does not prove production schema/migration behavior.
- External environment: Docker Compose, Caddy/TLS, persistent PostgreSQL/media volumes, private MediaMTX configuration, deployment SSH secrets and an Azure override file not present in the tracked tree.
- Optional model profiles need vetted dependencies, model license/version/checksum, storage headroom and CPU/latency measurement. No weight download is performed by the current CI.
- Push requires VAPID keys and user opt-in. Email, WhatsApp, SMS and telephony provider accounts are not verified.
- Camera event/live paths require a reachable camera, known firmware and secure network route; CGNAT can prevent direct access.

## Trust boundaries

Never send secrets or provider credentials to the browser. Keep PostgreSQL, API internals, MediaMTX control plane, camera control and private media behind authorization/private networks. A generic agent must receive only scoped records and fixed capabilities; model text cannot grant itself SQL, shell, or device permissions.

# WLMS master completion roadmap

**Current release:** main `ddd07bda06df4c40091778e936f33ae288f50a95` (2026-12-21), PR #57 merged. Pull-request CI and isolated PostgreSQL staging gates passed. Main deployment run #1027 reported `Deployment verified` and the exact deployed SHA.
**Rule:** finish and record each gate before starting unrelated work. Do not merge a scaffold as proof of a capability.

## P0 — operations, safety and pilot stability

1. **Close audit drift and immediate privacy issues.** PR #40 corrected failure masking and PR #41 corrected Azure ownership diagnostics. PR #57 removed the public capture crash, made GPS optional, and preserved location provenance. Main run #1027 deployed exact SHA `ddd07bda06df4c40091778e936f33ae288f50a95`. The server-reported audio flag is false or unset from prior operator checks. Controlled production 415/409 audio endpoint acceptance remains open; keep audio disabled.
2. **Prove the deployed foundation.** Read-only server check after run #1027 confirmed deployed SHA `ddd07bda06df4c40091778e936f33ae288f50a95`, API status `ok` with database `ready`, API/web/PostgreSQL healthy, and SpeciesNet worker running with zero restarts. Follow-up role inspection found the deployed API uses superuser `wildlife` (`SUPERUSER`, `CREATEDB`, `CREATEROLE`, `BYPASSRLS`) and owns all 33 public base tables. The deployment dump passed `gzip -t`; recovery remains unverified. No secrets or precise locations were queried. Candidate source now separates migrations from normal API startup, pending CI/deploy verification. Do not change live privileges until migration behavior and an isolated role cutover are rehearsed.
3. **Database integrity/recovery and privilege isolation.** Prepare the role cutover in `docs/PRODUCTION_DB_ROLE_HARDENING_PLAN.md`: separate one-shot migrations from API startup, derive an explicit DML grant allowlist, verify runtime/observer/migrator boundaries against an isolated restore, and rehearse rollback. Complete bounded data-quality scans and recovery evidence. No production reset, destructive cleanup, or live role change is authorized by this audit.
4. **Complete the pilot workflow.** The field/public photo code, consent handling, optional GPS, offline queue and AI status display are implemented and deployed. Read-only DB aggregate check found 20 pre-deployment mobile reports with photo references; their old records have no `location_status` field. Latest such report predates the deployment. No production test report was created. Still test photo + consent + GPS + offline queue + retry/idempotency + private media + human review on real phones, with a second site/role denial test.
5. **Camera reliability.** Test one identified camera/firmware end-to-end; verify RTSP/live view, Dahua event/webhook, snapshot persistence, restart recovery and offline status. Add durable duplicate suppression and a CameraEvent review transition before field use.

**P0 exit:** every P0 item in docs/PILOT_ACCEPTANCE.md has a named observer and evidence; no privacy or integrity blocker remains; production SHA and health are reverified.

## P1 — verified wildlife evidence and response

1. Durable SpeciesNet photo analysis is connected to the production worker. Read-only aggregate evidence shows 19 jobs with model version `4.0.3a` (2 `ai_identified_unverified`, 17 `expert_review_required`), plus one older review-required job without a model version. Keep outputs, uncertainty and reviewer changes distinct. Continue to monitor worker health and inference failures.
2. Measure candidate species models on a documented, licensed Nepal-relevant dataset split by site/camera/date. Publish precision/recall, false positives/negatives, count accuracy, latency and sample size; do not publish an accuracy claim before this.
3. Join camera events to private snapshot storage, AI queue, human review, observation record, audit and consented alert. Handle AI/Internet/camera outages without losing events.
4. Complete site-scoped historical research exports with field dictionary, provenance and repeatable query definitions.

## P2 — consented alerts and response

Verify contact channels, consent, language, rate limits, retry/dedupe, delivery receipts and opt-out. Add provider adapters only after owner accounts/credentials and cost/privacy review. Keep uncertain events clearly labeled. Confirmed AI prediction is never represented as a human-verified incident.

## P3 — field devices

Implement the open IoT proposal only after reviewing it against main, then adapt supported ESP32 firmware and test enrollment, secure telemetry, heartbeat, command acknowledgements and offline-safe defaults with real hardware. Physical actuation remains disabled until protocol and electrical safety acceptance.

Evaluate Android Wi-Fi Direct/nearby transport separately. The Android mesh gate requires real two-device encrypted SOS, then multi-hop/revocation/store-and-forward tests; camera P2P tunnel is not mesh evidence.

## P4 — biodiversity and national scaling

Add reviewed taxonomy master-data governance and source/licence/retrieval metadata, then validated longitudinal analytics. Expand beyond Ward 21 only after multi-site permissions, load, privacy, security, data governance and operational support gates.

## P5 — optimization and handover

Measure performance and service cost, refine observability and retention, verify disaster recovery, complete staff/farmer training and publish operational manuals. National readiness requires multi-location reliability, governance, security and load acceptance; a pilot does not establish national readiness.

## Current blockers

- Production application SHA `ddd07bda06df4c40091778e936f33ae288f50a95` was deployed successfully by run #1027. Read-only verification confirmed API/DB health and the AI worker is running. No post-deployment mobile photo has yet been observed. The API uses a superuser DB role; a least-privilege migration/rehearsal is required before changing production permissions. Production restore, camera event ingestion, phone, RBAC/site-boundary and private-media acceptance remain outstanding.
- PR #45 agent-operation changes are merged and deployed. Real providers, camera event flow, AI model performance, ESP32 telemetry and Android mesh still require credentials or devices and end-to-end acceptance.
- Real camera, exact firmware, test phones, ESP32, network path and farm acceptance operator are required.
- VAPID, email, telephony, Meta/WhatsApp and SMS provider onboarding is not verified.
- Full data-contract migration and restore/retention decisions require production schema evidence and a rehearsed non-destructive plan.

# WLMS master project audit

**Baseline:** GitHub main at c390d18493e93ccf82e3437460e4b6ff0e52bb69, 2026-12-19.  
**Purpose:** Evidence-based first forensic audit and baseline for the next P0 milestone. This is not a pilot or national-readiness sign-off.

## Scope and method

Inspected the main ref and its recursive tree (405 entries), repository instructions, readme, implementation status, pilot acceptance/plan/roadmap, deployment runbook, AI and camera plans, core Fastify routes/services, database schema, frontend route map/API adapter/offline queue, AI worker/policy, Docker Compose, CI, all 36 branch heads, all 35 pull-request records, and detailed metadata for each open PR. Focused code reads covered authentication/records/media/public capture/cameras/AI/notifications/agent orchestration/DBA/WhatsApp and model worker paths.

This was a GitHub source and workflow-log audit. No direct SSH shell or live database session was available. I did not inspect production secrets, database records, resource utilization, camera streams, provider accounts, or physical devices. The 405-file inventory is complete; interactive browser checks of every route and hardware acceptance remain open.

## Repository and deployment evidence

- Repository: bikash-ananda/Nepal-Wild--Life--Management--System; default branch main.
- Main and deployed revision reported by the successful Azure deploy workflow: c390d18493e93ccf82e3437460e4b6ff0e52bb69.
- Workflow run 50492829275 (#797) succeeded for frontend build/tests/lint, backend tests, Python AI contract tests, SpeciesNet worker/policy tests, and Azure deployment.
- Deployment log reports the web and API containers running, deployment health verification complete, and a PostgreSQL pre-update dump at /var/backups/wlms/deploy/postgres-20261219T132621Z-c390d18493e9.sql.gz. This proves dump creation and the deploy helper's health result; it does not prove off-host retention, dump integrity, or a restore.
- The baseline read-only deployment checkout diagnostic logged “.git/index … Permission denied” while the step still passed because trailing “|| true” masked earlier diagnostic failures. PR #40 removes the unreadable index/status query and the failure mask; a merge-triggered deployment must still verify the fix. The root deploy helper remains responsible for checking worktree cleanliness.
- The repository has 36 branches (main plus 35 feature/work branches) and 35 PR records: 10 open, 21 closed/merged, and 4 closed without merge. No branch was deleted and no open PR was merged during this audit.

## Verified current capabilities and limits

| Area | Finding and evidence |
|---|---|
| Web app | React/Vite PWA with protected routes in src/App.jsx, centralized API access in src/api/apiClient.js, bilingual support with incomplete coverage, and offline IndexedDB capture/report queues. Premium landing work is in main; local fonts/contours/grain and a static nature photo are used. The 3D component file remains but is not required by the landing route. Build/lint and unit tests pass in run #797; route-by-route browser/mobile acceptance is not evidenced. |
| API/security | Fastify REST API, cookie authentication, role/site checks, origin checks, rate limiting, helmet, private media, upload-size limits, coordinate validation and audit logging are present. Generic entities are largely JSONB in server/schema.sql and do not have complete per-entity field contracts. |
| Field reports | Public photo capture requires explicit consent, creates observation/review records, and has idempotent capture IDs plus a durable AI-job record. Offline retry has unit coverage. Public damage reports are rate-limited and review-pending. Real phone/offline/site-isolation acceptance is not signed off. |
| Camera | Per-camera connection profiles, encrypted credentials, MediaMTX live paths, short-lived viewing authorization, Dahua event listener and authenticated JPEG webhook exist. Events/snapshots are stored as pending-review CameraEvent records; no verified CameraEvent-to-AI-to-review-to-observation workflow is wired. Event listener dedupe/subscriber state is process-local. No real camera acceptance evidence is available. |
| AI | The configured live detector is general animal detection and returns transient, unverified detections. A durable photo-analysis job contract and optional CPU SpeciesNet worker/profile exist. CI tests policy/worker contracts only; no weights, live inference, Nepal field dataset, model accuracy, or monkey classifier was verified. |
| Research and species | Species reference UI and read-only current Species-record search/governance exist. External authoritative taxonomy synchronization, full provenance/review administration, and validated research analytics are incomplete. |
| Alerts | Same-site in-app alerts and an opt-in browser-push outbox after reviewer-confirmed monkey labels exist. Farmer subscription records are stored pending contact verification and admins can preview matches; preview does not send. WhatsApp settings are admin-only and locked to test/no-delivery. Phone calls, SMS and WhatsApp delivery are not connected. |
| Agents/DBA | Durable agent task records, deterministic routing, scoped adapters, audit events, DB observer/data-quality/master-species functions and approval records exist. Registry entries are not proof of complete agents. Several adapters are read-only summaries or return provider-not-connected. DBA approvals do not execute arbitrary SQL or operational changes. Production observer/control role configuration and database-backed acceptance are unverified. |
| IoT/mesh | Main has inventory-oriented device views/agent summaries and a camera P2P control tunnel. It does not contain the open PR #12 ESP32 API/firmware integration or a native Android Wi-Fi Direct/multi-hop mesh. Camera P2P is not a phone mesh. |
| Data/recovery | PostgreSQL persists records/media metadata and media bytes are on a private volume. Deploy creates a local pre-update database dump. Off-host backups, integrity verification, isolated restore drill, RPO/RTO and data quality scan against production are unverified. |

## Audit classification

- **A — automated evidence complete:** current-main CI build/lint/unit-test jobs and one exact-SHA Azure deployment completed successfully.
- **B — implemented, acceptance incomplete:** auth/site scoping, public capture/offline retry, private media, camera setup/live view, event persistence, push outbox, and agent/DBA contracts.
- **C — partial integration:** camera-event review, camera-to-AI pipeline, species-model execution, taxonomy governance, risk assessment, data-quality operations and notification targeting.
- **D — not implemented on main:** actual call/SMS/WhatsApp delivery, Android mesh, full ESP32 telemetry/actuation, validated conflict forecasts, off-host restore acceptance.
- **E — conflicting or misleading:** old status/planning docs conflict with main; public capture UI is image-only but server capture contracts still accept optional audio references; the deployment diagnostic masks an index-read failure; VoiceBot has an old footer implying calls while the page says it only plays a local preview.
- **F — duplicate/obsolete candidates:** long-lived branches and stale PRs overlap or contain work already represented on main. Review by diff against current main; do not merge by branch title.
- **G — externally blocked:** real camera/firmware, Android/ESP32 hardware, configured providers, production database access, server resource inventory and restore target.

## Open PR disposition

| PR | Current state | Audit disposition |
|---|---|---|
| #35 | Draft storage adapter + metadata migration | Potentially useful, but overlaps #33 media lifecycle changes. Review migration/data compatibility and storage authorization before merge. |
| #34 | Draft database/page mapping docs | Useful reference candidate; reconcile against main and this audit before merging docs. |
| #33 | Draft reference-aware media cleanup | Safety-oriented change; review tests and merge with #35 media overlap resolved. No cleanup scheduler should be enabled without inventory/restore proof. |
| #31 | Open Photo/AI/Mesh architecture | PR title/body calls it documentation-only, but its changed-file list includes API, schema, workflow, Compose, worker, and policy code. Scope mismatch and live-config changes require full code/security review; do not treat as a docs-only PR. |
| #21 | Open DBA foundation | Main already has partial DBA code. Branch description leaves role separation, full migration tests, restore, and executor gates incomplete. Do not merge as complete DBA. |
| #17 | Open YOLO26 provider scaffold | Optional candidate provider only; no weights, field validation or accuracy result. |
| #12 | Open ESP32 foundation | API/UI proposal only; firmware compatibility and physical bench/field tests remain absent. |
| #8 | Open farmer subscriptions | Main already contains pending subscriptions and safe match preview. No verified contact or actual delivery; branch is not based on main. Compare before acting. |
| #7 | Open WhatsApp admin console | Main has a safe settings-only console; live sending remains locked. Branch is not based on main. |
| #1 | Open Dahua P2P firmware experiment | Isolated experiment; requires real firmware and RTSP/RTP acceptance before integration. |

**Closed and merged:** #39 deploy SHA marker; #38 root deploy helper; #37 deploy diagnostics; #36 frontend/privacy fixes; #32 photo AI report; #30 Azure host-key alias; #29 security audit agent; #28 durable orchestration; #27 shared orchestration; #22 software-engineering agent; #19 camera editor; #15 login blank-screen recovery; #14 PWA installation; #13 optional voice evidence; #11 voice-first capture/consent; #10 research centre; #9 offline reporting/alerts/WhatsApp foundation; #6 alert/voicebot plan; #5 species guide/consent landing; #4 national landing; #2 premium landing. These are merged PR records, not blanket validation of all related capabilities.

**Closed without merge:** #26, #25 and #24 are repeated shared-orchestration PR attempts; #3 is the closed PWA install-prompt attempt. No feature is considered complete from a closed PR unless its behavior is present and verified on current main.

## Branch heads at audit time

| Branch | Head SHA |
|---|---|
| codex/camera-server-integration | 71b5e469f0ac20f0f0a206030639208cf3604f85 |
| codex/fix-azure-deploy-diagnostics-20261219 | d81259a355657c058af441150f2c0c95a3d95859 |
| codex/fix-deploy-output-marker-20261219 | dc1f871442c7dae006838e95204d6db53f51fe03 |
| codex/fix-root-git-safe-directory-20261219 | 25d2fa569073f2bb5958434b40c1e5bac3d00d8d |
| codex/premium-frontend-audit-20261219 | 92267e27efaa82d48145c287d62db7b1e56c9e8a |
| docs/photo-ai-mesh-architecture | d80b812fde5f2e8418e1ae9414fb564e111b0828 |
| feat/cross-platform-install-updates | e7f93232fc31d6270cf0b66e9c39abfeefce197e |
| feat/location-aware-alerts-voicebot-plan | f2855c26b8ebf14793b4869e0ab9603020f0269d |
| feat/optional-voice-evidence | 1fefcbf6017ba55e7e58cddf0c139a8effc70566 |
| feat/pokhara21-farm-iot-foundation | 986061596fcac12dc2fa5af940dcf5aa4f534490 |
| feat/public-landing-national-voice | 0c6edf91ca94627085b21c07a1051ecf28e3eaa0 |
| feat/research-knowledge-centre | 21b1806cab7301e2a8d0724aeb5f4a4e0844b8f8 |
| feat/species-guides-logo-refresh | 8b1955847af3bf819c34b90aeda8ef8ad644a678 |
| feat/voice-first-farmer-report-photo-consent | d8599a8b29de1e9a982573d1efd638aea31598bb |
| feat/wlms-dba-agent-foundation | eeba1fdd34236ee26ab0284ca2df10e75c82cf5c |
| feat/wlms-durable-agent-orchestration | ec39f59c11304e5161ffaa8d89cf10254d1e4a59 |
| feat/wlms-farmer-alert-subscriptions | 6cb54d408f73ba8bac4ad84f02e95261929056f2 |
| feat/wlms-security-audit-agent | 7e5c77bb04d47f84ff0495bf148c6b2fa09dc06e |
| feat/wlms-shared-agent-orchestration | 6dc1a8aec23b93a2d1ec8e31dd4dd3b9f49c355f |
| feat/wlms-software-engineering-agent | d3ffc681587c2dc248b0e0b972ab3614048df9e5 |
| feat/wlms-whatsapp-agent-admin-console | 711a447a6c3df87b3ab424e794fc99bc611d0ea1 |
| feat/yolo26-wildlife-provider | 34d33f5762d4b633af989d97cf329427d2a35e02 |
| feature/dahua-p2p-empty-info-test | 03a7510694a0d733b13652c01b9f6b8385085b5a |
| feature/naos-partner-reporting-api | d9997cbd2ee4a0de161431c36d286cd2650ee52a |
| feature/photo-ai-report-mainline | a0541aadbf8ed5308b6095a25b669adcb7dff30d |
| feature/premium-public-landing | ba57522b42e8b75422d2932e36b6a495043d3d79 |
| fix/azure-deploy-hostkey-alias | 7a235b6c25f7f7572549fbc597896e2df486f119 |
| fix/blank-screen-runtime-errors | 6a46d5d29dcce9d1efa719f9e7e3ae4f27ec063b |
| fix/camera-editor-white-screen | 7294849a3a5ff2b9f88380d4ae1587461236cfe6 |
| fix/pwa-install-icons | df91130ff4c5f134345347fad9ad501c043ee159 |
| integration/wlms-unified-alerts-agent | 78b651007734239e2780ede9391810f39b6a6216 |
| main | c390d18493e93ccf82e3437460e4b6ff0e52bb69 |
| p2p-control | e427fcac9b7f716d0bd600ae7631812b10cb488a |
| work/data-contract-storage-adapter-v1 | ec21e1a6638152b51957b4af7f6e16c4e7ac2163 |
| work/database-feature-map-v1 | dfb688b293749855a5ee432cfd8c27b4597940cd |
| work/media-lifecycle-safe-v1 | e09797dd786a81b2cd944db0e1f5fff2ab988fc9 |

## Validation of this audit package

PR #40 at head 80ac3dfabdf69352b5edbfde0dcaec72b45da6e5 passed CI workflow #798; its Azure deploy job was skipped as expected. Separate staging workflow #179 passed schema idempotency, least-privilege/approval tests and a disposable PostgreSQL backup/restore. These checks validate that earlier audit-doc revision, not live production grants or recovery. The current PR head also removes the masked diagnostic failure; rerun checks and verify after merge.

## Post-audit agent integration release (2026-12-19)

PR #45 was merged and deployed in main application SHA 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62. The merge adds bounded task retries, admin-only retry and audit history, separate Project Director routing, and a site-scoped read-only Field Research observation completeness check. PR CI run #835 and isolated PostgreSQL gate #206 passed; main deployment run #837 succeeded. This updates release status only; the initial audit above remains a historical snapshot at c390d184. The agent registry is not evidence of external integrations: real camera event ingestion, model weights/performance, farmer calls/messages, ESP32 telemetry, Android mesh and production database restore remain unverified.

## Required next evidence

Run the complete P0 checklist in docs/PILOT_ACCEPTANCE.md with named operators, roles, device models, timestamps and retained evidence. Obtain a read-only Azure inventory and production DB-backed checks through the authorized operator path. Until then, this repository audit is a baseline, not a claim that every route, camera, provider, or hardware workflow is complete.

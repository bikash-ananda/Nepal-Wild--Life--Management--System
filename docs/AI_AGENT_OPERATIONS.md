# WLMS Agent Operations

**Status:** PR #45 is merged. Main push run #837 deployed application SHA 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62; PR checks #835 and isolated database gate #206 passed. This verifies the released code and bounded test contracts, not external provider or hardware readiness. The registry reflects implementation status, not provider or hardware readiness.

## Shared task workflow

The shared PostgreSQL task service provides authenticated task creation, trusted requester/site context, idempotency keys, deadlines, bounded parent/child handoffs, cycle/depth checks, lifecycle transitions, result/error persistence and audit events. Admin endpoints expose task creation/list/detail/execute; failed and blocked tasks can be manually re-queued through an admin-only, origin-checked retry endpoint.

Each transition to `running` increments the existing `agent_tasks.attempts` field. A task is limited to three total executions. Retry is only allowed from `failed` or `blocked`, retains the previous failure in the event trail, clears stale results, and does not execute the task automatically. The list query uses the schema's plural `attempts` column.

Agent Operations displays status, attempts, correlation ID, parent task, result and event history. It is an administrative interface. Task details and event data are restricted to administrators.

## Specialist capability status

| Agent | Implemented behavior | Not established |
|---|---|---|
| Project Director / Roadmap | Deterministic, evidence-gated roadmap; client completion claims are not supplied to the production adapter | Live gate/evidence ingestion and project owner sign-off |
| WLMS Orchestrator | Nepali/English deterministic routing; durable scoped handoffs; unclassified input stays for operator routing | LLM reasoning/provider and autonomous work |
| Software Engineering | Capability contract and safe task response | Model provider, repository executor, code changes, PR, merge or deploy |
| Wildlife Recognition | Fails honestly when specialized species inference is absent; detection outputs remain unverified | SpeciesNet task adapter/weights, Nepal dataset validation and expert review |
| Wildlife Knowledge | Read-only search in the existing master species catalogue | Authoritative external registry sync and review governance |
| Human-Wildlife Conflict | Bounded, site-scoped summaries | Validated forecasting or intervention |
| Emergency Response | Human-reviewed triage draft | Calls, dispatch, SMS, WhatsApp or responder acknowledgements |
| AI Call & Communication | Bounded message draft; delivery reports provider unavailable | Verified consent, phone/WhatsApp/SMS provider and delivery callbacks |
| Field Research | Published study summaries; referenced observation completeness check | Study protocols, record mutation, or scientific identification |
| Sensor & IoT | Site-scoped stored device metadata | Live telemetry, secure device enrollment or actuation |
| Database Management | Read-only diagnostics, quality/lifecycle/catalogue reads, approval request records | Production role verification; arbitrary SQL execution remains disabled |
| Mesh Network | Returns unavailable until transport exists | Android peer discovery, encrypted queue, multi-hop, gateway sync and device tests |
| Report & Analytics | Bounded recent-record summary | Full-history reconciled analytics or research exports |
| Cybersecurity | Optional read-only adapter boundary | Configured reviewer, continuous scanning or independent security certification |

## Observation completeness check

The Field Research Agent can receive an authorized `WildlifeObservation` ID. The API validates task scope, and the adapter reads only that record within the selected site. It reports whether a species candidate, timestamp, location/GPS and positive animal count are present, plus non-blocking media/GPS quality notes. It does not write data, classify a species, or change verification state. The Agent Operations form labels this as a read-only check.

## Verification limits

PR #45 checks passed: run #835 covers frontend build/tests/lint, backend tests, wildlife AI contracts and SpeciesNet policy; isolated PostgreSQL gate #206 passed schema idempotency and DBA least-privilege tests. Main run #837 deployed the merged SHA. These checks exercise bounded contracts and fixtures; no production agent-task workflow, database restore, external AI provider, camera event, real species model, call/message delivery, ESP32, Android mesh, or national-scale readiness was verified. Those remain open until configured credentials or devices are available and the real acceptance workflow is recorded.

# WLMS AI Agent Operations

This document describes the agent behavior implemented in the shared WLMS task system. A registry entry is not evidence that an external model, provider, camera, Android device, or sensor is connected.

## Shared operating rules

- The PostgreSQL-backed agent task and event tables provide task history, bounded retries, deadlines, site scope, and audit events.
- Agent tasks are created and explicitly executed by an authorized administrator. There is no general background worker for generic `agent_tasks`.
- Task creation uses authenticated requester context, idempotency keys, server-derived site access, and bounded parent/child handoffs with depth/cycle checks. Execution is capped at three attempts; a failed or blocked task must be explicitly re-queued.
- The server derives the requester identity and enforces site scope. Client-supplied identity or permission claims are not trusted.
- Agent-produced species claims remain unverified. Human review remains the source of verified labels.
- Missing configured integrations must be reported as `blocked`, with the missing integration code retained in the task result. Unexpected runtime errors remain `failed`.
- Provider credentials and private camera/media data must not be exposed in agent results.

## Agent inventory

| Agent | Registry status | Implemented behavior | Remaining dependency or limit |
| --- | --- | --- | --- |
| WLMS AI Orchestrator | Active | Routes Nepali and English requests, exposes registry status, and requests bounded specialist handoffs. Unclassified requests are returned for human routing. | Deterministic routing; it is not an unrestricted autonomous planner. |
| Project Director / Roadmap | Partial | Produces an evidence-gated advisory roadmap and ignores client-supplied completion claims. | Project evidence still needs independent verification; it cannot certify production readiness. |
| Software Engineering | Partial | Defines supported engineering task contracts and returns a safe provider-unavailable result when no provider/executor is configured. | No production reasoning provider or approved repository executor is configured by this adapter; it does not apply code, merge, or deploy. |
| Wildlife Recognition | Partial | Reads the SpeciesNet result for an authorized `VerificationSample`, records model/version/status, and keeps predictions unverified until human review. | It reads the durable inference job; missing or pending jobs are not treated as a species result. SpeciesNet model performance still needs a documented Nepal-relevant evaluation dataset. |
| Wildlife Knowledge | Partial | Searches the WLMS Master Species catalogue by Nepali, English, or scientific name. | Search is limited to catalogue data already stored in WLMS; authoritative external synchronization is not provided here. |
| Human-Wildlife Conflict | Partial | Returns bounded, site-scoped summaries of stored conflict, incident, and observation records. | Not a predictive risk score; it does not trigger alerts or interventions. |
| Emergency Response | Partial | Produces a site-scoped triage draft from stored incidents, conflict cases, and response actions. | No responder dispatch, call, SMS, WhatsApp message, or acknowledgement is performed. Human review is required. |
| AI Call & Communication | Partial | Creates a bounded message draft and reports delivery as unavailable when no provider is connected. | No live phone, WhatsApp, or SMS delivery is enabled by this agent adapter. Drafting is not delivery. |
| Field Research | Partial | Checks a referenced observation for research-field completeness and summarizes published WLMS research records. | Read-only; does not classify species, create records, or implement research protocol workflows. |
| Sensor & IoT | Partial | Reads stored site-scoped sensor, device, edge-device, and camera metadata. | Live telemetry and physical actuation are not integrated by this adapter. |
| Database Management | Existing | Provides data-quality, lifecycle, master-species and migration metadata checks; database health uses a dedicated observer; approval requests use a separate control connection. | Observer/control credentials are optional. Missing credentials now block with a clear status. Approval records do not execute arbitrary SQL, migrations, restores, or repairs. |
| Mesh Network | Planned | Returns an explicit unavailable status for mesh and sync requests. | Android peer discovery, encrypted durable queue, multi-hop, and gateway sync need implementation and real-device tests. |
| Report & Analytics | Partial | Produces bounded, site-scoped summaries from recent operational records and omits sensitive contact/media details. | Counts cover a bounded recent sample, not full historical totals. |
| Cybersecurity | Partial | Can review a bounded WLMS pull-request diff through a separate model and read-only GitHub token; output is advisory. | Both integrations must be configured. It has no repository-write, merge, or deployment permission and does not replace CI or human review. |

## Current task form

The Agent Operations page now builds each task input in the format expected by its adapter:

- SpeciesNet analysis/review uses a `VerificationSample` reference.
- Species lookup uses a query field.
- Field research observation checks use an observation reference.
- Security review uses a numeric WLMS pull request number.
- DBA approval requests use operation, target, and a JSON object for parameters; this creates an approval request only.
- Routing, DBA intent, and communications use an instruction/message field.

The page is restricted to the public `super_admin` role. Server authorization remains authoritative.

The field-research observation check reports whether the referenced record includes a species candidate, observation time, location or valid GPS, and a positive animal count. It reports GPS/media gaps as quality notes. It is read-only and does not set a verified species.

## Verification performed in CI/development

The frontend task-input helper has focused tests for each structured input and role-gating behavior. Backend agent and orchestration tests cover routing, scoped handoffs, SpeciesNet provenance, task retry bounds, human review, unavailable integrations, DBA approvals, and read-only boundaries. Test results for the current change are recorded in the pull request checks.

Historical release evidence: the earlier shared-agent release was PR #45; its frontend/backend checks and isolated database gate passed, and deployment run #837 reported application SHA `0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62`. That evidence covered code and bounded test contracts at that release; it did not establish external AI-provider, camera, communications, IoT, mesh, restore, or national-scale readiness.

## Work needed for full operational completion

1. Add and validate an approved reasoning provider for the Software Engineering Agent, with a human-approved code-write flow.
2. Keep SpeciesNet job processing and UI review connected, then measure detection/species performance against a documented, reviewed Nepal wildlife dataset.
3. Configure and verify the optional isolated DBA observer/control roles before claiming those operations are live.
4. Configure and verify any communication provider before claiming delivery; do not infer voice-call support from WhatsApp messaging credentials.
5. Integrate actual camera events, ESP32 telemetry, and Android mesh transports only after real-device acceptance tests.
6. Add a controlled background task runner only with idempotency, retries, queue visibility, and explicit per-capability policies.

# WLMS AI Agent Programme

## Delivery rules

- Build on `main`; do not create parallel branches for this programme.
- Extend existing services before creating replacements.
- Each agent has a narrow capability contract and least-privilege permissions.
- Agent routing is not permission to execute an action.
- External notifications, database writes, model activation, and device control require explicit policy checks and human approval.
- Model predictions remain unverified until a qualified human reviewer confirms them.
- No autonomous siren, light, relay, deterrent, or other physical actuation in the research pilot.
- Do not add a hosted LLM dependency or paid API by default. Provider adapters must be optional, configurable, and fail closed.

## Phases and acceptance gates

### Phase 1 — Agent foundation and orchestrator (current)

Deliver:
- Agent registry with stable IDs, ownership, status, capabilities, and permission declarations.
- Deterministic request-routing preview; no execution side effects.
- Authenticated API endpoints for registry and route preview.
- Audit record for route previews without storing the prompt body.
- Human-approval policy for high-impact capabilities.
- Unit tests for routing, registry integrity, and approval policy.

Acceptance:
- Registry is accessible only to authenticated users.
- Invalid/oversized requests are rejected.
- Unknown requests remain with the orchestrator.
- Routing preview never invokes tools, sends notifications, or controls devices.
- Tests pass in CI and existing API health checks remain green.

### Phase 2 — Wildlife intelligence

1. Integrate the existing private SPARROW/MegaDetector service as a coarse animal gate.
2. Inspect and validate any externally trained Colab model artifacts, labels, license, and metrics before registering them.
3. Add a dedicated provider adapter for the exact trained model format; do not load arbitrary weights into SPARROW.
4. Connect approved species knowledge with source provenance.
5. Combine model candidates conservatively and preserve the current human verification workflow.

Acceptance: holdout evaluation by farm/camera/encounter; report precision, recall, false alerts per camera-hour, and performance by lighting/weather. No model output becomes a verified observation automatically.

### Phase 3 — Field operations

- Field Research Agent: approved protocols, observations, and research drafts.
- Emergency Response Agent: SOS triage, escalation, acknowledgement, and retry tracking.
- Communications Agent: message drafting and configured provider delivery status.
- Sensor & IoT Agent: read-only device health and telemetry summaries.

Acceptance: delivery is only reported after provider confirmation; all sensitive messages require authorization and applicable approval.

### Phase 4 — Governance and infrastructure

- Reuse and complete the existing Database Management Agent.
- Security & Audit Agent: read-only audit and access review.
- Mesh Network Agent: queue, peer, and synchronization status.
- Report & Analytics Agent: permission-scoped summaries with provenance.

Acceptance: least privilege, auditable access, bounded resource use, tested recovery, and no cross-site data leakage.

### Phase 5 — Integration and field validation

- End-to-end scenarios across mobile reports, cameras, field teams, and offline sync.
- Load and resource tests on the actual VPS before enabling continuous inference.
- Human sign-off, rollback procedures, and operational documentation.

## Phase 1 API contract

- `GET /api/agents` — authenticated agent registry.
- `POST /api/agents/route` — authenticated deterministic routing preview; body: `{"message":"..."}`.
- The route endpoint returns `execution: "not_started"`; it does not execute an agent or external action.

## Current implementation boundary

The first registry and routing preview are implemented in `server/src/agents.js` and registered in `server/src/server.js`. Unit tests are in `server/src/agents.test.js`. These are the foundation, not a claim that autonomous AI agents are already operational. Provider-backed reasoning, task queues, persistent agent runs, and operator UI are subsequent Phase 1 work items.

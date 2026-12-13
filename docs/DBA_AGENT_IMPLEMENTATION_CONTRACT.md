# WLMS Database Management AI Agent — Implementation Contract

## Goal

Deliver a production-grade, bilingual (Nepali/English) Database Management AI Agent for WLMS. The agent is an evidence-led operator over deterministic engines, not an unrestricted SQL chatbot.

## Non-negotiable safety controls

- Keep all work on `feat/wlms-dba-agent-foundation` until reviewed; never modify `main`, merge, or deploy without explicit approval.
- Separate database object ownership, migration execution, application runtime, read-only observation, and (only later) approved execution identities.
- No AI-generated SQL is executed. Every diagnostic is a reviewed, parameterized, bounded query in a fixed catalogue.
- Default to read-only. DDL, DML repair, role/permission changes, restore-overwrite, and destructive actions require a recorded human approval.
- Every run records actor, purpose, start/end, engine, status, evidence references, findings, approval and verification outcome. Audit records are append-only for runtime identities.
- Never expose bootstrap-owner credentials to API processes, model providers, prompts, logs, or tool outputs.
- Enforce statement/lock timeouts, bounded result sizes, row limits, connection pool limits, and safe redaction of wildlife-sensitive coordinates and camera/device secrets.
- Test clean installation and upgrade paths on disposable PostgreSQL instances before any production migration.

## Engine boundaries and acceptance criteria

### 1. Database Role Separation
Identities: `wlms_owner` (NOLOGIN object owner), `wlms_migrator` (restricted one-shot migration identity), `wlms_app` (application DML only), `wlms_dba_observer` (read-only diagnostics), and a future `wlms_dba_executor` (not provisioned until the approval executor is reviewed).

Acceptance:
- Object ownership is not held by the API or migrator login.
- Migrator can perform only the reviewed migration/ownership operations and cannot log in through the API.
- App cannot create/alter/drop schema objects or read DBA control tables.
- Observer cannot read raw wildlife records, secrets, or sensitive coordinate-level rows.
- Integration tests prove both allowed and denied privileges on PostgreSQL 16.

### 2. Data Quality Engine
Read-only, entity-aware checks over the current `app_records(entity,id,data)` model:
- WildlifeObservation and related wildlife records: required-field completeness, missing species references, invalid/missing/partial GPS, impossible coordinate ranges, timestamp consistency, duplicate capture/submission identifiers, and broken references where a stable reference contract exists.
- Species catalogue: missing/duplicate scientific names or identifiers, malformed taxonomy fields, and orphan observation references.
- HwcCase/Incident: required report metadata, location consistency, duplicate submission identifiers, and media metadata linkage where available.

Each finding includes a stable rule ID, severity, entity, aggregate count, bounded sample IDs, evidence timestamp, and remediation guidance. Do not return precise coordinates or personal data to the general AI context. Checks must be based on verified field contracts from the actual entity forms/schema; do not assume optional JSON keys.

### 3. Health Monitoring Engine
Read-only diagnostics for PostgreSQL version/uptime, active/idle connections and configured connection ceiling, waiting locks and bounded blocker summaries, database and largest relation sizes, dead tuple/vacuum indicators, and query latency/statistics where supported and permitted.
- Growth is a time series only after a separate, bounded snapshot mechanism is implemented; a single database-size reading must not be described as growth.
- Monitoring must not require superuser or broad `pg_monitor` access by default.
- Thresholds are configurable, evidence-backed, and alerting is deduplicated.

### 4. Backup & Recovery Engine
- Define encrypted backup location, retention, checksum/manifest, and backup metadata.
- Verify backup readability and integrity without overwriting source data.
- Restore only into an isolated disposable database for drills.
- Record backup age, size, checksum, restore duration, and verification outcome; report RPO/RTO only from measured drills.
- Production restore/overwrite always requires explicit approval and a separately verified runbook.

### 5. Approval Engine
State machine: proposal → risk assessment → human approval (or rejection/expiry) → constrained executor → postcondition verification → immutable audit.
- Bind approval to exact operation, target database, parameters, expected preconditions, expiry, and proposer.
- Approval is single-use and cannot be replayed against altered parameters.
- No arbitrary SQL payloads; only versioned operation handlers with allowlisted inputs.
- High-risk operations require a second approver and maintenance-window policy.

### 6. Nepali–English AI Orchestrator
- Detect or accept `ne` / `en`; answer in the user's selected language.
- Convert requests into typed engine calls, never SQL strings.
- Explain what was checked, when, findings, severity, uncertainty, and what was not checked.
- Cite run/finding IDs and ask for approval only when an operation actually requires it.
- Do not claim an action succeeded until the engine returns a verified success result.

## Delivery gates

1. Security baseline and role integration tests.
2. Data quality rules grounded in actual entity field contracts.
3. Health diagnostics plus snapshot history and threshold tests.
4. Backup verification and isolated restore-drill automation.
5. Approval state machine and a non-production executor.
6. Orchestrator, admin UI, bilingual tests, and end-to-end acceptance.
7. Independent review, clean-install/upgrade rehearsal, then explicit production approval.

## Current verified baseline (2026-12-12)

- PR #21 remains Draft; `main` and production are unchanged.
- Existing foundation includes versioned migrations, DBA operation tables, a fixed read-only diagnostic catalogue, an aggregate coordinate-quality view, and separate application/observer role provisioning.
- CI run 48994662473 passed frontend build/tests/lint, backend tests (including PostgreSQL 16 role integration), and Python wildlife-AI validation.
- This is not yet a complete DBA Agent. The six engines above remain gated deliverables; no production migration, backup restore, automatic repair, or AI SQL execution is enabled.

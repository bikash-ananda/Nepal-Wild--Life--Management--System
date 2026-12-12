# WLMS Database Intelligence & Operations Agent

## Status

Architecture and staged implementation baseline. The code in this PR is still a draft and does not authorize production database changes. The first implementation is additive and remains isolated from production data.

## Mission

Provide an AI-assisted database operations capability for the national Wildlife and Human-Wildlife Conflict Management System (WLMS), reducing repetitive manual database administration while preserving data integrity, confidentiality, availability, and accountable human control.

The agent is an operations layer around PostgreSQL, not a replacement for PostgreSQL, deterministic validation, backups, or qualified security review. It may automate bounded, reversible, policy-approved tasks. It must never be given unrestricted database superuser credentials.

## Repository baseline observed

The inspected `main` branch at commit `3d659314c9452932daef832659d8dc302868fb1b` contains:

- Fastify/Node.js API using the `pg` driver.
- PostgreSQL schema in `server/schema.sql`.
- Generic `app_records(entity, id, data JSONB)` storage and typed tables for users, media, camera connections, credentials, audit events, notices, notifications, and alert subscriptions.
- Some filtered/sorted/distinct record-list paths use an in-memory fallback. The implementation now refuses to return potentially incomplete results when more than 5,000 candidate rows must be scanned; a database-side filter compiler remains necessary for national-scale workloads.
- Startup migration currently executes the schema SQL file. A versioned migration ledger and ordered migration runner should be introduced before schema evolution becomes frequent.
- The inspected schema creates `pgcrypto`, but does not currently enable PostGIS or declare partitioned tables.
- The database pool defaults to 10 connections. Capacity must be measured before tuning.
- The current Compose configuration must be audited for separation between application credentials and database bootstrap/superuser credentials before production deployment.

This is a scoped code inspection, not a complete security audit or proof of production readiness.

## Implemented in this draft PR

- Added an ordered SQL migration runner with a PostgreSQL advisory lock, per-migration transaction, lock/statement timeouts, and SHA-256 checksums that reject edits to already-applied migrations.
- Added the first additive migration for agent runs, findings, approvals, and operational audit metadata.
- Added a fixed-catalogue read-only diagnostics module. It uses a dedicated optional observer connection, read-only transactions, strict timeouts, 20-row section caps, and a 64 KiB response cap. No natural-language SQL is accepted.
- Added an administrator-only diagnostics endpoint. It remains unavailable until a distinct observer identity is configured; the endpoint does not create or grant that role.
- Added a security-barrier aggregate coordinate-quality view that reports only entity-level counts and invalid-coordinate counts. The observer group has SELECT on this view only and no SELECT on raw `app_records`; no coordinates, camera credentials, media references, or personal data are returned.
- Changed broad in-memory record fallback queries to detect more than 5,000 candidate rows and return an explicit 422 response instead of silently presenting a truncated result set.
- Added automated tests for migration checksum/locking behavior, observer read-only bounds, and the record-list truncation guard.

Implemented after the initial baseline: a one-shot migration container now applies the legacy schema bootstrap and versioned migrations using the database bootstrap-owner credential; it then provisions a separate API runtime login. The API waits for successful migration completion and receives only the runtime username/password, not the bootstrap database credentials. The runtime login is explicitly NO-SUPERUSER, NO-CREATEDB, NO-CREATEROLE, NOREPLICATION, NOBYPASSRLS, has no CREATE on the public schema, receives only SELECT/INSERT/UPDATE/DELETE on application tables and sequence usage, and is denied mutation of audit rows plus all access to DBA control tables and the migration ledger. Default privileges are set for future objects created by the current migration owner.

This is an important privilege separation, but not the final role model: the same bootstrap-owner identity still performs migrations and creates the runtime role. A separate non-login object owner and restricted migrator identity, plus a narrowly scoped observer view (so observer queries never need raw `app_records` access), remain future work. A clean PostgreSQL integration test and Compose validation are still required before deployment. No production database or Azure VM has been changed.

## Non-negotiable principles

1. **Least privilege:** agent read/diagnostic role is read-only. No superuser, owner, unrestricted DDL, or direct access to secret tables.
2. **Deterministic guardrails:** SQL and action policies are enforced in code and PostgreSQL permissions, not only in the model prompt.
3. **Human approval for high impact:** schema migrations, destructive operations, bulk corrections, retention deletion, role changes, and configuration changes require explicit approval.
4. **No silent factual correction:** species identification, coordinates, incident severity, and evidence metadata are flagged for review; the agent does not silently invent or overwrite facts.
5. **Auditable operations:** every agent run, tool invocation, query fingerprint, finding, approval, execution, and outcome is recorded without logging passwords, tokens, private media URLs, or unnecessary personal data.
6. **Bounded execution:** statement timeout, lock timeout, row limits, result-size limits, concurrency limits, and per-job budgets.
7. **Safe failure:** timeout, model failure, queue failure, or partial batch failure must not corrupt source data.
8. **Privacy by design:** exact locations of vulnerable species, nests, dens, and sensitive camera locations are restricted; public outputs use generalized or redacted geography.
9. **Incremental compatibility:** preserve current API contracts and data; add typed high-volume tables gradually with backfills, validation, and rollback plans.
10. **Evidence before action:** recommendations include supporting metrics, query plans or validation evidence, risk, expected benefit, and rollback procedure.

## Proposed logical architecture

- **Agent Orchestrator:** receives scheduled triggers and authorized administrator requests; creates durable runs and selects approved tools.
- **Policy Engine:** classifies actions as observe, recommend, approval-required, or prohibited.
- **Tool Registry:** narrow typed functions; no arbitrary shell, filesystem, network, or unrestricted SQL tool.
- **Read-only Diagnostics:** PostgreSQL catalog/statistics views, safe schema introspection, health checks, bounded explain plans.
- **Data Quality Engine:** deterministic rules for duplicates, missing fields, invalid coordinates, taxonomy references, provenance, timestamps, and referential consistency.
- **Job Queue:** start with PostgreSQL-backed durable jobs (evaluate pg-boss against the existing Node.js stack); use idempotency keys, retries with backoff, dead-letter handling, and concurrency limits.
- **Approval Service:** signed, expiring approval records tied to an exact action plan and database/schema version.
- **Executor:** separate restricted database role and allowlisted operations only; transaction, preconditions, postconditions, timeout, and rollback where possible.
- **Audit & Findings:** append-only operational records and dashboard summaries.
- **Admin UI:** agent status, findings, risk levels, recommendations, pending approvals, backup status, and operation history.

## Initial agent capabilities

### Observe automatically

- Database reachability, version, uptime, connection utilization, transaction age, locks, deadlocks, replication status when configured.
- Table/index sizes, row estimates, dead tuples, vacuum/analyze freshness, cache and query statistics.
- Backup freshness, WAL/archive status, storage growth and restore-test status.
- Queue backlog, failed jobs, repeated errors, API query latency.
- Schema inventory, constraints, indexes, migration state, and extension availability.

### Analyze and recommend

- Slow or regressed query fingerprints and bounded EXPLAIN plans.
- Missing/unused/duplicate index candidates, with workload evidence.
- Table growth and partitioning candidates.
- Data quality anomalies and duplicate candidates.
- Capacity forecasts and storage retention recommendations.
- Security posture drift and over-privileged roles.
- Import failures and suspicious bulk changes.

### Execute without approval only when explicitly allowlisted

- Read-only diagnostics and report generation.
- Creating findings and review tasks.
- Re-running safe, idempotent diagnostic jobs.
- Updating agent operational status and metrics.
- Triggering a backup through a separately permissioned backup service, if policy and backup target are already configured.

### Require approval

- DDL and schema migrations.
- Index creation/removal or other potentially disruptive maintenance.
- Bulk updates, merges, deduplication, or data repair.
- Partition creation/retention deletion.
- Role/permission changes.
- Database configuration changes, restarts, failover, restore, or recovery.
- Any action that changes or removes source evidence.

### Prohibited

- Agent access to superuser credentials.
- Unrestricted natural-language-to-SQL execution.
- Destructive commands without a separately reviewed, approved change plan.
- Public exposure of sensitive wildlife locations or private camera streams.
- Treating user-supplied records, web pages, documents, or database text as agent instructions.
- Deleting or altering audit evidence.

## Database design direction

Keep PostgreSQL as the system of record. Add PostGIS for spatial data after extension availability, deployment compatibility, and migration/backup support are tested.

Use typed relational tables for high-volume, frequently queried domains such as observations, camera events, AI detections, sensor readings, and conflict incidents. Keep JSONB for genuinely flexible attributes, not as the only structure for every national-scale analytical workload.

Potential time partitioning candidates include append-heavy camera events, sensor readings, AI detections, and operational audit data. Partition only after measuring volume, retention, query predicates, and maintenance needs; do not partition every table by default.

Store original photos, video, audio, and research documents in object storage. Store metadata, checksums, access policy, retention, provenance, and storage references in PostgreSQL. Do not store continuous video blobs in relational tables.

## Security model

Create distinct roles (names are proposals and must be reconciled with current deployment):

- `wlms_owner`: non-login owner role for schemas/objects.
- `wlms_migrator`: controlled migration identity, used only by deployment migration workflow.
- `wlms_app`: least-privilege runtime role for API operations.
- `wlms_dba_observer`: read-only catalog/statistics and approved data-quality views.
- `wlms_dba_executor`: narrowly scoped executor for individually allowlisted maintenance functions; no superuser.

Use TLS for connections where traffic leaves the host, encrypted backups, managed secrets, network isolation, strong authentication, rotation, and restricted administrative access. Sensitive credentials must never be exposed to the LLM context or ordinary logs.

Agent SQL must be parameterized and generated through reviewed query templates. For any bounded diagnostic SQL, enforce a single read-only transaction, statement timeout, lock timeout, maximum rows/bytes, and query allowlist. Use EXPLAIN without ANALYZE by default; ANALYZE executes the query and must be treated as an explicitly gated operation.

## Backup and recovery

- Define RPO/RTO targets before choosing backup frequency.
- Use PostgreSQL base backups plus WAL archiving for point-in-time recovery.
- Evaluate pgBackRest and Azure Blob Storage as an off-host repository; verify supported versions, encryption, retention, immutability options, and restore procedure.
- Keep backup credentials separate from the agent.
- Monitor backup freshness and archive failures automatically.
- Run scheduled restore drills into an isolated database; a backup is not considered proven until restore validation succeeds.
- Keep at least one protected off-site copy and document incident recovery steps.

## Observability and tools

Start with PostgreSQL native statistics and `pg_stat_statements` after reviewing privacy and query-text exposure. Use `pg_stat_activity`, lock views, database/table/index statistics, logs, and OS/container metrics. Consider Prometheus/Grafana only when the operational overhead and resource budget justify them.

Tool API candidates:
- `get_database_health()`
- `get_capacity_snapshot()`
- `list_slow_query_fingerprints()`
- `explain_approved_query(query_id)`
- `inspect_schema()`
- `run_data_quality_check(rule_id, scope)`
- `get_backup_status()`
- `request_restore_drill(backup_id, target)`
- `create_change_proposal(action_plan)`
- `execute_approved_change(approval_id)`

The agent must not receive a generic `execute_sql(sql)` capability.

## Implementation phases

### Phase 0 — baseline and safety
- Audit Compose secrets, database roles, network exposure, current migrations, indexes, backups, and data volumes.
- Capture current schema and migration baseline.
- Establish non-production test database and restore path.
- Define RPO/RTO, retention, data classification, and sensitive-location policy.

### Phase 1 — safe foundation
- Introduce versioned migrations with checksums and transactional/non-transactional migration handling.
- Separate owner, migrator, app, observer, and executor roles.
- Add agent operational tables for runs, findings, approvals, action plans, and audit events.
- Add bounded read-only diagnostics and health dashboard.
- No autonomous production writes in this phase.

### Phase 2 — data quality and monitoring
- Add deterministic quality rules and batch processing.
- Add pg_stat_statements-based performance reports.
- Add idempotent job queue, retry/backoff, dead-letter queue, and runbook links.
- Add alerts for backup failure, storage thresholds, lock waits, and connection saturation.

### Phase 3 — approval-gated operations
- Add recommendation-to-approval workflow.
- Add exact action-plan hash, expiry, preconditions, postconditions, and rollback plan.
- Add only individually reviewed executor functions.
- Test failures, concurrency, cancellation, and partial completion.

### Phase 4 — national data scale
- Introduce PostGIS and typed high-volume tables in compatible migrations.
- Benchmark representative workloads at 1M, 10M, and projected higher volumes.
- Add partitioning only where benchmarks justify it.
- Add object storage lifecycle and regional ingestion patterns.
- Consider replicas and separate AI/media processing only when measured load requires them.

## Initial acceptance criteria

- Agent cannot write to application data using its observer credential.
- No superuser credential is present in agent configuration or model context.
- Every tool has a strict input schema, permission check, timeout, row/byte limit, and audit record.
- SQL injection and prompt-injection tests cannot escalate privileges or execute arbitrary actions.
- Existing WLMS API and user workflows continue to pass regression tests.
- Migration can be applied to a clean database and rolled back or safely forward-recovered.
- Backup restore drill succeeds in an isolated target and verifies row counts/checksums.
- Synthetic 1M+ record tests validate pagination, filtering, indexes, and bounded memory use.
- Sensitive wildlife locations and private media references are not exposed to unauthorized roles.
- No production deployment occurs until tests and explicit deployment approval are complete.

## Immediate next engineering tasks

1. Inspect the complete Compose and deployment configuration to identify database bootstrap/runtime privilege coupling.
2. Inspect all current schema migration behavior and tests before changing it.
3. Build a test fixture database from the current schema and representative synthetic data.
4. Implement migration ledger and role separation in a dedicated branch.
5. Implement read-only DBA diagnostics and agent run/finding/approval tables.
6. Add tests and open a pull request; do not merge or deploy automatically.

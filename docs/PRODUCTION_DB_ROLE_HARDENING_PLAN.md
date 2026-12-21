# Production database role hardening plan

**Status:** prepared from read-only evidence; no production role, grant, schema, credential, or data changes have been made.

## Verified production finding

Read-only inspection after deployment run #1027 found:

- The healthy API connects as PostgreSQL role `wildlife`.
- `wildlife` has `SUPERUSER`, `CREATEDB`, `CREATEROLE`, and `BYPASSRLS` enabled.
- That role owns all 33 public base tables and has table privileges including `DELETE` and `TRUNCATE`.
- `wlms_speciesnet_worker` has none of those four elevated role flags.
- At the audited production SHA, the API calls `migrate()` during startup. That function executes `schema.sql`, `location-schema.sql`, administrative seed writes, and location backfills.
- The inspected public schema has no migration-version ledger.
- The pre-deploy SQL dump for SHA `ddd07bda06df4c40091778e936f33ae288f50a95` passed `gzip -t`. No production restore has been performed.

The audited production arrangement makes application availability depend on privileged DDL at every API startup. Replacing the API password/user alone is unsafe and could put the API into a restart loop. Candidate source changes now add a one-shot migration command and guarded pre-deploy invocation; those changes are not deployed or verified yet, and still fall back to the current database-owner credential until a separate migrator identity is provisioned.

## Target role boundaries

| Identity | Purpose | Target access |
|---|---|---|
| Schema owner | Owns application objects; not used by services | Non-login owner where practical; no application connection |
| Migrator | One-shot schema/data migrations during a guarded deployment | Login only for the migration job; only required DDL and migration data access; not exposed to API/web containers |
| Application runtime | Normal API requests | `CONNECT`, schema `USAGE`, narrowly inventoried table DML, required sequence usage, and `EXECUTE` on explicitly listed functions; no superuser, database/role creation, RLS bypass, DDL, `TRUNCATE`, or broad ownership |
| SpeciesNet worker | Claim and complete bounded AI jobs and read authorized media | Keep its current separate non-superuser identity; preserve only the job procedure/table and media permissions it requires |
| Database observer | Health and read-only diagnostics | Dedicated read-only grants with statement/time limits; no mutation |
| Approved executor | Future fixed, reviewed DBA operations | Separate identity and approval/audit gate; do not enable until fixed operations and postconditions exist |
| Backup operator | Dump and recovery operations | Separate reviewed operational permissions; verify a least-privilege approach against real dump/restore behavior |

`wildlife` currently combines application runtime and schema ownership/bootstrap authority. The first rollout should remove those powers from the API process while preserving a controlled migration route. A later owner/migrator separation can reduce the remaining deployment credential's authority after existing object ownership and Postgres dump/restore requirements are understood.

## Work sequence

### 1. Inventory the application contract

Build an allowlist from actual API SQL, prepared statements, triggers, and functions. For every public table/sequence/function record read/insert/update/delete usage, tenant/site checks, and whether an API operation legitimately needs deletion. Include SpeciesNet's stored procedure and DBA diagnostics separately. Do not grant all-table DML or `TRUNCATE` for convenience. Check whether database-level RLS exists and how `current_user` changes will affect it.

### 2. Remove migrations from normal API startup

- Extract the current `migrate()` path into an explicit one-shot command/service.
- Keep the API process read-only with respect to schema DDL; API startup should validate connectivity/schema readiness and fail with a clear version mismatch.
- Introduce ordered, versioned migrations with an advisory lock and an immutable migration ledger. Document how the current existing schema receives a reviewed baseline marker without replaying destructive or duplicate operations.
- Preserve current data, functions, location seeding/backfills, and restart behavior. Make schema ownership and migration grants explicit.
- Change the deployment helper to run the migration only after a validated pre-update dump and before updating API/web; stop safely on failure and report the backup path. Do not automatically restore production.

### 3. Prove the role split off production

- Restore a current production dump into an isolated disposable PostgreSQL instance; do not point tests at production.
- Apply the baseline and upgrade path; compare table counts, schema objects, key constraints, and privacy-sensitive access paths before and after.
- Create a candidate runtime login with explicit grants. Assert it cannot create/drop objects, truncate, create roles/databases, bypass RLS, or read unrelated sensitive tables.
- Run the full API workflow and SpeciesNet worker against that restored database. Include login/session, report/media, review, notification, camera, agent, health, retry/idempotency, and ordinary read/write operations.
- Exercise rollback of the application image and migration failure behavior. Verify the dump can be restored in isolation and record recovery evidence.

### 4. Prepare and review production cutover

Produce a concrete change list containing SQL, exact table/function/sequence grants, new secret names, Compose changes, migration command, expected lock/downtime, health checks, rollback steps, and post-cutover verification queries. A separately logged production role/credential change is required because it changes sensitive permissions and failure/recovery behavior. Do not include credentials in tickets, logs, or documentation.

### 5. Verify after approved cutover

Confirm the API's `current_user` is the new runtime role, all elevated flags are false, only the expected grants exist, API/worker/DB health is good, and report/media/review workflows work. Recheck the role from inside the API process. Keep the prior credential disabled or retained only according to the reviewed rollback window; do not rotate/delete it until rollback and backup procedures are confirmed.

## Acceptance gates

- [ ] API never executes schema DDL or data backfills as part of ordinary startup.
- [ ] Migration version ledger and upgrade path are exercised on fresh and restored databases.
- [ ] Candidate runtime role has no elevated role flags, no DDL/ownership, no `TRUNCATE`, and no unneeded delete/function access.
- [ ] API and SpeciesNet worker workflows pass against the isolated restore with their separate identities.
- [ ] Isolation tests prove private media, site-scoped records, and DBA-only data remain protected.
- [ ] Backup restore and application rollback are rehearsed; no production restore was attempted.
- [ ] Production cutover script and rollback are reviewed, with expected outage and exact grants documented.
- [ ] Post-cutover role/grant and functional checks pass without exposing secrets or sensitive wildlife locations.

## Current limitations

This is a design and evidence document, not an approved live change. Exact runtime grants have not yet been compiled from every endpoint/query; observer/control production role state is not fully inventoried; migration/restore behavior is not yet rehearsed; and the production backup has only passed gzip integrity. No claim of least-privilege operation or recovery readiness is made.

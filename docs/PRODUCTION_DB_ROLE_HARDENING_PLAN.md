# Production database role hardening plan

**Status:** prepared from read-only evidence; no production role, grant, schema, credential, or data changes have been made.

## Verified production finding

Read-only inspection before deployment run #1030 found:

- The healthy API connects as PostgreSQL role `wildlife`.
- `wildlife` has `SUPERUSER`, `CREATEDB`, `CREATEROLE`, and `BYPASSRLS` enabled.
- That role owns all 33 public base tables and has table privileges including `DELETE` and `TRUNCATE`.
- `wlms_speciesnet_worker` has none of those four elevated role flags.
- At the audited production SHA, the API calls `migrate()` during startup. That function executes `schema.sql`, `location-schema.sql`, administrative seed writes, and location backfills.
- The inspected public schema has no migration-version ledger.
- The pre-deploy SQL dump passed `gzip -t`. No production restore has been performed.

The audited production arrangement made application availability depend on privileged DDL at every API startup. PR #58 separated the one-shot migration command from the API startup and deployed main SHA `3c3eedbe25f6e63b88a85af2b717d87af5274f52`; CI and isolated PostgreSQL migration tests passed. The deployment helper now runs the migrator after a validated backup. The API still uses the current `wildlife` credential by default, so runtime least-privilege is not yet active.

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

## Runtime table allowlist now prepared in source

`server/sql/app-runtime-role-provisioning.sql` creates a non-login group and grants only the API operations inventoried from `server/src`. `server/sql/app-runtime-role-assertions.sql` checks role attributes, ownership, exact table privileges, sequence access, and denial of the DBA decision function. Compose can select `WLMS_APP_DB_USER` and `WLMS_APP_DB_PASSWORD`; without those values it preserves the existing production configuration.

The current table allowlist is:

| Table(s) | Runtime privileges |
|---|---|
| `app_users` | SELECT, INSERT, UPDATE |
| `app_records`, `camera_connections` | SELECT, INSERT, UPDATE, DELETE |
| `media_assets`, `push_subscriptions`, `camera_control_tunnels` | SELECT, INSERT, DELETE |
| `camera_publish_credentials`, `audit_events` | SELECT, INSERT |
| `agent_task_handoffs`, `wildlife_ai_reviews` | INSERT |
| `camera_event_webhook_credentials`, `public_notices`, `password_reset_tokens`, `email_verification_tokens`, `notification_deliveries`, `alert_subscriptions`, `engineering_tasks`, `agent_tasks`, `wildlife_ai_jobs`, `app_call_sessions` | Exact SELECT/INSERT/UPDATE operations are enumerated in provisioning SQL |
| `whatsapp_agent_settings` | SELECT, UPDATE |
| `agent_task_events` | SELECT, INSERT |
| `wlms_provinces`, `wlms_districts`, `wlms_local_levels` | SELECT |
| `wlms_wards` | SELECT, UPDATE |
| `wlms_locations` | SELECT, INSERT, UPDATE |

Only `USAGE` is granted on `agent_task_events_id_seq` and `agent_task_handoffs_id_seq`. The runtime group receives no privileges on DBA or automation tables, no `TRUNCATE`, no schema `CREATE`, no object ownership, and no DBA approval-function execution. This is a global table/column privilege boundary; it does not provide site-level row security. API authorization still enforces site scope, and database-level RLS has not been proven.

The staging workflow now provisions and asserts this group, exercises an application-role DML transaction and sequence access, and verifies that DDL, `TRUNCATE`, DBA-table reads, and DBA-decision sequence access fail. These checks are pending CI for the current change.

## Work sequence

### 1. Inventory the application contract — source inventory prepared

The source allowlist above is compiled from API SQL and route handlers. The worker's separate database identity remains separately provisioned. Confirm this inventory against the full API integration suite and an isolated restore before cutover. Do not grant all-table DML or `TRUNCATE` for convenience. Check whether database-level RLS exists and how `current_user` changes will affect it.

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

The runtime group and staging assertions are source changes only until their CI run passes. No production runtime login has been created or configured. Observer/control production role state is not fully inventoried; production restore behavior is not rehearsed; and the production backup has only passed gzip integrity. No claim of least-privilege operation or recovery readiness is made.

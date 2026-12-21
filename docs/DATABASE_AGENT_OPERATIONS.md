# Database Management Agent operations

## Current implementation

Main includes dedicated observer/control pool construction in server/src/dba-observer.js, fixed-catalogue diagnostics, a deterministic Nepali/English intent router, bounded data-quality scans, master-species read-only search/summary, durable agent tasks and durable approval records. server/src/wlms-agent-adapters.js explicitly limits the observer to summaries and returns executionEnabled=false for approval records. No arbitrary AI-generated SQL or shell execution is exposed by the adapter.

Some diagnostic functions require separately configured database roles. Source code rejecting reuse of the runtime/migrator identity is not proof that production roles and grants are correctly provisioned. The current CI backend test job does not provide PostgreSQL. PR #40's isolated PostgreSQL staging workflow #179 passed a disposable backup/restore and role/approval gates; that proves the staging path only.

## Production read-only role audit (2026-12-21)

After deployment run #1027, the API was observed healthy and connected as PostgreSQL role `wildlife`. That role has `SUPERUSER`, `CREATEDB`, `CREATEROLE`, and `BYPASSRLS`; it owns all 33 public base tables and has table privileges including `DELETE` and `TRUNCATE`. The `wlms_speciesnet_worker` role has none of those four elevated flags. A deployment backup created for SHA `ddd07bda06df4c40091778e936f33ae288f50a95` passed `gzip -t`; this verifies compressed-file integrity only, not restore or media recovery.

This is a confirmed production security risk. It was discovered through read-only queries. No grant, role, schema, application credential, or production data was changed. At the audited production SHA, API startup executes table/index/constraint SQL, seeds, and location backfills. The current candidate source change introduces a one-shot migration command and updates guarded deployment to run it before API/web; it has not yet been deployed or verified in CI. The candidate still uses the existing database-owner credential unless a dedicated migrator credential is configured. No migration-version ledger was found in the inspected production schema. The production role cutover must follow `docs/PRODUCTION_DB_ROLE_HARDENING_PLAN.md` and requires an isolated restore rehearsal before any live role change.

## Operational boundary

Permitted current behavior: health/data-quality/master-data summaries, task/audit reporting and preparation of an approval record.

Not accepted as complete: time-series growth/slow-query monitoring, persisted scan history for every diagnostic, migration state verification on the live DB, an approved fixed-operation executor with proven postconditions, least-privilege API runtime access, off-host backup verification, or a recovery drill.

## Safe operating procedure

1. Use a staging/isolated PostgreSQL copy to test role grants and migration behavior. Do not test role changes in production.
2. Run diagnostics using a dedicated read-only observer with bounded timeouts and aggregate/sampled outputs.
3. Keep exact coordinates, reporter data, media and camera credentials out of broad DBA outputs.
4. For any future mutation, bind approval to a fixed reviewed operation and parameter hash, expire it, separate requester and approver, revalidate at execution, record audit, and verify postconditions.
5. Backups: verify identity, size, checksum and format; restore only into an isolated target; retain restore evidence and RPO/RTO. A successful pg_dump is not a restore test.
6. Never reset or drop production data, delete records/media, or run cleanup without explicit authorization and a tested recovery plan.

## Acceptance evidence still required

Clean-install and upgrade tests with PostgreSQL, bounded diagnostics against staging, a rehearsed isolated restore, explicit runtime/migrator/observer grant reports, an approved fixed-operation executor, data-quality report in Nepali and English, and a reviewed audit trail. Production API privilege elevation is now confirmed as above; remediation is not deployed.

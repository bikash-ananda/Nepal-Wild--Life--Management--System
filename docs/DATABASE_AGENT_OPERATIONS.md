# Database Management Agent operations

## Current implementation

Main includes dedicated observer/control pool construction in server/src/dba-observer.js, fixed-catalogue diagnostics, a deterministic Nepali/English intent router, bounded data-quality scans, master-species read-only search/summary, durable agent tasks and durable approval records. server/src/wlms-agent-adapters.js explicitly limits the observer to summaries and returns executionEnabled=false for approval records. No arbitrary AI-generated SQL or shell execution is exposed by the adapter.

Some diagnostic functions require separately configured database roles. Source code rejecting reuse of the runtime/migrator identity is not proof that production roles and grants are correctly provisioned. The current CI backend test job does not provide PostgreSQL. No production scan or restore drill was run in this audit. PR #40's isolated PostgreSQL staging workflow #179 did pass a disposable backup/restore and role/approval gates. This proves the staging test path only; live production grants, backup integrity and recovery remain unverified.

## Operational boundary

Permitted current behavior: health/data-quality/master-data summaries, task/audit reporting and preparation of an approval record.

Not accepted as complete: time-series growth/slow-query monitoring, persisted scan history for every diagnostic, migration state verification on the live DB, an approved fixed-operation executor with proven postconditions, off-host backup verification, or a recovery drill.

## Safe operating procedure

1. Use a staging/isolated PostgreSQL copy to test role grants and migration behavior.
2. Run diagnostics using a dedicated read-only observer with bounded timeouts and aggregate/sampled outputs.
3. Keep exact coordinates, reporter data, media and camera credentials out of broad DBA outputs.
4. For any future mutation, bind approval to a fixed reviewed operation and parameter hash, expire it, separate requester and approver, revalidate at execution, record audit, and verify postconditions.
5. Backups: verify identity, size, checksum and format; restore only into an isolated target; retain restore evidence and RPO/RTO. A successful pg_dump is not a restore test.
6. Never reset or drop production data, delete records/media, or run cleanup without explicit authorization and a tested recovery plan.

## Acceptance evidence still required

Production role/grant report, clean-install and upgrade tests with PostgreSQL, bounded diagnostics against staging, backup integrity result, isolated restore log, data-quality report in Nepali and English, and a reviewed audit trail. There is no production database evidence in this audit.

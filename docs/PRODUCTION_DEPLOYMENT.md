# WLMS production deployment and verification

## Deployment contract

Main uses .github/workflows/wlms-ci.yml and infra/deploy/azure-wlms-deploy.sh. The workflow tests the exact main commit before invoking the guarded deployment helper. The helper checks the fixed checkout/approved origin, Compose configuration and required running services; creates a pre-update PostgreSQL dump; deploys; runs health checks; and emits DEPLOYED_SHA. Azure-specific Compose overrides and secrets are not in the tracked tree and must remain private.

## Latest verified release

- Main/deployed application SHA: `ddd07bda06df4c40091778e936f33ae288f50a95` (PR #57; main workflow run #1027, 2026-12-21).
- Frontend build/tests/lint, backend tests, AI policy and isolated PostgreSQL staging checks passed; Azure deployment reported the exact SHA and `Deployment verified`.
- Read-only follow-up confirmed API/database health and a running SpeciesNet worker with zero restarts. No post-deployment mobile photo was observed.
- A deployment dump for this SHA passed `gzip -t`. This is not a restore test.

### Previous verified release (historical)

- GitHub Actions [run #837](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/actions/runs/50514237310)
- Main/deployed application SHA: 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62
- Frontend build/tests/lint, backend tests, wildlife AI contract tests, SpeciesNet policy tests, deployment-scope checks, and Azure deployment all succeeded.
- The deploy job verified the exact commit and completed successfully.

This release includes the bounded agent-operation changes. It does not establish field acceptance, camera event ingestion, external provider delivery, or data recovery.

## Agent PR validation

PR #45 was merged to main. Its branch checks passed in [CI run #835](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/actions/runs/50513807296) and [isolated PostgreSQL gate #206](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/actions/runs/50513807283). Main push [run #837](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/actions/runs/50514237310) then deployed exact application SHA 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62 successfully.

## Production audit limits and follow-up

The 2026-12-21 read-only follow-up confirmed that the API connects as PostgreSQL role `wildlife`, which has `SUPERUSER`, `CREATEDB`, `CREATEROLE`, and `BYPASSRLS`; it owns all 33 public base tables. The SpeciesNet worker identity has none of those flags. The API currently runs schema SQL, seeds, and backfills during process startup. Do not swap API credentials or change live grants directly: first remove schema migration from normal API startup and rehearse an explicit runtime-role cutover on an isolated restore. See `docs/PRODUCTION_DB_ROLE_HARDENING_PLAN.md`. No production role or data was changed during this audit.

The current candidate source adds a one-shot migration service that the guarded deploy helper will run before API/web updates. This change is not yet CI-verified or deployed and still uses the existing database-owner credential by default; it does not complete runtime least-privilege remediation.

Operator-provided read-only output on 2026-12-19 showed the API and PostgreSQL ready, web/API/MediaMTX/DB containers running, zero MediaMTX paths, zero WLMS camera connection profiles, webhook credentials, and CameraEvent records, and 15 recent private JPEG assets. A host service `camera-publisher@front.service` was observed with an FFmpeg publisher process; that alone does not prove a stream reached MediaMTX or entered WLMS. No production database restore, camera event workflow, phone delivery, or real-device acceptance was performed.

Collect only read-only service health, resource totals, migration version, backup age/size/checksum and sanitized error counts. Never print environment variables, passwords, tokens, camera URLs/credentials, report details or precise coordinates. Do not run database migrations or cleanup as part of inventory.

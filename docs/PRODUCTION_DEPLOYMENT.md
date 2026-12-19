# WLMS production deployment and verification

## Deployment contract

Main uses .github/workflows/wlms-ci.yml and infra/deploy/azure-wlms-deploy.sh. The workflow tests the exact main commit before invoking the guarded deployment helper. The helper checks the fixed checkout/approved origin, Compose configuration and required running services; creates a pre-update PostgreSQL dump; deploys; runs health checks; and emits DEPLOYED_SHA. Azure-specific Compose overrides and secrets are not in the tracked tree and must remain private.

## Latest verified release

- GitHub Actions run #831: https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/actions/runs/50511061622
- Main/deployed SHA: `7de7bf99181c267f5fc91f1b96eef128059722e4`
- Frontend build/tests/lint, backend tests, wildlife AI contract tests, SpeciesNet policy tests, and Azure deployment all succeeded.
- The deployment workflow ran its exact-SHA helper and reported successful API, web and configured-domain health checks.

This verifies the named release and those health checks; it does not prove field acceptance, camera event ingestion, or data recovery. The production application remains at this SHA until PR #45 passes merge and deployment verification.

## Agent PR validation

PR #45 head `f6ecb76856d34a2b8e6ba6dbd53d796b1bd99cd0` passed [CI run #835](${run}) and [isolated PostgreSQL gate #206](${stage}). These are branch checks only; they do not change the deployed SHA.

## Production audit limits and follow-up

Operator-provided read-only output on 2026-12-19 showed the API and PostgreSQL ready, web/API/MediaMTX/DB containers running, zero MediaMTX paths, zero WLMS camera connection profiles, webhook credentials, and CameraEvent records, and 15 recent private JPEG assets. A host service `camera-publisher@front.service` was observed with an FFmpeg publisher process; that alone does not prove a stream reached MediaMTX or entered WLMS. No production database restore, camera event workflow, phone delivery, or real-device acceptance was performed.

Collect only read-only service health, resource totals, migration version, backup age/size/checksum and sanitized error counts. Never print environment variables, passwords, tokens, camera URLs/credentials, report details or precise coordinates. Do not run database migrations or cleanup as part of inventory.

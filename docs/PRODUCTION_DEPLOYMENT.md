# WLMS production deployment and verification

## Deployment contract

Main uses .github/workflows/wlms-ci.yml and infra/deploy/azure-wlms-deploy.sh. The workflow tests the exact main commit before invoking the guarded deployment helper. The helper checks the fixed checkout/approved origin, Compose configuration and required running services; creates a pre-update PostgreSQL dump; deploys; runs health checks; and emits DEPLOYED_SHA. Azure-specific Compose overrides and secrets are not in the tracked tree and must remain private.

## Latest verified release

- GitHub Actions run #797: https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/actions/runs/50492829275
- Main/deployed SHA: c390d18493e93ccf82e3437460e4b6ff0e52bb69
- All five run jobs succeeded, including Azure deployment.
- Deploy log reports web/API containers running, helper health verification, and a pre-update DB dump at /var/backups/wlms/deploy/postgres-20261219T132621Z-c390d18493e9.sql.gz.

This is release evidence for the named SHA only, not full production inventory or data-recovery proof.

## Production audit limits and follow-up

Direct SSH, PostgreSQL queries, disk/RAM/CPU, Docker volume/image inventory, live TLS/browser probe, exact camera/MediaMTX status and restore test were unavailable in this audit. The public website/API probe through the browsing tool was also inaccessible. The baseline workflow diagnostic logged a Git index permission error because the deployment user cannot read the index. PR #40 removes that status query and stops masking diagnostic failures; verify the revised command in the merge-triggered production workflow before closing the blocker.

Authorized operator follow-up should collect only read-only service health, resource totals, migration version, backup age/size/checksum and sanitized error counts. Never print environment variables, passwords, tokens, camera URLs/credentials, report details or precise coordinates. Do not run database migrations or cleanup as part of inventory.

# WLMS testing and acceptance

## Automated evidence at audit baseline

Workflow run #797 for main c390d18493e93ccf82e3437460e4b6ff0e52bb69 passed as the initial baseline. Later, workflow run #831 deployed main SHA 7de7bf99181c267f5fc91f1b96eef128059722e4; frontend, backend, AI policy and deployment jobs all succeeded.

| Job | Result |
|---|---|
| Frontend build, tests and lint | Pass; 17 root npm tests plus 5 offline-report tests |
| Backend tests | Pass; 140 Node tests |
| Python wildlife AI contracts | Pass; 11 tests |
| SpeciesNet policy/worker contracts | Pass; 17 tests |
| Azure deploy | Pass; exact SHA reported |

Total observed automated tests: 190 pass, 0 fail across the logged test jobs. These are contract/unit tests. No real model weights, camera, farmer phone provider, Android mesh or ESP32 was involved. The backend job does not provide PostgreSQL, so it is not production schema/migration proof.

PR #40 validation at head 80ac3dfabdf69352b5edbfde0dcaec72b45da6e5 also passed CI workflow #798; the Azure deploy job was skipped for the pull request. Separate staging workflow #179 passed schema idempotency, least-privilege/approval checks and a disposable PostgreSQL backup/restore. That isolated restore is not evidence of production restore or media recovery.

The root package defines npm run typecheck, but .github/workflows/wlms-ci.yml does not run it. The existing implementation-status document reports project/dependency type errors; this audit did not reproduce them. Align README Node 24 with CI Node 22 before declaring a supported version.

## Agent integration branch under validation

The current branch adds coverage for plural `attempts` query behavior, a bounded retry limit, separate Project Director routing/handoff, unclassified-request fallback, and site-scoped read-only field-observation completeness. The pull-request workflow must pass before these changes are merged. These tests do not prove provider, camera, Android, ESP32, or production database operation.

## Manual acceptance gate

docs/PILOT_ACCEPTANCE.md has 45 unchecked items and no checked evidence. Its P0 groups are: bootstrap/login, site roles, offline capture, duplicate suppression, private media, human review, camera connection, live view, camera event, restart persistence, backup/restore, and notification.

Record for each test: build/deployed SHA, date/time/timezone, operator, role/site, device/browser/firmware, steps, expected/actual result, API status/audit ID, and evidence location. Never include secrets or public precise wildlife locations.

## Minimum end-to-end scenarios

- Online and offline photo/GPS capture; consent; app close/reopen; upload retry; one observation/media per capture.
- Human review: accept/correct/reject/unknown; original AI output and reviewer provenance remain distinct.
- Unauthorized user/site cannot read the record, media, camera stream, contact or exact location.
- Camera motion/webhook, snapshot, dedupe, AI outage, restart, offline alert and reviewer action.
- Notification: disabled/unconfigured, consent withdrawal, duplicate, retry, provider failure, acknowledgement and escalation.
- DB: clean install/upgrade, role isolation, indexes/constraints, backup checksum and isolated restore.
- Real phones/cameras/ESP32 only when available; mock tests never count as hardware verification.

Do not mark the pilot ready until every P0 acceptance group has an observer and evidence.

# WLMS risk and blocker register

| ID | Priority | Risk/blocker | Evidence and consequence | Required action / gate |
|---|---|---|---|---|
| R1 | P0 | Pilot acceptance not signed off | docs/PILOT_ACCEPTANCE.md has 45 unchecked items and no checked evidence | Run each P0 section with observers, roles, phones, camera and retained evidence |
| R2 | P0 | Production scope only partly inspected | No direct SSH, DB query, Docker resource, disk, TLS, camera or backup restore evidence in this audit | Authorized read-only host/DB inventory; do not print secrets or mutate production |
| R3 | P0 | Image-only policy is not fully enforced server-side | Main UI removed voice capture controls, but functions.js still accepts audio references and offline report storage retains audio fields; AGENTS.md says audio disabled for study | Reject audio for pilot capture at API/schema boundary and add tests; inspect legacy records without deleting |
| R4 | P0 | Camera events dead-end before review | cameras.js stores pending-review CameraEvent and snapshot; no AI/reviewer/observation consumer | Durable event key/dedupe, review transition, observation link and retryable AI handoff |
| R5 | P0 | Production backup evidence is insufficient | Deploy log proves a local compressed pg_dump was created; PR #40 staging workflow #179 passes disposable PostgreSQL backup/restore, but neither verifies the production dump nor media recovery | Verify production dump integrity and restore only into an isolated target; record RPO/RTO and media handling |
| R6 | P0 | Typecheck not gated | package.json defines typecheck, workflow does not run it; implementation status reports errors, not rerun in this audit | Reproduce and fix in focused changes before adding as a required CI gate |
| R7 | P0 | Deployment diagnostic masks a failure | run #797 includes .git/index permission error and 
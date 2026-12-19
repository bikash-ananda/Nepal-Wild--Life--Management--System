# WLMS audit milestone handover

**Updated:** 2026-12-19  
**Production application SHA:** `7de7bf99181c267f5fc91f1b96eef128059722e4` (deployed and health-verified by run #831)  
**Main/runtime relationship:** production is at SHA 7de7bf99181c267f5fc91f1b96eef128059722e4 after workflow #831. The agent integration branch is not merged or deployed yet.  
**Readiness:** This milestone fixes and deploys the image-only pilot policy and Azure deployment diagnostic. WLMS is not yet signed off for field use or national scale.

## Completed and evidenced

- The initial forensic audit used `c390d18493e93ccf82e3437460e4b6ff0e52bb69` as its source baseline and produced the audit, roadmap, feature matrix, architecture, risk, AI, camera, DBA, alert, mesh, IoT, security, deployment, testing and handover documents.
- [PR #40](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/pull/40) merged the audit package and corrected the masked Azure diagnostic.
- [PR #41](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/pull/41) enforced the default-off audio policy for uploads/capture/camera audio, removed camera audio controls, clarified the VoiceBot preview/history, aligned Azure deployment guidance, and updated pilot acceptance requirements.
- [Workflow run #819](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/actions/runs/50499388445) passed frontend build/lint and 22 frontend tests, 144 backend tests, 11 wildlife AI tests, 17 SpeciesNet policy tests, and deployed the exact main SHA. The root deploy helper verified the pre-update dump, fast-forward, API, web and configured domain health.
- [Isolated database staging workflow #198](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/actions/runs/50498999585) passed schema idempotency, least-privilege and disposable backup/restore gates.
- The read-only Azure inventory supplied by the operator showed 473 GB available disk, 6.0 GiB available memory, PostgreSQL accepting connections, API health `ok`, running database/API/web containers, and `WLMS_AUDIO_EVIDENCE_ENABLED` false or unset.
- Two deployment dumps were present before release. Run #819 created and validated a third dump; no older dump was pruned.
- CI now checks production Git ownership without running Git as the SSH account; the root-owned deploy helper validates repository state.

## Remaining gaps and blockers

- `docs/PILOT_ACCEPTANCE.md` has 51 unchecked criteria. No real camera/firmware, farm-phone offline flow, cross-site role denial, production 415/409 endpoint checks, or end-to-end incident response was performed.
- Production database schema/record-quality, role grants, isolated restore, off-host backup and media recovery are not verified. A staging restore does not establish production recovery.
- No configured production species model weights, Nepal-relevant measured model performance or confirmed monkey classifier were verified.
- Telephony, WhatsApp, SMS, ESP32, Android mesh and real field-device flows remain unverified or unavailable.
- The deploy health check reached the configured domain through local Caddy with TLS verification disabled; public DNS and certificate-chain trust were not independently validated.
- Full typecheck remains outside CI; the repository audit records pre-existing type errors and this milestone did not rerun that check.
- The pilot is not signed off and no national-scale readiness claim is supported.

## Agent integration milestone in progress

A feature branch now fixes the agent task-list `attempts` query, adds a maximum of three explicit retries, exposes task lineage and event history in Agent Operations, separates Project Director from the orchestrator, and implements a read-only observation completeness check for referenced records. PR CI and merge/deploy are pending. The agents remain partially integrated where model/provider credentials, camera events, phone providers, Android transport or ESP32 hardware are absent.

## Next milestone

Complete the P0 database integrity and restore review, then execute the pilot acceptance checklist with authorized test accounts, one real camera and field phones. Keep audio and physical deterrents disabled unless the study protocol and safety review explicitly approve them. Record evidence for every acceptance item; do not infer hardware or provider success from CI.

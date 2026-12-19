# WLMS master completion roadmap

**Baseline:** audit of main c390d18493e93ccf82e3437460e4b6ff0e52bb69.  
**Rule:** finish and record each gate before starting unrelated work. Do not merge a scaffold as proof of a capability.

## P0 — operations, safety and pilot stability

1. **Close audit drift and immediate privacy issues.** PR #40 removed the masked Azure checkout diagnostic. The merge-triggered run #803 still stopped before deployment because the production Git checkout cannot resolve HEAD. Read-only `sudo` inspection confirms root sees a clean `main` at c390d18 with only the expected Azure override files; the failure came from running Git as azureuser against root-owned mode-600 index/ref files. CI will inspect ownership only and let the root deploy helper perform its guarded Git checks. The image-only API guard and truthful local-preview wording are implemented on the follow-up branch; run CI, then deploy and verify the 415/409 behavior while keeping audio disabled.
2. **Prove the deployed foundation.** Gather a safe read-only Azure service/resource inventory; compare deployed SHA; run API, frontend, DB connectivity, RBAC/site-boundary and private-media checks using authorized test accounts. Do not inspect or print secrets.
3. **Database integrity/recovery.** Inspect live schema and migration state; verify least-privilege runtime/observer/migrator identities; run bounded data-quality scans; verify backup integrity and restore to an isolated target. Record RPO/RTO. No production reset or destructive cleanup.
4. **Complete the pilot workflow.** Test public/field photo + consent + GPS + offline queue + retry/idempotency + private media + human review on real phones, with a second site/role denial test.
5. **Camera reliability.** Test one identified camera/firmware end-to-end; verify RTSP/live view, Dahua event/webhook, snapshot persistence, restart recovery and offline status. Add durable duplicate suppression and a CameraEvent review transition before field use.

**P0 exit:** every P0 item in docs/PILOT_ACCEPTANCE.md has a named observer and evidence; no privacy or integrity blocker remains; production SHA and health are reverified.

## P1 — verified wildlife evidence and response

1. Connect durable photo analysis to a configured, resource-bounded worker. Preserve original output, model version, uncertainty, and reviewer changes.
2. Measure candidate species models on a documented, licensed Nepal-relevant dataset split by site/camera/date. Publish precision/recall, false positives/negatives, count accuracy, latency and sample size; do not publish an accuracy claim before this.
3. Join camera events to private snapshot storage, AI queue, human review, observation record, audit and consented alert. Handle AI/Internet/camera outages without losing events.
4. Complete site-scoped historical research exports with field dictionary, provenance and repeatable query definitions.

## P2 — consented alerts and response

Verify contact channels, consent, language, rate limits, retry/dedupe, delivery receipts and opt-out. Add provider adapters only after owner accounts/credentials and cost/privacy review. Keep uncertain events clearly labeled. Confirmed AI prediction is never represented as a human-verified incident.

## P3 — field devices

Implement the open IoT proposal only after reviewing it against main, then adapt supported ESP32 firmware and test enrollment, secure telemetry, heartbeat, command acknowledgements and offline-safe defaults with real hardware. Physical actuation remains disabled until protocol and electrical safety acceptance.

Evaluate Android Wi-Fi Direct/nearby transport separately. The Android mesh gate requires real two-device encrypted SOS, then multi-hop/revocation/store-and-forward tests; camera P2P tunnel is not mesh evidence.

## P4 — biodiversity and national scaling

Add reviewed taxonomy master-data governance and source/licence/retrieval metadata, then validated longitudinal analytics. Expand beyond Ward 21 only after multi-site permissions, load, privacy, security, data governance and operational support gates.

## P5 — optimization and handover

Measure performance and service cost, refine observability and retention, verify disaster recovery, complete staff/farmer training and publish operational manuals. National readiness requires multi-location reliability, governance, security and load acceptance; a pilot does not establish national readiness.

## Current blockers

- Production is still at c390d18 because run #803 stopped in the unprivileged diagnostic before calling the root deploy helper. The checkout is clean and root can resolve main; rerun deployment after CI ownership-check changes merge. Direct database/resource inventory and production record checks remain outstanding.
- Real camera, exact firmware, test phones, ESP32, network path and farm acceptance operator are required.
- VAPID, email, telephony, Meta/WhatsApp and SMS provider onboarding is not verified.
- Full data-contract migration and restore/retention decisions require production schema evidence and a rehearsed non-destructive plan.

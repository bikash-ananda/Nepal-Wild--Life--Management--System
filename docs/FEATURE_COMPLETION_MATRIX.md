# WLMS feature completion matrix

**As of production application SHA 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62 (main push run #837, 2026-12-19). PR #45 is merged and its agent-operation changes are included in this release. Initial audit baseline was c390d18493e93ccf82e3437460e4b6ff0e52bb69.**  
“Automated tests pass” is not equivalent to field or production acceptance.

| Capability | Status | Current evidence | Missing acceptance |
|---|---|---|---|
| Premium public experience, local fonts, paper/forest palette | Implemented on main | src/pages/PublicLanding.jsx, src/index.css, local font/contour/grain assets; PR #36 merged; build/lint pass | Manual contrast, reduced-motion, screen-reader and slow-network review |
| Authentication, sessions, roles | Implemented; production workflow passes | server/src/auth.js, server/src/records.js, backend unit suite | Fresh DB, cookie flags, lockout/session invalidation with actual API and DB |
| Site/farm isolation | Implemented in API checks | records.js authorization and tests | Two real accounts/sites, media/API denial evidence in production-like DB |
| Public/field photo reports | Implemented, acceptance incomplete | server/src/functions.js, public.js, media.js; indexedDB queues and idempotency tests | Real phones, offline/restart/retry, actual DB/media state and consent audit |
| Image-only audio policy | Implemented and deployed, endpoint acceptance incomplete | server/src/audio-policy.js and upload/capture/camera guards; audio flag false or unset; CI policy tests pass; live camera audio controls removed | Controlled production 415/409 rejection checks; preserve private legacy audio data; keep flag disabled until protocol/consent approval |
| Nepali/English | Partial | src/lib/translations.js and focused language tests | Authentication and remaining page coverage; fluent Nepali review |
| Camera registration/live view | Implemented, hardware unverified | server/src/cameras.js; camera UI; MediaMTX and deployment configuration | Exact camera/firmware/network test, reconnection, site access, deployed restart |
| Camera event/snapshot | Partial | Dahua listener and authenticated JPEG webhook persist pending-review CameraEvent | Durable event dedupe, event review UI, AI handoff, observation linkage, outage alert |
| General animal detector | Optional, unverified operationally | server/src/ai.js; general-animal capability explicitly returns unverified | Configured provider, real images, latency/precision/recall and degradation test |
| Species identification | Experimental/partial | Optional SpeciesNet job/worker contract and conservative policy tests | Worker/model enabled, weights integrity/license, local dataset evaluation, expert review |
| Human verification | Partial workflow | VerificationSample/review records and user actions | Full camera-event lifecycle, audit sample, reviewer usability and corrected-label provenance |
| Master biodiversity data | Partial/read-only | server/src/master-data.js and static src/data/speciesLibrary.js | Admin curation, taxonomy/synonym synchronization, licence/retrieval/review fields |
| Conflict risk forecast | Not validated | conflict summary adapters/UI exist | Sufficient reliable history, transparent calibrated method, held-out/site-stratified validation |
| Farmer alerts | Partial | in-app site alerts; browser push outbox; pending subscriptions and safe match preview | Contact verification, configured VAPID/provider, recorded delivery, retry/escalation, real recipients |
| Call bot / WhatsApp / SMS | Not connected | VoiceBot is local speech preview; WhatsApp panel is settings-only and delivery locked | Provider onboarding, consent/verification, callback, actual delivery and escalation tests |
| Database Management Agent | Partial, mostly read-only | observer/quality/master-data routes and scoped agent adapter | Production role provisioning, DB-backed test, health history, backup integrity/restore, safe executor gates |
| Agent orchestration | Implemented bounded operations; integrations remain partial | PR #45 merged and deployed: fixes the attempts SQL mismatch; caps retries at 3; adds admin retry, task lineage/audit UI, separate evidence-gated Project Director, and read-only observation completeness checks. Main run #837 deployed exact SHA 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62 | CI #835 and isolated PostgreSQL gate #206 passed; no production task workflow/provider/hardware acceptance is claimed |
| IoT / ESP32 | Inventory only on main | generic device entities/pages and metadata-only agent adapter | Device enrollment API/firmware, secure telemetry, heartbeat, real ESP32 tests |
| Android offline mesh | Not implemented on main | no native Wi-Fi Direct bridge in main; PR #31 branch is not accepted evidence | Enrolled Android devices, encrypted SOS, ACK/retry, two-device and multi-hop real-device tests |
| Analytics/maps/research exports | Partial | pages and source-backed research content exist | Reproducible validated data, sensitive-location privacy and export review |
| Backups/recovery | Deployment dump integrity verified; recovery unverified | Run #819 created and validated a compressed dump; two prior dumps plus the new dump total three; isolated staging restore gate #198 passed | Production restore in isolation, media backup, off-host retention, RPO/RTO |
| CI/deploy | Verified for deployed release 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62 | Main run #837 passed frontend build/tests/lint, backend tests, wildlife AI contracts, SpeciesNet policy tests and deployment checks; Azure deploy job verified the exact SHA | Typecheck/DB integration gates, rollback rehearsal and production acceptance |

## Required status vocabulary

- **Implemented:** code path exists.
- **Automated tests pass:** CI verifies a bounded contract.
- **Production verified:** exact deployed environment and workflow has evidence.
- **Hardware/provider verified:** real device/provider flow has evidence.
- **Not verified / blocked:** acceptance evidence or dependency is absent.

Do not derive a completion percentage from routes, files, commits or agent registry entries.

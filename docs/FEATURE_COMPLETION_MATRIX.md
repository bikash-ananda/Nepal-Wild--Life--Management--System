# WLMS feature completion matrix

**As of production application SHA ddd07bda06df4c40091778e936f33ae288f50a95 (main push run #1027, 2026-12-21). PR #57 is merged and its mobile capture changes are included.**
“Automated tests pass” is not equivalent to field or production acceptance.

| Capability | Status | Current evidence | Missing acceptance |
|---|---|---|---|
| Premium public experience, local fonts, paper/forest palette | Implemented on main | src/pages/PublicLanding.jsx, src/index.css, local font/contour/grain assets; PR #36 merged; build/lint pass | Manual contrast, reduced-motion, screen-reader and slow-network review |
| Authentication, sessions, roles | Implemented; production workflow passes | server/src/auth.js, server/src/records.js, backend unit suite | Fresh DB, cookie flags, lockout/session invalidation with actual API and DB |
| Database runtime privilege isolation | Critical production risk confirmed; code mitigation pending verification | Read-only live audit: deployed API connects as `wildlife` with SUPERUSER/CREATEDB/CREATEROLE/BYPASSRLS; all 33 public base tables are owned by that role. Candidate source adds a one-shot migration path but is not yet deployed or CI-verified and still uses the owner credential by default. | Verify one-shot migrations/deployment; then add explicit restricted runtime grants and rehearse cutover/rollback on an isolated restore; approved production change |
| Site/farm isolation | Implemented in API checks | records.js authorization and tests | Two real accounts/sites, media/API denial evidence in production-like DB |
| Public/field photo reports | Implemented and deployed; acceptance incomplete | PR #57; shared foreground GPS manager, GPS-optional reports, separate photo/GPS timestamps and provenance; 28 frontend and 183 backend tests; deployment run #1027 verified exact SHA and API/DB health. Read-only DB aggregate: 20 pre-deployment mobile reports had photo references; old rows lack `location_status`. | New post-deployment report, real phone GPS/camera permissions, offline/restart/retry, private-media access and reviewer workflow |
| Image-only audio policy | Implemented and deployed, endpoint acceptance incomplete | server/src/audio-policy.js and upload/capture/camera guards; audio flag false or unset; CI policy tests pass; live camera audio controls removed | Controlled production 415/409 rejection checks; preserve private legacy audio data; keep flag disabled until protocol/consent approval |
| Nepali/English | Partial | src/lib/translations.js and focused language tests | Authentication and remaining page coverage; fluent Nepali review |
| Camera registration/live view | Implemented, hardware unverified | server/src/cameras.js; camera UI; MediaMTX and deployment configuration | Exact camera/firmware/network test, reconnection, site access, deployed restart |
| Camera event/snapshot | Partial | Dahua listener and authenticated JPEG webhook persist pending-review CameraEvent | Durable event dedupe, event review UI, AI handoff, observation linkage, outage alert |
| General animal detector | Optional, unverified operationally | server/src/ai.js; general-animal capability explicitly returns unverified | Configured provider, real images, latency/precision/recall and degradation test |
| Species identification | Experimental/partial; worker running in production | SpeciesNet worker is running with 0 restarts. Read-only aggregate: 19 jobs use model `4.0.3a` (2 AI-identified-unverified, 17 expert-review-required), plus one older review-required job without a version. Predictions remain unverified. | Nepal-relevant licensed dataset evaluation, precision/recall, false-positive/negative and night-image testing, verified expert correction workflow |
| Human verification | Partial workflow | VerificationSample/review records and user actions | Full camera-event lifecycle, audit sample, reviewer usability and corrected-label provenance |
| Master biodiversity data | Partial/read-only | server/src/master-data.js and static src/data/speciesLibrary.js | Admin curation, taxonomy/synonym synchronization, licence/retrieval/review fields |
| Conflict risk forecast | Not validated | conflict summary adapters/UI exist | Sufficient reliable history, transparent calibrated method, held-out/site-stratified validation |
| Farmer alerts | Partial | in-app site alerts; browser push outbox; pending subscriptions and safe match preview | Contact verification, configured VAPID/provider, recorded delivery, retry/escalation, real recipients |
| Call bot / WhatsApp / SMS | Not connected | VoiceBot is local speech preview; WhatsApp panel is settings-only and delivery locked | Provider onboarding, consent/verification, callback, actual delivery and escalation tests |
| Database Management Agent | Partial, mostly read-only | observer/quality/master-data routes and scoped agent adapter. Live API role is confirmed overprivileged; SpeciesNet worker role is not a superuser. Deployment dump passed gzip integrity check only. | Dedicated observer/control grant verification, API runtime isolation, DB-backed tests, health history, isolated restore, safe executor gates |
| Agent orchestration | Implemented bounded operations; integrations remain partial | PR #45 merged and deployed: fixes the attempts SQL mismatch; caps retries at 3; adds admin retry, task lineage/audit UI, separate evidence-gated Project Director, and read-only observation completeness checks. Main run #837 deployed exact SHA 0377b5d46b72a5d1d87eff46c5c35ab4ddc3ec62 | CI #835 and isolated PostgreSQL gate #206 passed; no production task workflow/provider/hardware acceptance is claimed |
| IoT / ESP32 | Inventory only on main | generic device entities/pages and metadata-only agent adapter | Device enrollment API/firmware, secure telemetry, heartbeat, real ESP32 tests |
| Android offline mesh | Not implemented on main | no native Wi-Fi Direct bridge in main; PR #31 branch is not accepted evidence | Enrolled Android devices, encrypted SOS, ACK/retry, two-device and multi-hop real-device tests |
| Analytics/maps/research exports | Partial | pages and source-backed research content exist | Reproducible validated data, sensitive-location privacy and export review |
| Backups/recovery | Deployment dump integrity verified; recovery unverified | Deployment dump for SHA `ddd07bda06df4c40091778e936f33ae288f50a95` passed `gzip -t`; isolated staging restore gate #198 passed. | Production restore in isolation, media backup, off-host retention, RPO/RTO |
| CI/deploy | Verified for deployed release ddd07bda06df4c40091778e936f33ae288f50a95 | PR #57 workflows passed frontend build/tests/lint, backend tests, AI policy and isolated PostgreSQL staging; main run #1027 deployed and verified exact SHA; read-only server check confirmed API and DB healthy | Typecheck/DB integration gates, rollback rehearsal and phone/production acceptance |

## Required status vocabulary

- **Implemented:** code path exists.
- **Automated tests pass:** CI verifies a bounded contract.
- **Production verified:** exact deployed environment and workflow has evidence.
- **Hardware/provider verified:** real device/provider flow has evidence.
- **Not verified / blocked:** acceptance evidence or dependency is absent.

Do not derive a completion percentage from routes, files, commits or agent registry entries.

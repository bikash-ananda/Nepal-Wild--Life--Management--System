# WLMS Implementation Status

**Updated:** 2026-12-17
**Checkout:** GitHub `main` (this document describes repository evidence; live production state is not inferred)

This note records verified implementation boundaries for the master development directive. It is not a production-readiness sign-off.

## Working foundations

- React/Vite client, Fastify API, PostgreSQL schema, and Docker/Caddy deployment files are present.
- Authentication and role/site checks are enforced in API routes. Generic record updates now reject latitude/longitude pairs outside valid ranges, invalid GPS accuracy, and site reassignment by site-scoped roles.
- Site list and detail endpoints now restrict site-scoped users to site records explicitly assigned to their account; administrators and researchers retain their existing wider access.
- Unassigned administrator-managed records (including notification contacts/rules, automation, audit, and training records) are hidden from ordinary site roles. Scoped records still require access to their assigned site; technical model/device catalogs retain their role-specific access.
- Unassigned incident, conflict, patrol, observation, and exact-coordinate records are visible only to their creator or review/admin roles. Creator IDs are retained internally for this check and omitted from JSON responses. Camera setup validates access to the selected Site record by assigned site ID.
- Unfiltered record lists with common date/ID sorts now paginate in PostgreSQL, with site and alert-recipient authorization applied before `LIMIT`/`OFFSET`. Filtered and distinct list requests keep the existing in-memory path and its 5,000-row cap.
- The schema bootstrap now creates idempotent B-tree indexes for site-scoped and alert-recipient record lookups. The PostgreSQL service is unavailable locally, so index creation and query plans remain to be verified against a database.
- Mobile capture has an IndexedDB retry queue and the PWA registers a service worker. Field capture and incident forms request location only from an explicit user action; the incident forms retain manual coordinate entry.
- Incident and HWC evidence photos are re-encoded in the browser, resized to a 1600-pixel maximum edge, and stripped of embedded camera metadata before upload. JPG, PNG, and WebP are supported; failed uploads now report a retryable error instead of silently disappearing.
- Incident and conflict descriptions support browser speech transcription in English or Nepali when the browser provides SpeechRecognition. The reporter can edit the text and submit manually.
- Optional voice evidence recording is available on mobile field/public capture and incident/HWC report forms. It uses browser MediaRecorder, requires separate microphone and sharing consent, is limited to 90 seconds and 8 MB, can be previewed or removed before submission, and is stored as a private audio asset linked to the report. Public offline capture stores the audio Blob in IndexedDB and uploads it with the report after explicit submission. Authorized reviewers can play the recording from case details or the human-verification card.
- Browser push is queued only after a reviewer confirms a monkey label. The delivery worker retries failures and removes expired subscriptions. Exact farm coordinates are omitted from the push message.
- Species content is a static client-side catalog. Each listed mammal now links to a reviewed Nepal mammals source or DNPWC species profile; snow leopard also links to the 2024–2030 Government action plan. Source publication years and printed page references are shown in the bilingual species details. Older conservation categories are not copied into the catalog. The underlying ecological references include 2011 and 2017 material, so they are a documented baseline rather than a current conservation-status feed. Image credit/license/source fields remain separate. An administrator publishing and review workflow is not implemented.
- Technical assessment: the application is a React/Vite PWA backed by a same-origin Fastify REST API and PostgreSQL, with Docker/Caddy deployment files. Existing authentication is cookie-based and API routes enforce role/site permissions. The current pilot keeps JSONB record storage and has no live database/provider environment available for end-to-end acceptance.

## Incomplete or externally dependent

- Nepali translation coverage remains partial. Navigation, incident/HWC capture, and the notification-management screen now use the centralized English/Nepali catalog; authentication and many other screens still contain English labels. Fluent Nepali review of the new notification wording remains needed.
- Current AI service supports image detection only. There is no conversational text-report model, automatic speech transcription fallback, or AI-generated structured incident draft. No report text or exact coordinates are sent to an external AI provider; a provider destination and data-sharing scope still need configuration and approval.
- Incident and HWC forms can assign a report to one of the reporter's authorized sites. The server then creates an in-app alert for active field/government officers assigned to that same site; the alert opens the site-scoped report in WAMS and contains no description or coordinates. This uses assigned-site routing, not a geographic nearest-office calculation, and no external AI monitoring server is connected.
- Notification rules and contacts are stored as configuration; a general rule executor is not connected. SMS, WhatsApp, email alerts, and automated calls are not implemented. Browser push requires VAPID configuration and user permission. See `docs/PILOT_PLAN.md` for provider, consent, delivery, and operations requirements.
- User-defined geographic radii, polygon zones, risk-based recipient targeting, and PostGIS are not implemented. Existing push targeting uses assigned sites.
- Species administration and provenance review are not implemented. Do not treat the static catalog as a complete, officially reviewed species reference.
- The repository-wide TypeScript check currently reports many project and dependency errors. Lint passes. The production build passes from the OneDrive checkout with Vite's `--configLoader runner` option; the default config bundler cannot read ancestor directories from this environment's filesystem boundary.
- Local backend tests pass without a PostgreSQL service, but audit-event writes emit connection-refused warnings. Database-backed behavior still needs a configured database test run.
- Latest verification: frontend lint passes, 10 frontend tests pass, 28 backend tests pass, and Vite production build passes with the runner config loader when output is directed to the writable Codex workspace. Rewriting the OneDrive checkout's existing `dist` folder is not permitted in this environment. Android device/browser acceptance has not been run.
- Notification localization slice: 9 language tests pass, ESLint passes on `Notifications.jsx`, and the production Vite build passes in an isolated workspace copy with the slice applied.
- Off-host backups, restore drills, monitoring, and real Android/offline acceptance remain unchecked in `docs/PILOT_ACCEPTANCE.md`.

## Current incremental changes

- Language selection persists in browser storage and updates the document language. Unknown translations fall back to English labels.
- Current-location, voice-transcription, and optional voice-recording controls are available on incident and human-wildlife-conflict forms.
- Incident and HWC evidence photos are browser-compressed and stripped of camera metadata before upload.
- New incident, conflict, sighting, and patrol submissions are marked as research records (`is_demo: false`).
- Backend validation now covers coordinate pairs, coordinate ranges, location accuracy, and field-role site assignment changes.
- Site list/detail access now honors assigned site IDs for site-scoped roles.
- Generic record reads no longer expose unassigned privileged records to roles without explicit global access; camera setup also uses assigned-site authorization.
- Unassigned sensitive reports and coordinate-bearing records now require ownership or an authorized review/admin role.
- Common unfiltered record lists now use database-side pagination and authorization-aware row filters.
- New incident and HWC reports can route privacy-limited in-app review alerts to active authorized officers assigned to the selected site.
- Species details show an English/Nepali source section with publication year, report pages, and a review date; source validation has a focused test.
- Notification contact/rule settings use the central English/Nepali catalog, provide accessible names for activate/deactivate/delete controls, and show localized failure feedback. Configured rules are still stored only; no execution worker is connected.

## Recommended next work

1. Extend the central English/Nepali catalog to authentication and remaining public, field, and admin screens; review all new wording with a fluent Nepali speaker.
2. Configure and approve a specific private AI report provider and data-sharing scope before implementing text transmission. Keep drafts editable and require explicit submission.
3. Implement only consented notification channels with provider-specific configuration, delivery records, duplicate suppression, cooldowns, and explicit cost notices.
4. Add reviewed species sources and editorial controls before publishing conservation facts.
5. Complete role/site authorization tests, database-backed API tests, Android device checks, and off-site backup/restore acceptance.


## GitHub and deployment audit — 2026-12-17

This section supersedes older branch/deployment assumptions above where they conflict.

### Verified repository state

- Default branch is `main`; repository visibility is private.
- The repository currently has multiple long-lived feature branches and eight open pull requests plus four open issues. The product's intended integration target remains `main`; do not merge or delete branches solely to reduce their count.
- The previous GitHub Actions deploy job reported success after opening an SSH session only. It did not run a remote deployment command, rebuild services, check the public domain, or verify the deployed commit. That success was connectivity-only and must not be represented as a completed deployment.
- The current workflow has been changed to run on `main` pushes and PRs targeting `main`, add dependency-light wildlife-AI contract tests, install a root-owned Azure deployment helper, run it for the exact pushed SHA, and require an exact deployed-SHA response.
- The Azure helper targets the last operator-verified layout documented in the private operational context: `/opt/wlms`, Compose project `wlms`, operator-managed Azure override files, local API port 13000, local web port 18080, and host Caddy. It refuses unexpected local edits, non-fast-forward updates, missing services, or a mismatched remote SHA.
- Before application code changes, the helper creates and validates a compressed PostgreSQL dump; it rebuilds only `api` and `web`, then checks API, web, and the domain through local Caddy routing. It does not recreate PostgreSQL, MediaMTX, Caddy, or camera services and does not copy media.
- Deployment is only verified when the workflow reports the exact `DEPLOYED_SHA` and all health checks pass. A green SSH-only run from an earlier workflow is not deployment evidence.

### PR review disposition

- PR #31 changes 42 files and mixes architecture documentation with workflow, public capture, model policy, server, and database changes. It is not a documentation-only change and must not be merged wholesale.
- PR #21 changes 109 files across DBA, SOS/mesh, voice calling, Android, database, and UI. It is broad and was not mergeable at the audit time. Split and independently validate its capabilities before integration.
- PR #6 (location-aware alerts and WhatsApp voicebot plan) has now been merged as documentation only. It does not connect a provider or send messages/calls. PRs #12, #8, #17, and #7 remain open foundations; their descriptions explicitly leave firmware compatibility, provider delivery, model validation, or live integration pending. Do not mark those capabilities production-ready merely by merging their scaffolds.
- PR #1 is an isolated camera firmware experiment and must remain separate until real RTSP DESCRIBE/SETUP/PLAY and media relay acceptance succeeds.
- Previously merged public reporting, research centre, PWA, and agent orchestration work remains part of `main`.

### Remaining validation gaps

- The repository-wide TypeScript check is still documented as failing with project/dependency errors; it is not yet a required CI gate.
- Current backend tests run without a PostgreSQL service by default. DBA integration and restore testing still require a dedicated PostgreSQL-backed validation job and an actual restore drill.
- SpeciesNet remains an evaluation scaffold, not a connected production classifier. The existing SPARROW service is general animal detection, not validated monkey species recognition.
- The AI Call/WhatsApp providers are not connected; no external calls or messages should be claimed as delivered.
- No Android Wi-Fi Direct bridge or multi-hop mesh implementation has been verified on `main`.
- ESP32 PR #12 is an API/UI foundation only; firmware compatibility and physical device acceptance remain outstanding.
- Species administration/provenance review, complete Nepali translation coverage, off-host restore testing, and Android offline field acceptance remain outstanding.

### Safety boundary

PR #6 was merged as a documentation-only architecture plan. No production database, media, DNS, camera, Caddy, or device configuration was changed as part of this GitHub work. The Azure deployment helper, workflow, and documentation are committed, but must still pass CI and the live Azure host preflight before deployment can be considered complete.


### Latest GitHub Actions observation

- After the deployment workflow change, the latest observed run for the documentation-only PR #6 merge (run #716) completed with all three test jobs marked failed, but GitHub returned no job steps and no downloadable logs for those jobs. The deployment job was skipped because its prerequisites failed.
- This is not evidence that the source tests themselves failed; it is also not evidence that they passed. The runner/startup failure reason cannot be established from the available job records. Inspect the run in GitHub Actions before treating CI as healthy.
- Consequently, the Azure deployment helper and workflow are committed but have not yet been exercised end-to-end. No production deployment is claimed.

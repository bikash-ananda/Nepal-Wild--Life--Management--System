# WLMS security and privacy audit

## Controls present in main

- Cookie/JWT authentication, role and site checks in API routes; session versioning and account status checks.
- Allowed-origin checks, global and route-specific rate limits, Fastify helmet, bounded request/file upload limits, redacted sensitive headers/body fields.
- Private media authorization and upload checks; media checksum metadata.
- Coordinate range/accuracy and site reassignment validation; sensitive record ownership/reviewer checks.
- Camera password encryption at rest with a deployment key; one-time webhook/publish secrets stored as hashes; camera target validation to reduce SSRF risk.
- Admin-only alert-subscription and WhatsApp settings views; no live WhatsApp delivery.
- Agent task permissions, bounded capability adapters, audit records and unverified claims.
- PR #45 adds admin-only, origin-checked retry for failed/blocked tasks, a three-attempt cap, and admin-only task event/lineage visibility; its CI and isolated DBA staging gate passed. No autonomous provider send, device actuation, database execution, merge or deploy authority is added.
- Research policy in AGENTS.md: no public camera/farm data, disable audio for image-only study, no autonomous deterrents, do not overstate AI or notification outcomes.

These controls have automated source tests. Run #819 deployed commit 7e750c29f6f476ac3e4d965afa7c34b916c99f87 and verified API, web and domain health; adversarial acceptance and live endpoint rejection tests remain open. The VoiceBot page is a local speech preview only; it does not place calls or deliver alerts.

## Material gaps

1. The image-only audio guard is deployed. The server inventory reported WLMS_AUDIO_EVIDENCE_ENABLED=false or unset; uploads/capture references are rejected by the default-off policy, camera audio is gated, and camera setup/live-view expose no audio controls. Automated policy tests pass. Production endpoint 415/409 checks are still open; keep the setting false until study protocol and consent are approved. Legacy audio records remain private and were not modified.
2. Helmet CSP is disabled in server/src/server.js; review a strict CSP before enabling it, accounting for camera playback and inline assets.
3. Generic JSONB records lack complete entity-level schemas. Validate every write per entity and role before trusting reports/exports.
4. Site authorization and exact-coordinate restrictions have unit coverage but need DB-backed cross-site tests and review of media references.
5. Secret rotation, rate-limit behavior, log retention, dependency/container scanning, upload abuse, CSRF/origin handling and production role grants have not had a complete independent security test.
6. Run #819 verified the configured domain route through local Caddy with TLS verification disabled (`curl -k`); public DNS and certificate-chain trust were not independently checked. Private camera/media host reachability remains unverified.
7. Retention requirements and deletion safety need a referenced-media inventory and restore evidence; no cleanup schedule is approved here.
8. Security Audit Agent requires separately configured model/GitHub credentials; it is not a continuous scanner or an independent security certification.

## Required review

Perform threat modeling for public reports, camera credentials/streams, precise locations, provider callbacks, offline phones, admin/agent actions and media storage. Add negative authorization/upload tests, verify secret redaction, review software dependencies and container images, and document retention/incident response before pilot sign-off. Do not expose private coordinates or credentials in public analytics or prompts.

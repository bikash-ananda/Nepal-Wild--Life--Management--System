# WLMS security and privacy audit

## Controls present in main

- Cookie/JWT authentication, role and site checks in API routes; session versioning and account status checks.
- Allowed-origin checks, global and route-specific rate limits, Fastify helmet, bounded request/file upload limits, redacted sensitive headers/body fields.
- Private media authorization and upload checks; media checksum metadata.
- Coordinate range/accuracy and site reassignment validation; sensitive record ownership/reviewer checks.
- Camera password encryption at rest with a deployment key; one-time webhook/publish secrets stored as hashes; camera target validation to reduce SSRF risk.
- Admin-only alert-subscription and WhatsApp settings views; no live WhatsApp delivery.
- Agent task permissions, bounded capability adapters, audit records and unverified claims.
- Research policy in AGENTS.md: no public camera/farm data, disable audio for image-only study, no autonomous deterrents, do not overstate AI or notification outcomes.

These controls have automated source tests, but production configuration and full adversarial acceptance remain unverified.

## Material gaps

1. Public/field UI is image-only after PR #36, but createCapture still accepts optional audio references and offline storage has audio fields. Enforce the pilot rule server-side.
2. Helmet CSP is disabled in server/src/server.js; review a strict CSP before enabling it, accounting for camera playback and inline assets.
3. Generic JSONB records lack complete entity-level schemas. Validate every write per entity and role before trusting reports/exports.
4. Site authorization and exact-coordinate restrictions have unit coverage but need DB-backed cross-site tests and review of media references.
5. Secret rotation, rate-limit behavior, log retention, dependency/container scanning, upload abuse, CSRF/origin handling and production role grants have not had a complete independent security test.
6. Private camera/media host reachability and production HTTPS/TLS/DNS were not directly probed in this audit.
7. Retention requirements and deletion safety need a referenced-media inventory and restore evidence; no cleanup schedule is approved here.
8. Security Audit Agent requires separately configured model/GitHub credentials; it is not a continuous scanner or an independent security certification.

## Required review

Perform threat modeling for public reports, camera credentials/streams, precise locations, provider callbacks, offline phones, admin/agent actions and media storage. Add negative authorization/upload tests, verify secret redaction, review software dependencies and container images, and document retention/incident response before pilot sign-off. Do not expose private coordinates or credentials in public analytics or prompts.

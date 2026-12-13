# WLMS Unified Server Integration Contract

- Status: implementation contract / staged integration plan
- Scope: unify the existing Database Management Agent, Internet Voice Calling, Emergency Communication, and offline Mesh foundations.
- Branch: `feat/wlms-dba-agent-foundation`
- Safety: no merge, production migration, VPS deployment, provider activation, or production database change is authorized by this document.

## 1. Architecture rule

WLMS has one authoritative application identity and one authoritative server-side data model. Specialist engines do not create shadow user directories, team registries, notification systems, or master databases.

The existing authenticated WLMS account/session is the starting identity for web and app users. Native devices must be enrolled as separate revocable device identities bound server-side to an account and approved team membership. A client-supplied user ID, team ID, role, or device label is never proof of authorization.

The API remains the policy enforcement point. The database is authoritative for account status, team/site membership, consent, device enrollment, responder roles, event state, approvals, and durable receipts.

## 2. Existing components to reuse

### Database Management Agent

The current branch already contains a bilingual admin Database Agent foundation, PostgreSQL migrations and advisory locking, read-only health/data-quality/lifecycle/master-species inspections, durable approval proposals and decisions, audit records, and a least-privilege observer/control connection design.

The dashboard and allowlisted orchestrator are not permission to run arbitrary SQL. Approval proposals currently report `executionEnabled: false`; do not enable an executor as part of communication integration. The DBA Agent may inspect operational metadata and propose reviewed operations, but it must not become an unrestricted data or identity administrator.

The existing six-engine DBA contract remains authoritative: `docs/DBA_AGENT_IMPLEMENTATION_CONTRACT.md`.

### Internet voice calling

Reuse the existing authenticated WebRTC signalling and consent model:
- `/api/calls/ice-config`, `/api/calls/contacts`, `/api/calls/history`, and authenticated `/api/calls/ws`.
- The current app-to-app call channel is opt-in and site/team scoped.
- Call presence/signalling is currently in-process and therefore single-instance only.
- This is app-to-app internet audio, not PSTN/SIM, WhatsApp voice, or an AI voice bot.
- No call recording is enabled.

Do not build a second user/contact directory or a parallel WebRTC signalling service. A future AI voice participant must be a distinct server-authorized service identity with explicit user consent, scoped tool permissions, and auditable human handoff. It must not impersonate a human account.

### Emergency communication and mesh

Reuse the existing emergency communication profile/consent and durable outbox foundation. Existing onboarding records channel preferences, but OTP verification, external provider dispatch, AI voice conversation, and automated escalation are not yet implemented.

Reuse the versioned mesh envelope, routing, queue, chunk-transfer, and native bridge contracts. The current native bridge reports no radio transport until a real Android transport is implemented. The SOS encryption adapter remains a contract; the Keystore self-test does not constitute end-to-end encryption.

## 3. Shared service boundaries

1. **Identity & Access** — authenticates the existing WLMS account/session; validates active account and current session version; resolves site/team membership from server-side records.
2. **Device Registry** — enrolls and revokes native devices; binds public signing-key identity to account, team authorization and device status. Private keys never leave the device.
3. **Team Key Registry** — stores versioned response-team public-key bundles, issuer signatures, validity and revocation metadata. Responder private decryption keys remain in an approved responder security boundary.
4. **Communication Event Service** — creates idempotent, typed events and durable delivery/acknowledgement records. Each channel adapter checks event policy, destination authorization and consent.
5. **Voice Signalling** — continues to use the existing WebRTC service and consent rules. AI voice is a separate participant/service with explicit scoped authorization.
6. **Evidence & Media** — preserves the two existing capture queues and upload semantics. Mesh/gateway media ingest must be separately authenticated, idempotent and receipt-bound; do not route peer uploads through the public anonymous upload endpoint.
7. **DBA Governance** — observes and reports database health, data quality, retention and approved operational proposals. It cannot bypass service authorization or independently dispatch alerts.

## 4. Versioned API surface and implementation status

The following status reflects code present on this branch. A committed route is not production-enabled; PostgreSQL migration, integration, security and device tests remain required.

### Device and responder key lifecycle

**Implemented in branch code; staging and physical-device acceptance pending:**
- `POST /api/v1/devices/enroll-challenge` — issue a five-minute, single-use challenge to an authenticated account.
- `POST /api/v1/devices/enroll` — verify Ed25519 proof of possession and bind the device key to the authenticated account. Team/site authorization continues to be resolved from the current account record; no client role or team claim is accepted.
- `GET /api/v1/devices/me` — list the current account's enrolled devices and status.
- `POST /api/v1/devices/:deviceId/revoke` — account-owner or administrator revocation with audit.

**Implemented as an issuer-signed public-key registry; deployment trust configuration and device-side pinning remain pending:**
- `POST /api/v1/response-teams/:teamId/key-bundles` — admin-only provisioning of X25519 HPKE and Ed25519 public keys; each `teamId` must reference an existing WLMS `Site` record. Private keys are never accepted.
- `GET /api/v1/response-teams/:teamId/key-bundles/current` — returns the current public key bundle to an admin or a member whose server-side `app_users.site_ids` contains that site.
- `GET /api/v1/response-teams/:teamId/key-revocations` — returns rotated/revoked key status to an authorized site member.
- `POST /api/v1/response-teams/:teamId/key-bundles/:keyId/revoke` — admin-only key revocation.

**Important limitation:** these initial key-bundle responses are not yet issuer-signed, do not yet carry a signed validity/freshness manifest, and do not establish an offline trust anchor. Do not enable SOS encryption/decryption based only on fetching this bundle. Gate C remains incomplete until issuer signing, device-side trust pinning, expiry/freshness policy, revocation verification and cross-platform test vectors are implemented.

### SOS and delivery receipts
- `POST /api/v1/sos` — accept a signed, encrypted, bounded SOS envelope; validate device signature, device status, team authorization, key ID, expiry, replay/idempotency and size before persistence.
- `GET /api/v1/sos/:eventId/receipt` — return an authenticated, verifiable server receipt for the originating device.
- `POST /api/v1/sos/:eventId/response-acknowledgements` — record a response-team human acknowledgement, separately authenticated and audited.

Server acceptance must never imply human acknowledgement. Peer receipt, gateway acceptance, server durable receipt, and responder acknowledgement are separate states.

### Gateway and evidence
- `POST /api/v1/gateway/evidence-sessions` — authenticate an enrolled gateway device and establish a bounded upload session.
- `PUT /api/v1/gateway/evidence-sessions/:sessionId/chunks/:index` — accept authenticated chunks with digest and idempotency checks.
- `POST /api/v1/gateway/evidence-sessions/:sessionId/complete` — verify full digest and bind the media to an authorized capture/report.
- Return a signed, event/capture/digest-bound durable server receipt. A peer or gateway receipt is not a server-storage receipt.

These SOS and Gateway endpoints remain proposals. Before implementation, map them against the actual Fastify route registration, current migrations, `app_records` entity contracts, media storage and authentication hooks. Do not duplicate an existing route or schema.

## 5. Security and data rules

- All server actions derive account, roles and site/team membership from authenticated server-side records.
- Device signing keys and response-team private keys are never uploaded or placed in JavaScript, logs, analytics, prompts, or relay metadata.
- SOS uses the reviewed Tink HPKE recipient-encryption construction plus separate Ed25519 sender authentication; no plaintext fallback. Canonical wire format and cross-language test vectors are required before enabling server acceptance.
- The server validates signature and authorization before treating an envelope as an accepted SOS. Relays and gateways cannot decrypt the payload.
- Idempotency key, event ID, sender device, destination team, key ID, expiry and ciphertext digest are bound together. Reject replay, malformed, expired, wrong-team, revoked and oversized envelopes.
- Key bundles and revocation data are signed, versioned and time-bounded. Offline revocation staleness must be visible and bounded by an independently reviewed policy; do not invent a grace period.
- Routine communication channels use their own recorded consent. A user-initiated SOS is a separate contextual action and is not blocked by routine mesh opt-ins. Location is included only when explicitly selected in that SOS action and OS permission is currently granted.
- AI-generated high-consequence alerts require human review or a narrowly scoped, explicitly pre-authorized policy. The AI Call Bot cannot dispatch responders or operate deterrent hardware.
- Audit access to sensitive SOS metadata and response-team actions. Minimize location and personal data; do not expose unrelated users' messages, contacts or locations.

## 6. Integration sequence and acceptance gates

### Gate A — source audit and contract mapping
- Confirm exact Fastify bootstrap/route registration and authentication helpers.
- Map existing DBA, emergency communication, WebRTC, media and migration modules.
- Map account/team/site and app_records entity contracts from current schema and forms.
- Produce a route/schema reuse matrix; no production connection.

### Gate B — shared identity and device registry
- Reuse existing account/session and team authorization.
- Add device enrollment challenge, proof-of-possession verification, revocation and audit migrations/routes.
- Test wrong account, wrong team, inactive account, stale session, replayed challenge and revoked device.

### Gate C — signed team key distribution
- Add issuer trust anchor, signed public bundles, key IDs, validity and revocation records.
- Test tampered issuer signature, wrong team, expired/unknown/revoked key and rotation overlap.
- Keep responder private-key handling outside ordinary user devices and server logs.

### Gate D — encrypted SOS service
- Complete native Tink keyset storage, device identity/signature and HPKE envelope implementation.
- Publish canonical encoding and Android/server/responder test vectors.
- Implement server-side signature/authorization/idempotency checks, durable event persistence and signed receipts.
- Test replay, tampering, key rotation, revocation freshness, offline retries and process death.

### Gate E — unified communication and gateway
- Integrate existing WebRTC calls and future AI voice participant under the shared identity/policy service.
- Add authenticated gateway evidence sessions and durable media receipts without changing the two current offline capture queues.
- Test origin-to-relay-to-gateway-to-server synchronization and duplicate/lost-response recovery.

### Gate F — staging and release
- Run clean-install and upgrade migration tests on disposable PostgreSQL.
- Run full backend/frontend/Python tests and Android build.
- Perform two-device and three-device physical tests, mobile network/TURN tests, offline/reconnect tests and security review.
- Production deployment requires separate explicit approval.

## 7. Current verified status

- The branch and Draft PR #21 exist; the PR remains open and draft.
- Device Registry routes and migrations `0006_device_registry.sql` are committed; automated WLMS CI passed for commit `2d3b792f10427275951faf27eb87201e2b6f7239`. The later response-team key registry commits still require a fresh CI run and PostgreSQL integration validation.
- The response-team public-key registry, offline issuer-signature verification, validity metadata and admin/member-scoped routes are committed. Client-side trust-anchor pinning and signed revocation statements remain incomplete; it is not yet enabled for SOS.
- The DBA Agent foundation and app-to-app WebRTC calling are present in the PR scope, but the DBA executor, external calling providers, OTP and AI voice bot are not complete.
- Emergency communication setup/consent and outbox schema foundations exist; external provider delivery is not activated.
- Mesh routing/evidence contracts and Android/Tink build foundation exist; real Wi-Fi Direct, real-phone enrollment, signed response-team key provisioning, E2E SOS and gateway ingest remain incomplete.
- SOS, receipt, acknowledgement and Gateway ingest endpoints listed above remain unimplemented.
- No production database, VPS, provider credentials or live service has been changed.


## 9. Latest staged implementation additions

- `POST /api/v1/sos` accepts ciphertext only, checks an active enrolled sender device, verifies its Ed25519 signature over canonical routing metadata and ciphertext hash, checks the authenticated account's team membership and the response-team recipient-key record, and persists an idempotent event.
- `GET /api/v1/sos/:eventId/receipt` returns the server acceptance state and human acknowledgements to the sender or authorized team/admin.
- `POST /api/v1/sos/:eventId/response-acknowledgements` records an authenticated response-team member's `received`, `responding`, or `resolved` status.
- `src/lib/offlineSosQueue.js` adds an encrypted-envelope-only SOS store to the existing field-capture IndexedDB database (version 2); it does not create a competing database. The local ciphertext is retained until the server receipt matches both event ID and ciphertext SHA-256.
- The in-app AI Call Bot is now a distinct service endpoint and voice/text UI. It is not the same as the existing human-to-human WebRTC call feature. No PSTN or WhatsApp call provider is activated.
- These are staged code foundations. Native device enrollment from the phone, client trust-anchor pinning, signed revocation/freshness, signed server receipts, native HPKE, Wi-Fi Direct and multi-hop routing remain incomplete. Do not enable SOS E2E delivery until those gates are verified.

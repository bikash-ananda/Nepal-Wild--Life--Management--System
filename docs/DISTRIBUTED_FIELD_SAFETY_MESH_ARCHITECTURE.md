# WLMS Distributed Field Safety & Offline Mesh Communication

## Status and scope

This document defines the implementation contract for a mobile-to-mobile field safety network inside WLMS. It is a design and delivery plan, not a claim that offline mesh, GPS relay, Internet gateway failover, or background operation is already implemented.

The existing WLMS client is a React/Vite installable PWA. Keep that web application and its current Internet WebRTC calling feature. A browser-only PWA cannot reliably expose Android Wi-Fi Direct/Wi-Fi Aware radio controls or guarantee background peer networking. Implement a native mobile bridge (Android first) and keep the UI, account model, consent model, and server APIs shared where practical. Do not require an external radio, LoRa module, or other accessory for the baseline feature.

## Product outcomes

1. Authenticated WLMS team members exchange text and emergency messages without Internet when their phones have a supported local radio path.
2. Phones relay bounded messages through participating phones (multi-hop, store-carry-forward).
3. A consenting team member shares location with an authorized team, including timestamp and accuracy radius.
4. A team sees each member's last successfully received location and freshness, and may request a new update when the member/device is reachable.
5. If any participating phone has Internet, it can act as an application-level WLMS emergency gateway and forward queued, authorized events to the central API.
6. A gateway change must not lose queued messages; the origin device retains the message until it receives a verifiable server acknowledgement.
7. Existing Internet WebRTC calls remain separate from, but discoverable through, the unified Communication UI. Offline PTT/voice is later work and is not implied by text mesh support.

## Important platform and radio constraints

- Wi-Fi Direct, Wi-Fi Aware, and Nearby Connections are not interchangeable universal transports. Device support, Android version, vendor behavior, permissions, radio concurrency, and power management vary.
- Wi-Fi Direct commonly forms a peer/group topology; it does not automatically create a general-purpose multi-hop mesh. WLMS must implement application-layer forwarding and route selection, with each hop independently connected.
- Wi-Fi Aware is optional and must be capability-detected at runtime. Do not assume all Android devices support it.
- Google Nearby Connections is an optional Android compatibility/discovery and transport adapter, not the routing engine. Verify availability, permissions, SDK terms, and cross-platform behavior before adoption.
- iOS requires its own supported peer-to-peer transport implementation and background execution design. Do not promise Android/iOS interoperability until tested on actual devices.
- A phone with Internet is not automatically an Internet router for all nearby phones. Phase 1 gateway carries only allowlisted WLMS messages/events through the WLMS app's authenticated HTTPS API. It does not proxy arbitrary traffic from other apps or expose a general VPN.
- The 100 m forest target is an acceptance target to measure, not a guaranteed property of every phone. Dense foliage, terrain, phone orientation, human body absorption, antenna design, interference, and device models affect range. Make no minimum range claim until field measurements pass.
- Consumer phones may suspend radio scans, sockets, location collection, and background work when locked, battery restricted, force-stopped, or permission-restricted. Clearly display degraded/offline status; do not claim guaranteed 24/7 discovery or delivery.
- Native mobile distribution/signing and platform store requirements are separate release work. The PWA remains available for users whose phones do not support the native bridge, with its existing offline capture behavior.

## Target architecture

### A. Shared WLMS communication domain

The existing React application owns the user-facing experience:
- Team roster and communication consent.
- Field safety map and member status.
- Message composer, SOS workflow, delivery state and local history.
- Existing online calls and notification preferences.

The UI talks to a versioned CommunicationBridge interface. It exposes capability discovery, permission state, nearby peers, send/receive events, local queue state and diagnostics. It must never expose radio credentials or private cryptographic keys to web JavaScript.

### B. Native transport adapters

Android first:
1. WifiDirectTransport: peer discovery, group negotiation, connection lifecycle and byte transport using Android Wi-Fi P2P APIs.
2. WifiAwareTransport: capability detection and publish/subscribe/data-path support where the device and OS permit.
3. NearbyConnectionsTransport: optional compatibility adapter where supported and justified.
4. TransportCoordinator: selects a working adapter, manages concurrent links and reports capability/permission failures.

Each adapter implements the same narrow contract: discover, connect, disconnect, sendFrame, onFrame, capabilities, and diagnostics. No adapter implements business routing or decides whether a message is trusted.

iOS later:
- Implement a separate native adapter using supported Apple peer-to-peer networking APIs.
- Keep the wire protocol and message envelope platform-neutral.
- Cross-platform interoperability is a tested milestone, not an assumption.

### C. Mesh routing and durable local queue

Implement a platform-neutral, deterministic routing core with:
- Unique message ID and origin device ID.
- Authenticated sender identity and signed message envelope.
- End-to-end encrypted payload for private/team messages.
- Destination user/team or bounded broadcast scope.
- Message class and priority (SOS, safety alert, team message, routine sync).
- Creation time, expiry time, hop limit, and bounded forwarding history.
- Per-hop acknowledgement and end-to-end delivery receipt.
- Duplicate suppression keyed by message ID.
- Store-carry-forward queue with size, age and per-sender quotas.
- Retry with jitter/backoff; no retry storm.
- Loop prevention, TTL/hop limit and route failure recovery.
- Revocation/expiry handling and quarantine for malformed or unauthenticated frames.

Use an established, reviewed cryptographic library and standard primitives. Do not invent encryption. A relay node should forward opaque ciphertext and the minimum routing metadata; it must not be able to read private message contents. Device enrollment and key rotation/revocation must be designed before production.

For the first implementation, prefer controlled team broadcast with bounded flooding and duplicate suppression over a premature complex routing protocol. Add route scoring/next-hop optimization only after packet-loss and battery measurements. A routing algorithm such as AODV/OLSR may be evaluated, but must not be adopted without proving fit for phone radio APIs and intermittent links.

### D. Location and missing-member safety

Location is a separate consented data stream, not an automatic side effect of joining a mesh.

Each location update includes:
- WLMS user/device pseudonymous ID.
- Latitude/longitude.
- Horizontal accuracy in metres.
- GPS/provider source where available.
- Device fix timestamp and server/relay receipt timestamp.
- Age/freshness state and optional battery level.
- Consent scope and retention class.

Rules:
- Share only with explicitly authorized team members and only while the user has enabled team location sharing or a clearly defined emergency mode.
- Show live, recent, stale, last known, and unavailable distinctly. Never render an old fix as live.
- Display the accuracy radius; do not imply a precise point when accuracy is poor.
- A peer may request a fresh fix, but the target device must be reachable, permitted, and able to obtain a fix.
- GPS is satellite/device positioning; mesh only transports the fix. Mesh cannot locate a powered-off phone or generate a new GPS fix from another phone.
- Missing-member detection uses a configurable missed-heartbeat window and labels the person contact lost, not automatically missing. A team leader or authorized dispatcher explicitly opens a search case.
- Exact staff tracks and sensitive wildlife coordinates are restricted by role, audited, and retained only for a defined operational period. No public exposure.
- Battery-aware sampling: slower routine updates, temporary higher frequency only with explicit field-duty/emergency policy, and visible battery impact.

### E. Application-level Internet gateway and sync

A peer may advertise gateway_candidate only after:
- User consent to relay WLMS emergency traffic.
- Successful HTTPS reachability check to the configured WLMS API (not merely an active Wi-Fi/cellular icon).
- Device authentication and valid session/token state.
- Queue, battery and network policy checks.

Gateway behavior:
1. Receive authenticated, encrypted, allowlisted WLMS envelopes from peers.
2. Validate envelope bounds, sender authorization, expiry and duplicate ID.
3. Forward through the gateway phone's own authenticated HTTPS connection.
4. Server idempotently records the event and returns a verifiable receipt.
5. Relay the receipt back toward the origin device.
6. Origin retains the item until server receipt is verified.
7. If the gateway disappears, another eligible gateway may claim forwarding; server idempotency prevents duplicate effects.

Gateway election is lease-based and deterministic (priority, reachability, battery, stable device tie-break), with a short lease and failover. Never assume that the Android P2P group owner has Internet or can bridge cellular data automatically. Validate mobile radio concurrency and network binding on real devices.

Only allowlisted WLMS traffic is forwarded: SOS, authorized team alerts, message envelopes, location updates within consent, and selected field-report metadata. Bulk media upload, arbitrary HTTP proxying, and all-device Internet sharing are out of scope for the first release. Media remains locally queued and may upload later via a suitable gateway only after separate bandwidth, privacy and consent checks.

### F. Server integration

Reuse the existing authenticated WLMS API, emergency event/outbox and notification architecture. Do not create a parallel notification service or a per-device shadow database.

Add server-side contracts only after reviewing the current schema and auth/session model:
- Idempotent mesh event ingestion.
- Server acknowledgement/receipt.
- Device public-key registration and revocation.
- Team membership and scope validation.
- Audit metadata for SOS and location access.
- Conflict-safe sync cursor/version handling.

Server is authoritative for account/team authorization and durable emergency event status. Mesh peers may cache a bounded subset of authorized data; they cannot grant themselves access.

## Routine mesh consent and emergency SOS separation

Routine mesh capabilities use purpose-specific opt-ins. Missing, withdrawn, stale-policy, malformed, or future-dated consent is denied. The shared policy module `src/lib/meshConsentPolicy.js` evaluates routine capabilities independently:

- `team_presence`: routine peer discovery and presence sharing within authorized team scope.
- `location_sharing`: routine location updates to authorized team members.
- `offline_relay`: forwarding another device's routine messages.
- `media_relay`: forwarding routine photo/media packages; requires offline relay permission too.
- `internet_gateway`: routine allowlisted WLMS forwarding through an Internet-connected phone; requires offline relay permission too.

**Emergency is a separate, simple user action—not another collection of opt-in switches.** An authorized user pressing SOS can send the SOS without having previously enabled routine presence, location sharing, media relay, or Internet gateway. SOS priority does not disable encryption or access control.

The SOS envelope contract in `src/lib/emergencyMeshEnvelope.js`:
- Requires an explicit SOS action and a currently authorized team account.
- Contains only event ID, response-team destination, event time, short optional user-entered message, and optional current location.
- Adds location only when the user explicitly chooses “send my current location” in that SOS action and the operating system currently grants location access. If location is unavailable or denied, SOS still sends without it.
- Requires an injected response-team encryption adapter; it fails closed if encryption is unavailable. The native crypto implementation and key provisioning are not yet integrated, so this contract is not a claim of deployed end-to-end encryption.
- Routes only to the configured WLMS response team. Relay phones forward ciphertext and routing metadata; they must not receive decryption keys.

Emergency access is not a blanket “break glass” to everyone's data. It does not reveal other users' locations, private messages, contacts, or unrelated records. Response-team access is governed by enrolled responder keys, role authorization, audit logs and key revocation. If a responder's key is not provisioned, the event remains encrypted and cannot be read; the system must not silently downgrade to plaintext.

## Emergency and privacy behavior

- Separate opt-in for team presence, location sharing, offline relay, and emergency gateway participation. Joining one does not imply the others.
- SOS can be initiated locally without Internet and queued for mesh delivery.
- Distinguish created, relayed, received by peer, gateway accepted, server acknowledged, and human acknowledged. Never collapse these into one sent state.
- Critical alerts have expiry, deduplication, bounded retry, and explicit escalation policy. No unverified AI detection may automatically dispatch responders.
- Emergency-mode location sharing must be explicitly explained and scoped; do not silently override a user's consent.
- No audio recording by default. Offline text mesh does not imply offline voice calling.
- Do not expose precise staff locations or sensitive species locations to unauthorized peers.
- WLMS is not a replacement for official emergency services or radio procedures.

## Implementation phases and acceptance gates

### Phase 0 — Repository/platform audit and prototype decision
- Confirm Android min/target SDK, native build pipeline, PWA/service-worker behavior, auth token/session lifecycle, existing offline IndexedDB queue, notification service and supported test devices.
- Decide native packaging/bridge (for example, Capacitor only after compatibility audit) without replacing the existing PWA.
- Verify API and database contracts before migrations.
- Deliver a device capability matrix and security threat model.

Gate: documented supported-device baseline, native build reproducible, PWA regression suite passes.

### Phase 1 — Two-device offline connection
- Android native bridge and one supported transport first (Wi-Fi Direct).
- Secure team pairing, connection status, bounded encrypted text frames.
- Store local messages and show peer delivery state.

Gate: two real Android phones exchange messages with Wi-Fi/cellular Internet disabled; permissions denied/revoked and reconnect tested.

### Phase 2 — Three-to-five-device relay
- Add bounded forwarding, duplicate suppression, hop limit, acknowledgement and queue expiry.
- Add Wi-Fi Aware and Nearby adapter only when supported-device tests justify them.

Gate: five-device topology test with one intermediate node; demonstrate relay, loop prevention, duplicate handling, node departure and battery/packet-loss measurements.

### Phase 3 — Team presence and location safety
- Consent-aware location sharing, accuracy/freshness UI, request-location and contact-lost state.
- Field map uses cached basemap or clearly reports that online map tiles are unavailable.

Gate: real GPS accuracy and update age visible; stale location never displayed as live; revoke consent and role-scope tests pass.

### Phase 4 — Internet gateway and durable server sync
- One phone with Internet forwards allowlisted WLMS events.
- Gateway lease/failover, server idempotency and verifiable acknowledgement.
- Queue remains until confirmed receipt.

Gate: five-device test where only one device has Internet; SOS reaches server; remove gateway and elect another; no lost or duplicate emergency event.

### Phase 5 — SOS and operational field trial
- SOS workflow, dispatcher/team acknowledgement, audit and limited escalation.
- Battery, thermal, privacy, security and network interruption tests.

Gate: supervised field trial in Pokhara with documented device matrix, coverage map, failure rates and operational fallback procedure.

### Phase 6 — iOS and voice expansion
- iOS native transport and Android/iOS interoperability.
- Evaluate offline push-to-talk/voice only after text relay and gateway are stable.

Gate: independent iOS compatibility and safety review. No claim of background reliability without platform-specific proof.

## Required test matrix

Test at minimum:
- Two, three and five Android phones; multiple manufacturers and OS versions.
- Wi-Fi Direct with mobile data off; Wi-Fi Aware where supported; optional Nearby adapter.
- Dense forest, open area, slope/valley, different phone orientations and bodies obstructing devices.
- 25 m, 50 m, 100 m and beyond, recording packet delivery ratio, latency, reconnect time and battery consumption.
- One, zero and multiple Internet gateways; gateway failover and cellular/Wi-Fi switching.
- App foreground, background, screen locked, battery saver, force-stop, reboot and permission revocation.
- GPS permission denied, poor accuracy, stale fix, no satellite fix and location-sharing withdrawal.
- Duplicate, delayed, reordered, expired, replayed, malformed and oversized messages.
- Unauthorized peer, revoked device key, removed team member and cross-team access attempt.
- Offline queue exhaustion, storage pressure, low battery and clock skew.
- Server unavailable, partial upload, acknowledgement loss and retry after reconnect.

## Non-goals for the first release

- General Internet sharing/VPN for all phone apps.
- Guaranteed 100 m range on every handset or in every forest.
- Guaranteed background discovery or SOS delivery after force-stop/power-off.
- Automatic tracking without consent.
- Offline group voice/video calls.
- Replacing official VHF/UHF radio, satellite communications, or emergency response procedures.
- Treating a missing heartbeat as proof that a person is lost.

## Delivery discipline

- Implement on the existing PR #21 feature branch unless repository state requires a separately reviewed branch.
- Do not modify main, merge, deploy, run production migrations, or change VPS/production data without explicit approval.
- Preserve the existing PWA, offline field capture, emergency onboarding, and WebRTC Internet calls.
- Every phase needs code, tests, device evidence and a documented limitation before it is marked complete.


## G. Offline photo and field-evidence delivery over the mesh

WLMS already has browser-side offline capture foundations in this branch:
- `src/hooks/useCaptureQueue.js` stores private field-capture photo/audio Blobs in IndexedDB and uploads them when the same device is online.
- `src/lib/offlinePublicReports.js` stores public capture/damage report photo/audio Blobs in IndexedDB, uses a capture/submission ID, and retries direct server upload.
- `public/offline-sync.js` provides a Background Sync attempt for the public-report queue where the browser supports it.
- `src/lib/preparePhotoUpload.js` resizes/re-encodes images and strips embedded EXIF metadata for the relevant upload path.

These are useful existing foundations, but they currently describe same-device deferred upload. They do not yet transfer queued media from one phone to another phone, nor route media through a peer Internet gateway. Do not mark mesh photo delivery complete based on these existing queues.

Target behavior:
1. A field user captures a photo/report offline. The app saves the image Blob and report metadata locally with a stable capture ID, capture timestamp, optional GPS coordinates plus accuracy, consent record, site/team scope, and upload status.
2. The user sees an explicit local state such as `Saved on this phone — not uploaded`. The image preview remains available offline.
3. If a nearby authorized peer is available, the owner may allow the evidence package to be relayed. The package is encrypted for the authorized WLMS destination; relay phones store opaque chunks and routing metadata, not readable private evidence.
4. The mesh transfers media as bounded chunks with a manifest: capture ID, content type, byte length, SHA-256 digest, chunk size/count, expiry, and end-to-end encrypted payload. Each chunk is acknowledged; missing chunks are resumed after reconnection.
5. A relay node must enforce per-device storage quotas, per-team quotas, max media size, queue age, expiry, and low-storage safeguards. SOS metadata/text has priority over photos. Large media must never starve emergency messages.
6. The gateway phone uploads the authorized encrypted package to a dedicated authenticated WLMS media-ingest API. The server validates sender/team scope, consent, size/type, malware/content policy where applicable, digest, expiry and capture ID; then stores media privately and returns a durable receipt.
7. The origin device retains its original Blob until the server receipt and media digest are verified. Peer receipt or gateway receipt alone does not mean the server has stored the photo.
8. Server-side capture/report creation is idempotent by capture ID. If media upload succeeds but report creation fails, retry report creation without re-uploading the same media. If acknowledgement is lost, a retry returns the prior receipt rather than creating a duplicate asset/report.
9. Once the server confirms storage and record linkage, the origin and relays may delete their temporary copies according to the retention policy and user-visible queue controls. Do not silently delete the only copy before verified server receipt.
10. A media relay is always opt-in and scope-authorized. Do not relay public/community uploads, staff evidence, exact staff tracks, or sensitive species locations across teams unless the destination and permissions explicitly allow it.

Media privacy and integrity:
- Strip EXIF metadata from image copies intended for sharing; preserve GPS only in the separately consented structured location fields. Never assume image EXIF is authoritative GPS.
- Encrypt media end-to-end before handing it to untrusted relay peers. Use reviewed cryptographic libraries; do not invent cryptography.
- Verify SHA-256 after full reassembly and before server acceptance.
- Use chunk-level acknowledgements and resumable transfer; do not restart a multi-megabyte transfer from zero after a short link interruption.
- Separate image capture time, GPS fix time, relay receipt time, and server upload time.
- Provide storage usage, pending count, retry, cancel, delete-local-copy (with clear server status), and low-storage warnings.
- Avoid continuous video/CCTV forwarding over this phone mesh in the first release. First support still photos and compact report metadata; short audio evidence is a later gated addition.
- Offline photo capture does not imply a photo has reached the server. UI must distinguish local-only, relayed, gateway accepted, server stored, and linked to report.

### Photo/evidence acceptance gates

- Capture a photo in airplane mode; close/reopen the app and verify the Blob and metadata remain.
- Relay a photo from phone A through phone B to phone C with no Internet; interrupt the link mid-transfer and resume without corruption.
- Give only phone C Internet; verify C forwards the encrypted media to WLMS and the origin receives the server receipt through the mesh.
- Remove C during transfer; elect another gateway and complete upload without duplicate report/media.
- Compare SHA-256 before relay and after server reassembly.
- Verify unauthorized team members cannot decrypt or retrieve the evidence.
- Verify no photo is removed from the origin before server storage is acknowledged.
- Fill relay storage to quota; SOS messages continue to pass while lower-priority media is paused/rejected with a clear status.
- Verify media upload respects consent, private access, expiry, cancellation and retention.
- Measure transfer time, packet loss, data volume, battery and thermal impact at 25 m, 50 m and 100 m in open and dense forest conditions.

## Phase 0 audit findings (repository inspection)

Verified from the current PR branch:
- The app is a React/Vite PWA with browser service-worker/PWA update components; `package.json` has no native Android/iOS packaging or radio SDK dependency.
- Existing WebRTC calling is browser-based and Internet-signalled; it is not an offline mesh transport.
- There are at least two existing browser offline-capture paths with separate IndexedDB databases: `nepal-wildlife-field-capture/captures` and `wams-offline-reports/reports`. Both need a deliberate migration/interoperability plan before a unified evidence queue is introduced.
- The private field-capture queue currently retries uploads from the same device when online. The public report queue and service-worker sync also retry same-device uploads. Neither currently implements peer-to-peer Blob relay or Internet-gateway forwarding.
- The existing photo preparation path re-encodes images and removes EXIF from its prepared copy. The new mesh evidence package must preserve the separately consented GPS/time metadata in the report envelope and must not rely on EXIF.
- The current test script includes photo preparation tests but no native mobile, mesh, chunk-transfer, gateway, or device-level radio tests.
- Current repository evidence is insufficient to confirm a reproducible Android native build, supported device matrix, background mesh behavior, or iOS native support. These remain Phase 0 blockers.

Phase 0 next actions:
1. Inspect full PWA manifest/service-worker registration and all capture/report submit paths; document which forms use each IndexedDB queue.
2. Inspect API authentication, private media upload, capture ID idempotency and report/media linking contracts before designing a gateway endpoint.
3. Select native packaging only after compatibility review; keep the existing PWA usable and avoid introducing a new mandatory app installation until the native path is ready.
4. Prototype Android Wi-Fi Direct on two actual devices, then three-device relay; do not start with iOS or voice.
5. Add a threat model, data retention/storage budget and device capability matrix.

No native mesh, peer media relay, or gateway media upload is implemented by this document update. This remains a phased implementation target.


## Phase 0 repository audit — verified implementation contracts

The following findings were checked against the current PR branch source (not inferred from the architecture proposal):

### Existing capture paths

- Authenticated staff field captures use `src/hooks/useCaptureQueue.js` and the IndexedDB database `nepal-wildlife-field-capture` / store `captures`. The browser stores the photo Blob and optional audio Blob, then uploads through the authenticated `/api/uploads` path and invokes `fieldCapture`.
- Public wildlife photo captures and public damage reports use `src/lib/offlinePublicReports.js` and the IndexedDB database `wams-offline-reports` / store `reports`. Public photo uploads use `/api/public/uploads`; capture metadata is submitted through `/api/functions/publicCapture`; damage reports use `/api/public/reports`.
- The service worker is `public/sw.js`, registered from `src/main.jsx`. It imports `/offline-sync.js` and handles the `wams-public-report-sync` Background Sync tag. Background Sync is an enhancement only; foreground retry remains necessary.
- `src/lib/preparePhotoUpload.js` re-encodes images and strips embedded EXIF metadata. Structured GPS/time metadata must therefore remain separately recorded and consented.
- The package is currently a React/Vite PWA. Its package manifest has no Capacitor, React Native, Android Gradle, Wi-Fi Direct, Wi-Fi Aware or Nearby Connections integration. No native Android/iOS build scaffold was verified in this audit.

### Server contracts and idempotency

- `server/src/media.js` exposes authenticated `POST /api/uploads` for private uploads and consent-gated, origin-checked, rate-limited `POST /api/public/uploads` for public submissions. Upload responses include `file_uri`, `sha256` and `size_bytes`; media rows retain the digest and content type.
- Public upload is not an authenticated peer-gateway API. A mesh gateway must not reuse the public endpoint as a substitute for device/team authorization.
- `server/src/functions.js` handles authenticated `fieldCapture` and public `publicCapture`. Both require a previously stored image media asset. Capture processing checks `capture_id` against existing WildlifeObservation records and returns a duplicate result when already processed.
- The current upload and capture calls are separate operations. A lost response between upload and capture processing can leave an unlinked media asset; gateway work must define cleanup/retention and retry semantics without weakening the existing duplicate check.
- No mesh-specific enrollment, peer authorization, gateway receipt, chunk-resume, or idempotent media-ingest endpoint was verified. These must be designed and tested before a gateway implementation is exposed.

### Integration decision

Do not create a third independent photo queue and do not migrate or merge the two existing IndexedDB databases in this phase. First define a versioned, platform-neutral `FieldEvidenceRecord` contract and thin adapters over both existing queues. A native bridge may later read/write through an explicitly versioned queue interface; it must not directly mutate browser IndexedDB from native code or silently change existing queue semantics.

The minimum shared record contract is:
- immutable `capture_id` (the server idempotency key), `kind`, schema version and creation/capture timestamps;
- consent scope/version and origin user/device/team identifiers where applicable;
- structured location with coordinates, accuracy, fix timestamp and source, kept distinct from image EXIF;
- media manifest with content type, byte length, SHA-256, chunk size/count and transfer status;
- explicit lifecycle states: `saved_local`, `queued_for_relay`, `relaying`, `gateway_uploading`, `server_stored`, `needs_attention`;
- origin-retention rule: never clear the origin Blob because a peer or gateway merely received it; clear only after the server's durable receipt matches capture ID and media digest.

### Phase 0 exit criteria

- [x] Identify both existing IndexedDB queues and their owning capture flows.
- [x] Identify service-worker registration and public Background Sync behavior.
- [x] Verify private/public media upload routes, consent gates, media digest storage and capture idempotency.
- [x] Confirm native packaging and radio SDK are absent from the current package manifest.
- [ ] Review every capture form's user-visible saved/uploaded state and failure recovery before queue adapters are changed.
- [ ] Define server-side durable media receipt and orphan-upload retention policy.
- [ ] Approve an Android packaging strategy and test on at least two physical Android devices.

These checks complete source-level discovery only. They do not mean the mesh, native bridge, gateway, or field-device tests are implemented.


## Phase 1A — shared field-evidence adapter foundation

Implemented on the feature branch:
- `src/lib/fieldEvidenceRecord.js` defines versioned schema v1 and a pure adapter for existing staff and public queue records.
- The adapter preserves the original stable capture/submission ID, references existing Blob objects without copying or deleting them, carries consent metadata when it exists, and keeps GPS unavailable when no valid coordinate pair exists.
- The lifecycle state machine prevents a record from reaching `server_stored` directly from peer relay. It must pass through `gateway_uploading`; terminal server storage cannot be reversed.
- `src/lib/fieldEvidenceRecord.test.js` tests staff/public adaptation, stable IDs, absent GPS, invalid inputs, Blob preservation and receipt-gated transitions.
- The root test script now includes the new contract tests.

Important scope boundary: this is a pure adapter and contract foundation, not yet wired into either live queue. It does not change IndexedDB databases, existing upload paths, server APIs, or production behavior. No mesh transport or gateway has been implemented by this change.

### Phase 1A acceptance gates
- [x] Versioned shared evidence contract exists.
- [x] Staff and public queue adapters preserve source IDs and Blob references.
- [x] Missing GPS remains explicitly unavailable.
- [x] Server-stored state requires gateway-uploading state.
- [x] Contract tests added to the normal test command.
- [ ] GitHub CI for this commit passes.
- [ ] Review adapter behavior against every capture form and consent flow before wiring it into runtime queues.


## Phase 1B — web/native communication bridge boundary

Implemented on the feature branch:
- `src/lib/communicationBridge.js` defines a version-1 boundary for capability discovery, nearby discovery, peer connection, bounded envelope handoff and discovery shutdown.
- Ordinary browser/PWA mode explicitly reports native radio unavailable and returns `NATIVE_BRIDGE_UNAVAILABLE`; it never simulates a successful peer connection.
- `src/lib/communicationBridge.test.js` covers PWA fallback, invalid peer/message inputs and the versioned native bridge contract.
- A decision record at `docs/adr/ADR-0001-capacitor-native-communication-bridge.md` selects Capacitor as the Android-host candidate while keeping native dependency adoption gated by lockfile/build/device validation.

Scope: the native Kotlin plugin, Capacitor Android host, Wi-Fi Direct discovery, peer authentication and actual radio data transfer are not implemented yet. This bridge is the web/native interface boundary only.


## Phase 2A — transport-independent bounded mesh routing core

Implemented on the feature branch:
- `src/lib/meshProtocol.js` validates a versioned immutable signed-envelope shape and bounded mutable relay metadata.
- Signature verification is injected as a required verifier callback. This code does not implement cryptography, issue keys, or claim cryptographic authentication until a reviewed native crypto implementation is wired.
- The router supports controlled team/device/broadcast delivery decisions, hop-budget decrement, visited-node loop prevention, duplicate suppression and expiry checks.
- Signed envelope contents remain unchanged while relay metadata advances independently.
- `BoundedMeshQueue` enforces item/byte limits, expiry, duplicate suppression and SOS-first queue ordering.
- Focused tests cover verifier-required behavior, invalid/expired frames, loop/duplicate prevention, bounded forwarding, delivery and SOS priority. The tests are included in the normal test command.

Scope boundary: this is a deterministic protocol/routing core and in-memory queue, not durable encrypted storage or a working phone-to-phone transport. The production implementation must persist the queue in native encrypted storage, use reviewed cryptographic key management, enforce server-issued device/team authorization and perform real radio integration before field use. A valid callback in unit tests is only a test seam, not proof of cryptographic security.


## Phase 2B — resumable media chunk protocol

Implemented on the feature branch:
- `src/lib/mediaChunkTransfer.js` creates a bounded manifest and binary chunks for a local Blob.
- Each chunk carries a transfer ID, zero-based index, bytes and digest; the manifest binds total bytes, chunk size/count, content type, expiry and whole-file digest.
- The receiver accepts out-of-order chunks, verifies each chunk before accepting it, treats repeated chunks idempotently, reports missing indexes for resume, and verifies the reconstructed file digest before returning a Blob.
- File size, chunk size, chunk count and expiry are bounded. The default maximum is 25 MiB per file and 256 KiB per chunk; these are protocol limits, not claims about actual radio throughput.
- SHA-256 generation and verification are injected. The module intentionally does not implement cryptography or pretend a test digest is production SHA-256.
- Focused tests cover splitting, out-of-order receipt, duplicate chunks, resume indexes, corrupted chunks, expiry, size limits and final digest mismatch.

Scope boundary: current assembler is in-memory and does not persist partial chunks across app restarts. The Android host must implement encrypted durable chunk storage, authenticated peer binding, battery-aware background transfer and explicit origin retention until a verified server media receipt. No existing staff/public IndexedDB queue or server upload endpoint has been changed.


## Emergency SOS encryption and key governance

The proposed cryptographic construction, device enrollment, response-team key lifecycle, offline revocation limits, failure policy and implementation gates are specified in [ADR-0002](adr/ADR-0002-sos-crypto-key-management.md). This is a design gate only: the current SOS module still requires an injected encryption adapter, and no real encryption, signing, key storage, responder enrollment or revocation service is implemented.


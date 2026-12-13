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

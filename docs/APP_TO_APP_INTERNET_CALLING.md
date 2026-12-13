# WLMS App-to-App Internet Voice Calling

## Scope

WLMS provides authenticated, audio-only App-to-App voice calls between users who have explicitly enabled the `app_call` consent channel. Calls use WebRTC media with WebSocket signalling over the existing Fastify API. This is internet calling, not PSTN/SIM telephony and not WhatsApp calling.

## User experience

- First-run Emergency Communication onboarding presents a separate opt-in for "WLMS internet voice calls".
- Users can change or withdraw this permission later in Emergency Communication settings.
- The Calls page lists active WLMS accounts in the same site/team scope that have enabled call reception.
- Online presence is shown. Users can call only an online contact.
- Incoming call UI is global across authenticated app routes while the app's WebSocket connection remains alive.
- Audio-only call controls include accept, decline, mute and hang up.
- Call history stores participants, state and timestamps; audio and SDP/ICE signalling are not stored.
- Microphone permission is requested only when placing or accepting a call.

## Technical architecture

- WebRTC `RTCPeerConnection` carries encrypted browser media (DTLS-SRTP).
- Fastify WebSocket performs authenticated signalling for invite, accept, reject, offer, answer, ICE candidate and hang-up.
- PostgreSQL stores call metadata and event audit records. SDP and ICE candidates are forwarded live and not persisted.
- Presence and signalling fan-out currently use process memory. This is suitable only for a single API process. A multi-instance deployment must use a shared Redis/WebSocket presence adapter and sticky routing before scaling horizontally.
- STUN is configured through `WLMS_STUN_URL`; default is a public STUN service.
- TURN relay is optional in code but strongly recommended for reliable calls across carrier-grade NAT and restrictive mobile networks.

## TURN configuration

Set these server-side environment variables after deploying a TURN service such as coturn:
- `WLMS_TURN_URL`: comma-separated TURN/TURNS URLs, for example `turn:turn.example.org:3478?transport=udp,turns:turn.example.org:5349?transport=tcp`.
- `WLMS_TURN_SHARED_SECRET`: long random shared secret matching coturn's `static-auth-secret`.
- `WLMS_STUN_URL`: optional STUN URL.

The API issues short-lived HMAC-SHA1 REST credentials tied to the authenticated user (one-hour expiry). The shared secret is never returned to the browser. Do not configure permanent TURN usernames/passwords in frontend code. Production firewall, TLS certificate, UDP relay range, abuse limits, bandwidth monitoring and availability must be reviewed before enabling TURN.

## Important mobile/PWA limitations

- The app must be open and the authenticated call WebSocket must be alive to receive a call in this increment.
- Mobile operating systems may suspend WebSockets when the PWA is backgrounded or the device is locked. A future push-to-open/call-notification bridge is required for dependable background ringing; browser push cannot guarantee that a call is answered.
- The browser requires HTTPS, microphone permission and a compatible WebRTC implementation.
- Some networks will fail without TURN. The API reports whether a TURN relay is configured.
- The first implementation is audio-only; no video, group calls, PSTN bridge or call recording.
- No call audio is recorded. Only call metadata and lifecycle events are retained.
- Calls must not be used as the only emergency channel. WLMS is not a replacement for official emergency services.

## Consent and access safeguards

- Caller and callee must have an active account and explicit `app_call` consent.
- Contacts are limited to users within the same site/team scope (administrators may contact across scopes).
- Only participants may signal or terminate a call.
- WebSocket origin and session cookie are validated; the session version is checked against the current account.
- Signalling payloads are size-bounded and rate-limited.
- One active call per user is enforced by database uniqueness constraints.
- No arbitrary external phone numbers can be dialled.

## Presence privacy boundary

- Online/offline presence is disclosed only between users who share at least one authorized site/team, or where either participant is an administrator under the same contact-discovery policy.
- Presence broadcasts and initial online snapshots use the same scope check; unrelated teams do not receive another team's user identifiers or online state.
- Presence authorization is evaluated from the current authenticated account profile and held only in process memory; site/team membership changes take effect after reconnect in this single-process implementation. A future shared presence adapter must preserve the same authorization rule.
- The Calls contact list intentionally exposes only the minimum identity fields needed to select an opted-in WLMS contact. Presence is not a public or global directory.

## Validation and release gates

- Unit tests cover WebRTC signal shape and payload-size validation.
- CI must pass backend tests, frontend lint/typecheck and production build.
- Browser-to-browser test on two real devices, same Wi-Fi.
- Android mobile-data-to-Wi-Fi test and two different carrier NAT test with TURN.
- Permission denied, microphone busy, peer busy, no answer, disconnect, refresh and session-revocation tests.
- Load/abuse review and privacy/security review.
- Production TURN configuration and explicit deployment approval are required before enabling this on the live VPS.

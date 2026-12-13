# ADR-0002: Emergency SOS encryption and response-team key lifecycle

- Status: Proposed security design; cryptographic implementation is not yet authorized by this ADR.
- Date: 2026-12-13
- Scope: WLMS emergency SOS payloads relayed over the offline field mesh.

## Security objectives

1. Only currently authorized response-team members can decrypt an SOS addressed to that team.
2. Intermediate phones and gateways can route an SOS but cannot read its message or optional location.
3. A sender's identity and the envelope metadata are authenticated; relays cannot silently alter the destination, priority, expiry, or ciphertext.
4. A revoked, expired, unknown, or wrong-team key fails closed. There is no plaintext fallback.
5. Offline operation is supported using previously provisioned, signed key material, with bounded validity and explicit revocation synchronization when connectivity returns.
6. Key rotation must not make an in-flight SOS silently disappear; the sender retains its local copy until a verifiable server receipt is obtained.

## Minimal SOS content

The encrypted plaintext contains only:
- schema version and unique event ID;
- SOS event type;
- authorized response-team ID;
- event timestamp;
- optional short user-entered message;
- optional location, only if the user explicitly selected location in that SOS action and the operating system currently grants location access.

Do not include contacts, unrelated messages, other users' locations, account profile data, or broad device history. The routing envelope may expose only the minimum fields needed to forward the packet (opaque message ID, destination team/key version, SOS priority, expiry and protocol version).

## Candidate cryptographic construction — requires independent review

Evaluate a maintained libsodium implementation rather than writing primitives:
- Recipient confidentiality: libsodium sealed-box construction (Curve25519-based public-key encryption) to a response-team public encryption key.
- Sender authenticity: detached signature over a canonical, versioned envelope using a separately provisioned signing identity (Ed25519 where supported by the selected library).
- Canonical serialization: a strictly specified deterministic encoding; reject duplicate keys, unknown critical fields, malformed encodings, oversized payloads and unsupported versions.
- Key identifiers: include a non-secret key ID and algorithm-suite ID so responders can select the correct private key without exposing key material.
- Integrity: rely on the selected authenticated cryptographic construction and signature verification; do not add custom cryptographic composition.

This is a candidate, not a final algorithm approval. Before implementation, verify the exact library, native Android packaging, maintenance/security history, license, supported Android ABIs, interoperability vectors, and independent cryptographic review. Do not mix WebCrypto, Java crypto and native library encodings without test vectors.

## Key ownership and lifecycle

### Device enrollment
- Bind a device signing identity to an authenticated WLMS account, device enrollment record and authorized team membership.
- Enrollment must be approved by the server-side identity service; never trust a client-supplied team ID or role as proof of authorization.
- Private keys must never be sent to the server, logs, analytics, mesh peers or JavaScript UI state.
- Android private-key protection must use Android Keystore-backed protection. If the chosen curve/key type is not directly supported by Keystore, generate the library key locally and protect its stored bytes with a Keystore-backed wrapping key. Document backup/restore and device migration behavior.
- A rooted/compromised device cannot be treated as a trusted endpoint; expose device revocation and incident response.

### Response-team keys
- Provision a signed team public-key bundle containing team ID, key ID, algorithm suite, validity interval, key status and issuer signature.
- Cache only verified bundles for offline SOS. Enforce expiry and signed policy limits; do not invent a local grace period.
- Keep response-team private decryption keys in an approved responder key store/device security boundary. Do not distribute private keys to ordinary mesh participants.
- Support overlapping active/retiring keys during rotation. Retiring keys may decrypt already-issued in-flight SOS only for a bounded, reviewed period.
- Revocation is authoritative when a fresh signed revocation list is available. Offline devices cannot learn a new revocation instantly; show key-status freshness and use short-lived signed bundles to bound this exposure.
- Loss of a responder device requires revoking its key and re-enrolling a replacement.

## SOS behavior and delivery receipts

- Routine mesh consent is not a prerequisite for a user-initiated SOS.
- SOS itself is the explicit action. Location is optional and independently selected in that action; OS permission denial never blocks the SOS.
- No break-glass access to unrelated user data.
- Prioritize SOS over media and routine synchronization; use bounded retries, expiry, duplicate suppression and hop limits.
- Distinguish local creation, peer relay, gateway acceptance, server acknowledgement and human response-team acknowledgement.
- A peer or gateway receipt is not proof that the server stored the event.
- Retain the origin copy until the server returns a verifiable, event-bound acknowledgement.
- Never claim delivery or human acknowledgement from a transport-level send success.

## Failure policy

Fail closed for missing crypto adapter, unknown key, invalid signature, wrong team, expired bundle, revoked key, malformed envelope, clock-policy violation or unsupported algorithm suite. Do not downgrade to plaintext or silently drop the user's SOS; retain it locally, display a clear actionable state, and continue permitted retries to authorized peers.

## Implementation gates

1. Threat model and independent security review approve the exact cryptographic suite and canonical wire format.
2. Native Android host and Keystore integration build reproducibly.
3. Cross-language test vectors pass for Android sender, Android relay and responder decryptor.
4. Negative tests cover wrong team, altered metadata, forged sender, replay, expiry, revoked/unknown keys, key rotation and malformed ciphertext.
5. Physical-device tests verify offline provisioning, screen lock, process death, reboot, lost device and reconnect behavior.
6. Server endpoints and durable key/revocation storage are reviewed before integration.
7. Production activation requires separate explicit release approval.

## Current implementation status

The current `prepareEmergencyMeshEnvelope` function is only a fail-closed interface contract. It accepts an injected encryption function so the SOS workflow can be tested without inventing cryptography. It does not implement encryption, signatures, key storage, responder enrollment, key rotation, revocation or delivery receipts. The test adapter is a mock and must never be used in production.

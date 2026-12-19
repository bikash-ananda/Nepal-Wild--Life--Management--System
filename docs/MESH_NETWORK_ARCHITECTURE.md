# Offline Android and mesh network architecture

## Current status

The current main client is a React/Vite PWA. The main package does not include a native Android Wi-Fi Direct bridge, Android Keystore transport, peer discovery, multi-hop forwarding or gateway synchronization. The offline capture queue stores reports locally and syncs directly when Internet returns; it is not a mesh network.

server/src/p2p-tunnel.js and the optional dh-fwd service are for camera control connectivity over a fixed private bridge/port range. That camera tunnel is not phone-to-phone communication.

PR #31 contains an open branch with Photo/AI/Mesh architecture material and additional code/config changes. It has not been accepted as working Android mesh evidence.

## Safe target architecture

Native Kotlin bridge with platform permission checks and Keystore-backed identity → authenticated peer discovery → encrypted store-and-forward envelope with expiry, unique ID and acknowledgement → bounded retry/duplicate suppression → authorized Internet gateway → server validation/audit. Start with an SOS and optional location sharing; do not relay private photos without explicit sender consent. Prefer established audited platform/crypto libraries; do not invent cryptography.

## Required real-device gates

1. Enroll/revoke devices and verify identity/key recovery policy.
2. Send encrypted two-phone SOS with expiry, location consent, ACK/retry, duplicate suppression and offline persistence.
3. Verify permissions, battery behavior, phone reboot and stale-device handling.
4. Test multi-hop with at least three devices, forwarding limits, loops, partial connectivity and gateway synchronization.
5. Confirm expected range only as measured per site; 100 m is a target, not a guarantee.
6. Record OS/device versions, packet/message evidence, security review and failure results.

Until then mesh is planned, not implemented or field verified.

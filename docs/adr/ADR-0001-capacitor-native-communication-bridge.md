# ADR-0001: Capacitor host with a versioned native communication bridge

- Status: Accepted for prototype evaluation; production adoption remains gated by device tests.
- Date: 2026-12-13
- Scope: WLMS offline phone-to-phone communication only.

## Context

WLMS is currently a React/Vite PWA. Browser APIs do not provide dependable control of Android Wi-Fi Direct/Wi-Fi Aware discovery, peer sockets, lifecycle and background execution. Replacing the PWA would regress the existing web install path and offline capture behavior.

## Decision

Evaluate Capacitor as a native Android host for the existing React/Vite app, with a small custom Android plugin implemented in Kotlin. The web UI communicates only through a versioned WLMSNativeCommunication bridge contract. Keep the PWA fully functional for existing online and same-device offline features.

Android transport order:
1. Wi-Fi Direct as the first prototype transport.
2. Wi-Fi Aware only when the device and OS advertise support.
3. Nearby Connections only as an optional adapter after dependency, license, distribution and device compatibility review.

The application-layer mesh router remains transport-independent. Transport discovery and one-hop connections do not themselves provide multi-hop mesh.

## Bridge contract

The current web-side contract is src/lib/communicationBridge.js, version 1. A native implementation may expose capability discovery, start/stop discovery, peer connection and bounded envelope transfer. The bridge must return explicit unsupported/error results; it must not silently fall back to simulated success.

## Security and lifecycle requirements

- Require authenticated WLMS device enrollment and team authorization before forwarding protected data.
- Do not expose arbitrary network proxying or general VPN behavior.
- Use reviewed cryptographic libraries and authenticated encryption; never implement custom cryptography.
- Respect Android runtime permissions, battery restrictions and foreground-service requirements. Surface when the OS suspends or stops discovery.
- Do not promise discovery while force-stopped, powered off, permission-revoked or OS-restricted.
- Keep user consent controls separate for presence, location, relay and Internet gateway.
- No continuous location tracking by default.

## Why not add the native wrapper dependency immediately?

The repository has no native build scaffold or lockfile change prepared in this branch. A dependency-only edit would not prove that Android Gradle builds, the current PWA routes and service worker coexist, or that the app can be installed on target devices. First verify the project's package manager/lockfile and build environment, then add Capacitor and generate the Android host as a controlled, testable change.

## Exit criteria before calling Phase 1 native transport complete

- Capacitor Android host builds reproducibly from a clean checkout.
- Existing web/PWA build and tests remain green.
- App installs and upgrades on at least two physical Android devices.
- Wi-Fi Direct discovery and authenticated one-to-one connection work on those devices.
- Permission denial/revocation, reconnect, screen lock, app background and force-stop behavior are measured and surfaced.
- No native radio capability is reported by ordinary browser/PWA mode.
- No production server integration until later gateway phase and explicit release approval.


## Version compatibility decision

Pin the first host evaluation to Capacitor **8.7.1** rather than adopting the newer v9 line immediately. The current repository CI uses Node.js 22; the official Capacitor v8 support policy requires Node 22 and Android Studio 2025.2.1 or newer, while v9 requires Node 24 and a newer Android Studio baseline. This avoids an unrelated Node/toolchain migration while preserving a supported Capacitor line. Re-evaluate the pin before release and update all Capacitor packages together.

The first Kotlin plugin boundary now exists at `native/android/WLMSNativeCommunicationPlugin.kt`. It reports an installed bridge with no radio transport and rejects discovery/connect/send as not implemented. It is not yet copied into a generated Android project, registered in `MainActivity`, or compiled. The generated host and Android CI build remain the next gate.


## First native foundation increment

- Added `capacitor.config.json` using the intended WLMS app identity `np.info.wildlifemanagement` and the Vite `dist` output.
- Added `scripts/bootstrap-android.sh`, pinning Capacitor core/CLI/Android to 8.7.1 and Kotlin Gradle plugin to 2.2.20. It checks Node 22+, generates the Android host, registers the Kotlin bridge and runs `assembleDebug`. It does not change the existing app package manifest or lockfile.
- Added a GitHub Actions Android debug-build workflow that uses the same bootstrap script and publishes the APK as a short-lived artifact.
- Added the Kotlin plugin source and registered-plugin JS bridge support. The native shell advertises no transport; radio operations reject with `NATIVE_TRANSPORT_NOT_IMPLEMENTED`.

The generated Android project is currently built in CI as an artifact and is not committed under `android/`. This is a reproducible generation path, not yet a verified successful Android build. The new workflow must pass before this increment is considered build-validated; physical installation and two-device tests remain separate gates.

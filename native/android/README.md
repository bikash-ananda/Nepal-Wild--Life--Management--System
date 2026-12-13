# WLMS Android native communication plugin

This directory contains the first Kotlin implementation boundary for the
Capacitor Android host.

## Pinned host target

- Capacitor 8.7.1 (stable v8 line)
- Node.js 22 or later
- Android API 24+ (Capacitor 8 minimum)
- Android Studio 2025.2.1 or later

The repository's current frontend CI already uses Node 22, so Capacitor 8 is
the compatible major line. Do not move to Capacitor 9 without deliberately
upgrading CI/runtime to Node 24 and reviewing the Android toolchain.

## Reproducible generation

Run `bash scripts/bootstrap-android.sh` from any directory in a Node.js 22+
environment with Android SDK, JDK 21 and Gradle download access. The script
installs the exact Capacitor 8.7.1 packages without changing the existing WLMS
package manifest or lockfile, builds the web bundle, generates the Android
host, enables Kotlin, copies this plugin and registers it in `MainActivity`.
The CI workflow runs the same script and publishes a short-lived debug APK
artifact. The generated `android/` project is currently a build artifact, not
a committed native project directory.

The JavaScript bridge must be wired to Capacitor's registered plugin before
the Android host can call these methods. Do not expose a raw
`addJavascriptInterface` object as a shortcut.

## Deliberate current behavior

- `getCapabilities` reports the native bridge but zero available transports.
- Discovery, connection and sending reject with
  `NATIVE_TRANSPORT_NOT_IMPLEMENTED`.
- Stop is an idempotent no-op.
- No Wi-Fi permissions are requested yet.
- No radio, encryption, key storage, or peer transfer is claimed as complete.

This fail-closed placeholder is intentional. It prevents the UI from
mistaking a native shell for a working mesh network.

## Build gate

This source is not yet part of a generated Android Gradle project and has not
been compiled against the Capacitor Android SDK. The next native-host increment
must add the pinned Capacitor dependencies, generated Android project,
Kotlin plugin registration, and an Android CI build before transport work.

# WLMS Android native communication and crypto foundation

This directory contains the Kotlin Capacitor plugin for the WLMS Android host.

## Pinned host and crypto dependencies

- Capacitor 8.7.1
- Kotlin Gradle plugin 2.2.20
- Google Tink Android 1.24.0 (Apache License 2.0)
- Node.js 22 or later
- JDK 21
- Android API 24+ (Capacitor 8 minimum)
- Android Studio 2025.2.1 or later

The frontend CI baseline uses Node 22, so Capacitor 8 is the compatible major
line. Do not move to Capacitor 9 without deliberately upgrading CI/runtime to
Node 24 and reviewing the Android toolchain.

## Reproducible generation and build

Run `bash scripts/bootstrap-android.sh` from any directory in a Node.js 22+
environment with Android SDK, JDK 21 and Gradle download access. The script
installs the exact Capacitor packages without changing the existing WLMS
package manifest or lockfile, builds the web bundle, generates the Android
host, enables Kotlin, adds the pinned Tink Android dependency, copies this
plugin and registers it in `MainActivity`.

GitHub Actions run `49060030404` completed successfully, including
`assembleDebug` and upload of the `wlms-android-debug-apk` artifact. The
generated `android/` project remains a build artifact, not a committed native
project directory. The debug APK has not yet been installed and tested on a
physical phone.

## Implemented native crypto-storage foundation

- `getCryptoCapabilities` reports the Tink version, Android Keystore support,
  whether the local storage key exists, and explicitly reports that SOS
  end-to-end encryption is not yet available.
- `initializeCryptoStorage` creates a non-exportable AES-256-GCM key through
  Tink's Android Keystore integration if absent, then verifies an AEAD
  encrypt/decrypt self-test with associated data.
- Existing key aliases are never overwritten.
- If Keystore initialization or self-test fails, the method fails closed.
- The native plugin creates a separate Ed25519 signing keyset and X25519 HPKE keyset, wrapping both at rest with Android Keystore AEAD.
- The Ed25519 public SPKI is exposed for server enrollment; a one-use enrollment challenge is signed inside the native plugin. Private key material is never returned to JavaScript.
- This is a device-enrollment proof foundation, not yet response-team key trust verification or SOS end-to-end encryption.

## Deliberate current limitations

- Native bridge is installed, but radio transport is unavailable.
- Discovery, connection and sending reject with
  `NATIVE_TRANSPORT_NOT_IMPLEMENTED`.
- No Wi-Fi Direct/Wi-Fi Aware permissions or radio operations are enabled.
- Keystore storage self-test is not proof of hardware-backed storage on every
  device and is not end-to-end encryption.
- Device identity enrollment, HPKE recipient keys, sender signatures,
  signed team-key bundles, key rotation/revocation and SOS delivery receipts
  remain separate implementation gates.
- The Android build pins only the offline issuer public SPKI through `WLMS_RESPONSE_TEAM_ISSUER_PUBLIC_KEY_SPKI`; the issuer private key is never embedded.
- Native Tink verification checks signed response-team key bundles and signed 24-hour revocation snapshots. If no trust anchor is configured, verification fails closed.
- The web bridge never simulates native crypto success in a browser/PWA.

## Required next verification

1. Run the updated Android CI build with the pinned Tink dependency.
2. Install the APK on supported physical Android devices and verify the
   Keystore self-test, including reboot and app restart.
3. Implement encrypted local keyset persistence and device signing identity.
4. Implement response-team HPKE key provisioning, signature verification,
   rotation/revocation and cross-language test vectors before SOS delivery.


## Device enrollment integration

The `/device-security` page obtains the native public Ed25519 SPKI, requests a single-use server challenge, asks the native plugin to sign the canonical challenge message, and submits only the public key and proof to the existing WLMS Device Registry. The private signing keyset stays inside the Android Keystore-wrapped native storage boundary. Physical-device enrollment and reboot/restart tests are still required.


## Offline issuer trust anchor

Set the same public SPKI base64 value in the server environment and GitHub Actions secret `WLMS_RESPONSE_TEAM_ISSUER_PUBLIC_KEY_SPKI`. The Android build embeds only this public key as a BuildConfig constant. The private issuer key remains offline and is used only by the issuer script. Builds without the secret remain usable for non-SOS features, but native key-bundle/revocation verification fails closed.

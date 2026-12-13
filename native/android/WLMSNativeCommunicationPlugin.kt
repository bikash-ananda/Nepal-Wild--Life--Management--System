package np.wlms.nativecommunication

import android.os.Build
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.crypto.tink.Aead
import com.google.crypto.tink.PublicKeySign
import com.google.crypto.tink.signature.SignatureKeyTemplates
import com.google.crypto.tink.proto.Ed25519PublicKey
import org.json.JSONObject
import com.google.crypto.tink.integration.android.AndroidKeystore
import java.security.GeneralSecurityException

/**
 * Native boundary for WLMS offline communications.
 *
 * Radio transport is deliberately unavailable until Wi-Fi Direct is
 * implemented and tested. Crypto storage is a separate foundation: it proves
 * that a Tink AEAD key can be created and used through Android Keystore.
 * This is not yet SOS end-to-end encryption or responder key management.
 */
@CapacitorPlugin(name = "WLMSNativeCommunication")
class WLMSNativeCommunicationPlugin : Plugin() {

    @PluginMethod
    fun getCapabilities(call: PluginCall) {
        val result = JSObject().apply {
            put("bridge_version", 1)
            put("platform", "android")
            put("available", true)
            put("radio_available", false)
            put("transports", JSArray())
            put("reason", "Native bridge installed; no radio transport is enabled yet.")
        }
        call.resolve(result)
    }

    @PluginMethod
    fun getCryptoCapabilities(call: PluginCall) {
        val supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
        val initialized = if (supported) {
            try {
                AndroidKeystore.hasKey(STORAGE_KEY_ALIAS)
            } catch (_: GeneralSecurityException) {
                false
            }
        } else {
            false
        }
        call.resolve(JSObject().apply {
            put("library", "Google Tink Android")
            put("library_version", TINK_VERSION)
            put("android_keystore_supported", supported)
            put("storage_key_initialized", initialized)
            put("e2e_encryption_available", false)
            put(
                "reason",
                if (!supported) {
                    "Android Keystore requires API 23 or newer."
                } else {
                    "SOS end-to-end encryption requires enrolled device identities and verified response-team keys."
                },
            )
        })
    }

    @PluginMethod
    fun initializeCryptoStorage(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.reject("Android Keystore requires API 23 or newer.", "ANDROID_KEYSTORE_UNAVAILABLE")
            return
        }
        try {
            // Never regenerate an existing alias: doing so would destroy access
            // to any keyset previously wrapped by this storage key.
            if (!AndroidKeystore.hasKey(STORAGE_KEY_ALIAS)) {
                AndroidKeystore.generateNewAes256GcmKey(STORAGE_KEY_ALIAS)
            }
            val aead: Aead = AndroidKeystore.getAead(STORAGE_KEY_ALIAS)
            val plaintext = SELF_TEST_PLAINTEXT
            val aad = SELF_TEST_AAD
            val ciphertext = aead.encrypt(plaintext, aad)
            val recovered = aead.decrypt(ciphertext, aad)
            if (!plaintext.contentEquals(recovered)) {
                call.reject("Android Keystore AEAD self-test did not round-trip.", "CRYPTO_STORAGE_SELF_TEST_FAILED")
                return
            }
            call.resolve(JSObject().apply {
                put("ok", true)
                put("storage", "android-keystore")
                put("algorithm", "AES-256-GCM")
                put("self_test_passed", true)
                put("e2e_encryption_available", false)
            })
        } catch (error: Exception) {
            // Do not log key material or exception payloads into JavaScript.
            call.reject("Secure crypto storage could not be initialized.", "CRYPTO_STORAGE_UNAVAILABLE")
        }
    }

    @PluginMethod
    fun initializeDeviceIdentity(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.reject("Android Keystore requires API 23 or newer.", "ANDROID_KEYSTORE_UNAVAILABLE")
            return
        }
        try {
            val result = loadOrCreateDeviceIdentity()
            call.resolve(JSObject().apply {
                put("ok", true)
                put("storage", "android-keystore-wrapped-tink-keysets")
                put("signing_public_key_spki", result.signingPublicKeySpki)
                put("signing_fingerprint", result.signingFingerprint)
                put("hpke_public_keyset", result.hpkePublicKeyset)
                put("hpke_fingerprint", result.hpkeFingerprint)
                put("private_key_material_exported", false)
                put("private_keysets_persisted", true)
                put("e2e_encryption_available", false)
            })
        } catch (_: Exception) {
            call.reject("Device identity could not be securely initialized or loaded.", "DEVICE_IDENTITY_STORAGE_FAILED")
        }
    }

    @PluginMethod
    fun getDeviceEnrollmentIdentity(call: PluginCall) {
        try {
            val identity = loadOrCreateDeviceIdentity()
            call.resolve(JSObject().apply {
                put("ok", true)
                put("publicKeySpki", identity.signingPublicKeySpki)
                put("fingerprint", identity.signingFingerprint)
                put("platform", "android")
            })
        } catch (_: Exception) {
            call.reject("Device signing identity could not be loaded.", "DEVICE_IDENTITY_UNAVAILABLE")
        }
    }

    @PluginMethod
    fun signDeviceEnrollmentChallenge(call: PluginCall) {
        try {
            val userId = call.getString("userId") ?: throw GeneralSecurityException("Missing user ID.")
            val challengeId = call.getString("challengeId") ?: throw GeneralSecurityException("Missing challenge ID.")
            val nonce = call.getString("nonce") ?: throw GeneralSecurityException("Missing challenge nonce.")
            val fingerprint = call.getString("fingerprint") ?: throw GeneralSecurityException("Missing key fingerprint.")
            val expiresAt = call.getString("expiresAt") ?: throw GeneralSecurityException("Missing challenge expiry.")
            val identity = loadOrCreateDeviceIdentity()
            if (fingerprint != identity.signingFingerprint) throw GeneralSecurityException("Device fingerprint mismatch.")
            val message = listOf("WLMS_DEVICE_ENROLL_V1", userId, challengeId, nonce, fingerprint, expiresAt)
                .joinToString("\n").toByteArray(Charsets.UTF_8)
            val signingFile = java.io.File(context.filesDir, SIGNING_KEYSET_FILE)
            val storageAead = AndroidKeystore.getAead(STORAGE_KEY_ALIAS)
            val signingJson = String(storageAead.decrypt(signingFile.readBytes(), SIGNING_KEYSET_AAD), Charsets.UTF_8)
            val signingHandle = com.google.crypto.tink.TinkJsonProtoKeysetFormat.parseKeyset(
                signingJson, com.google.crypto.tink.InsecureSecretKeyAccess.get(),
            )
            val signature = signingHandle.getPrimitive(PublicKeySign::class.java).sign(message)
            if (signature.size != 64) throw GeneralSecurityException("Expected raw 64-byte Ed25519 signature.")
            call.resolve(JSObject().apply {
                put("signature", Base64.encodeToString(signature, Base64.NO_WRAP))
                put("fingerprint", identity.signingFingerprint)
            })
        } catch (_: Exception) {
            call.reject("Device enrollment challenge could not be signed.", "DEVICE_ENROLLMENT_SIGNING_FAILED")
        }
    }

    private data class DeviceIdentity(
        val signingPublicKeySpki: String,
        val signingFingerprint: String,
        val hpkePublicKeyset: String,
        val hpkeFingerprint: String,
    )

    @Synchronized
    private fun loadOrCreateDeviceIdentity(): DeviceIdentity {
        com.google.crypto.tink.config.TinkConfig.register()
        val directory = context.filesDir
        val signingFile = java.io.File(directory, SIGNING_KEYSET_FILE)
        val hpkeFile = java.io.File(directory, HPKE_KEYSET_FILE)
        val hasSigning = signingFile.exists()
        val hasHpke = hpkeFile.exists()
        if (hasSigning != hasHpke) {
            throw GeneralSecurityException("Incomplete persisted device identity; refusing key regeneration.")
        }

        if (!AndroidKeystore.hasKey(STORAGE_KEY_ALIAS)) {
            AndroidKeystore.generateNewAes256GcmKey(STORAGE_KEY_ALIAS)
        }
        val storageAead = AndroidKeystore.getAead(STORAGE_KEY_ALIAS)
        val signingHandle: com.google.crypto.tink.KeysetHandle
        val hpkeHandle: com.google.crypto.tink.KeysetHandle
        if (hasSigning) {
            val signingJson = String(
                storageAead.decrypt(signingFile.readBytes(), SIGNING_KEYSET_AAD),
                Charsets.UTF_8,
            )
            val hpkeJson = String(
                storageAead.decrypt(hpkeFile.readBytes(), HPKE_KEYSET_AAD),
                Charsets.UTF_8,
            )
            signingHandle = com.google.crypto.tink.TinkJsonProtoKeysetFormat.parseKeyset(
                signingJson, com.google.crypto.tink.InsecureSecretKeyAccess.get(),
            )
            hpkeHandle = com.google.crypto.tink.TinkJsonProtoKeysetFormat.parseKeyset(
                hpkeJson, com.google.crypto.tink.InsecureSecretKeyAccess.get(),
            )
        } else {
            val newSigning = com.google.crypto.tink.KeysetHandle.generateNew(
                SignatureKeyTemplates.ED25519WithRawOutput,
            )
            val newHpke = com.google.crypto.tink.KeysetHandle.generateNew(
                com.google.crypto.tink.KeyTemplates.get("DHKEM_X25519_HKDF_SHA256_HKDF_SHA256_AES_256_GCM"),
            )
            val signingJson = com.google.crypto.tink.TinkJsonProtoKeysetFormat.serializeKeyset(
                newSigning, com.google.crypto.tink.InsecureSecretKeyAccess.get(),
            )
            val hpkeJson = com.google.crypto.tink.TinkJsonProtoKeysetFormat.serializeKeyset(
                newHpke, com.google.crypto.tink.InsecureSecretKeyAccess.get(),
            )
            writeEncryptedKeyset(signingFile, storageAead.encrypt(signingJson.toByteArray(Charsets.UTF_8), SIGNING_KEYSET_AAD))
            try {
                writeEncryptedKeyset(hpkeFile, storageAead.encrypt(hpkeJson.toByteArray(Charsets.UTF_8), HPKE_KEYSET_AAD))
            } catch (error: Exception) {
                signingFile.delete()
                throw error
            }
            signingHandle = newSigning
            hpkeHandle = newHpke
        }

        // Force primitive construction before reporting the persisted keys as usable.
        signingHandle.getPrimitive(com.google.crypto.tink.PublicKeySign::class.java)
        hpkeHandle.getPrimitive(com.google.crypto.tink.HybridDecrypt::class.java)
        val signingPublicJson = com.google.crypto.tink.TinkJsonProtoKeysetFormat.serializeKeyset(
            signingHandle.publicKeysetHandle, com.google.crypto.tink.InsecureSecretKeyAccess.get(),
        )
        val keyDataValue = JSONObject(signingPublicJson).getJSONArray("key").getJSONObject(0)
            .getJSONObject("keyData").getString("value")
        val publicProto = Ed25519PublicKey.parseFrom(Base64.decode(keyDataValue, Base64.DEFAULT))
        val rawPublic = publicProto.keyValue.toByteArray()
        if (rawPublic.size != 32) throw GeneralSecurityException("Invalid Ed25519 public key length.")
        val spki = byteArrayOf(0x30,0x2a,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x03,0x21,0x00) + rawPublic
        val hpkePublic = com.google.crypto.tink.TinkJsonProtoKeysetFormat.serializeKeyset(
            hpkeHandle.publicKeysetHandle, com.google.crypto.tink.InsecureSecretKeyAccess.get(),
        )
        return DeviceIdentity(
            Base64.encodeToString(spki, Base64.NO_WRAP),
            sha256Hex(spki),
            hpkePublic,
            sha256Hex(hpkePublic.toByteArray(Charsets.UTF_8)),
        )
    }

    private fun writeEncryptedKeyset(destination: java.io.File, ciphertext: ByteArray) {
        val temporary = java.io.File(destination.parentFile, destination.name + ".tmp")
        if (temporary.exists() && !temporary.delete()) {
            throw GeneralSecurityException("Could not clear temporary keyset file.")
        }
        temporary.writeBytes(ciphertext)
        if (!temporary.renameTo(destination)) {
            temporary.delete()
            throw GeneralSecurityException("Could not atomically persist encrypted keyset.")
        }
    }

    private fun sha256Hex(value: ByteArray): String =
        java.security.MessageDigest.getInstance("SHA-256").digest(value)
            .joinToString("") { "%02x".format(it) }

    @PluginMethod
    fun startDiscovery(call: PluginCall) {
        call.reject("Native radio transport is not implemented yet.", "NATIVE_TRANSPORT_NOT_IMPLEMENTED")
    }

    @PluginMethod
    fun connectPeer(call: PluginCall) {
        call.reject("Native radio transport is not implemented yet.", "NATIVE_TRANSPORT_NOT_IMPLEMENTED")
    }

    @PluginMethod
    fun sendEnvelope(call: PluginCall) {
        call.reject("Native radio transport is not implemented yet.", "NATIVE_TRANSPORT_NOT_IMPLEMENTED")
    }

    @PluginMethod
    fun stopDiscovery(call: PluginCall) {
        call.resolve(JSObject().put("ok", true).put("skipped", true))
    }

    companion object {
        private const val TINK_VERSION = "1.24.0"
        private const val STORAGE_KEY_ALIAS = "wlms.crypto.storage.v1"
        private const val SIGNING_KEYSET_FILE = "wlms-device-signing-keyset.v1.enc"
        private const val HPKE_KEYSET_FILE = "wlms-device-hpke-keyset.v1.enc"
        private val SIGNING_KEYSET_AAD = "wlms-device-signing-keyset-v1".toByteArray(Charsets.UTF_8)
        private val HPKE_KEYSET_AAD = "wlms-device-hpke-keyset-v1".toByteArray(Charsets.UTF_8)
        private val SELF_TEST_PLAINTEXT = "wlms-crypto-storage-self-test-v1".toByteArray(Charsets.UTF_8)
        private val SELF_TEST_AAD = "wlms-crypto-storage-aad-v1".toByteArray(Charsets.UTF_8)
    }
}

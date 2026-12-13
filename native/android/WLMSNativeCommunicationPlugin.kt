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
import com.google.crypto.tink.PublicKeyVerify
import com.google.crypto.tink.proto.KeyData
import com.google.crypto.tink.proto.Keyset
import com.google.crypto.tink.proto.OutputPrefixType
import com.google.crypto.tink.proto.KeyStatusType
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import com.google.crypto.tink.shaded.protobuf.ByteString
import np.info.wildlifemanagement.BuildConfig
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
            put("issuer_trust_anchor_pinned", BuildConfig.WLMS_RESPONSE_TEAM_ISSUER_PUBLIC_KEY_SPKI.isNotBlank())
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

    @PluginMethod
    fun verifyResponseTeamKeyBundle(call: PluginCall) {
        try {
            val teamId = call.getString("teamId") ?: throw GeneralSecurityException("Missing team ID.")
            val keyVersion = call.getInt("keyVersion") ?: throw GeneralSecurityException("Missing key version.")
            val hpkeFingerprint = call.getString("hpkeFingerprint") ?: throw GeneralSecurityException("Missing HPKE fingerprint.")
            val signingFingerprint = call.getString("signingFingerprint") ?: throw GeneralSecurityException("Missing signing fingerprint.")
            val issuedAt = call.getString("issuedAt") ?: throw GeneralSecurityException("Missing issue time.")
            val expiresAt = call.getString("expiresAt") ?: throw GeneralSecurityException("Missing expiry.")
            val signature = call.getString("issuerSignature") ?: throw GeneralSecurityException("Missing issuer signature.")
            if (!teamId.matches(Regex("^[A-Za-z0-9:_-]{1,128}$")) || keyVersion < 1 ||
                !hpkeFingerprint.matches(Regex("^[a-f0-9]{64}$")) ||
                !signingFingerprint.matches(Regex("^[a-f0-9]{64}$"))) {
                throw GeneralSecurityException("Response-team key bundle fields are invalid.")
            }
            val issued = parseCanonicalUtcMillis(issuedAt)
            val expiry = parseCanonicalUtcMillis(expiresAt)
            val now = System.currentTimeMillis()
            if (issued > now + 300_000L || expiry <= now ||
                expiry - issued > 365L * 24 * 60 * 60 * 1000) {
                throw GeneralSecurityException("Response-team key bundle is stale or expired.")
            }
            val message = listOf("WLMS_RESPONSE_TEAM_KEY_BUNDLE_V1", teamId, keyVersion.toString(),
                hpkeFingerprint, signingFingerprint, issuedAt, expiresAt).joinToString("\n").toByteArray(Charsets.UTF_8)
            verifyPinnedIssuerSignature(message, signature)
            call.resolve(JSObject().apply {
                put("verified", true)
                put("teamId", teamId)
                put("keyVersion", keyVersion)
                put("expiresAt", expiresAt)
                put("trustAnchorFingerprint", pinnedIssuerFingerprint())
            })
        } catch (_: Exception) {
            call.reject("Response-team key bundle could not be verified against the pinned offline issuer.", "ISSUER_SIGNATURE_INVALID")
        }
    }

    @PluginMethod
    fun verifyResponseTeamRevocationSnapshot(call: PluginCall) {
        try {
            val teamId = call.getString("teamId") ?: throw GeneralSecurityException("Missing team ID.")
            val version = call.getInt("snapshotVersion") ?: throw GeneralSecurityException("Missing snapshot version.")
            val issuedAt = call.getString("issuedAt") ?: throw GeneralSecurityException("Missing issue time.")
            val expiresAt = call.getString("expiresAt") ?: throw GeneralSecurityException("Missing expiry.")
            val signature = call.getString("issuerSignature") ?: throw GeneralSecurityException("Missing issuer signature.")
            val entries = call.getArray("entries") ?: throw GeneralSecurityException("Missing revocation entries.")
            if (!teamId.matches(Regex("^[A-Za-z0-9:_-]{1,128}$")) || version < 1 || entries.length() > 1000) {
                throw GeneralSecurityException("Revocation snapshot metadata is invalid.")
            }
            val issued = parseCanonicalUtcMillis(issuedAt)
            val expiry = parseCanonicalUtcMillis(expiresAt)
            val now = System.currentTimeMillis()
            if (issued > now + 300_000L || issued < now - 86_400_000L ||
                expiry <= now || expiry > issued + 86_400_000L) {
                throw GeneralSecurityException("Revocation snapshot is stale or outside its freshness window.")
            }
            data class Entry(val id: String, val version: Int, val hpke: String, val signing: String,
                val status: String, val revokedAt: String?, val expiresAt: String)
            val normalized = (0 until entries.length()).map { index ->
                val item = entries.getJSONObject(index)
                val id = item.getString("keyId")
                val keyVersion = item.getInt("keyVersion")
                val hpke = item.getString("hpkeFingerprint")
                val signing = item.getString("signingFingerprint")
                val status = item.getString("status")
                val revokedAt = if (item.isNull("revokedAt")) null else item.getString("revokedAt")
                val keyExpiry = item.getString("expiresAt")
                parseCanonicalUtcMillis(keyExpiry)
                if (!id.matches(Regex("^[0-9a-f-]{36}$")) || keyVersion < 1 ||
                    !hpke.matches(Regex("^[a-f0-9]{64}$")) || !signing.matches(Regex("^[a-f0-9]{64}$")) ||
                    status !in setOf("active", "rotated", "revoked") ||
                    (status == "revoked") != (revokedAt != null)) throw GeneralSecurityException("Invalid revocation entry.")
                if (revokedAt != null) parseCanonicalUtcMillis(revokedAt)
                Entry(id, keyVersion, hpke, signing, status, revokedAt, keyExpiry)
            }.sortedWith(compareBy<Entry> { it.version }.thenBy { it.id })
            if (normalized.map { it.id }.toSet().size != normalized.size) throw GeneralSecurityException("Duplicate revocation key ID.")
            val canonicalEntries = normalized.joinToString(prefix = "[", postfix = "]") { item ->
                "{\"keyId\":${JSONObject.quote(item.id)},\"keyVersion\":${item.version}," +
                    "\"hpkeFingerprint\":${JSONObject.quote(item.hpke)},\"signingFingerprint\":${JSONObject.quote(item.signing)}," +
                    "\"status\":${JSONObject.quote(item.status)},\"revokedAt\":${item.revokedAt?.let { JSONObject.quote(it) } ?: "null"}," +
                    "\"expiresAt\":${JSONObject.quote(item.expiresAt)}}"
            }
            val message = listOf("WLMS_RESPONSE_TEAM_REVOCATION_SNAPSHOT_V1", teamId, version.toString(),
                issuedAt, expiresAt, canonicalEntries).joinToString("\n").toByteArray(Charsets.UTF_8)
            verifyPinnedIssuerSignature(message, signature)
            call.resolve(JSObject().apply {
                put("verified", true)
                put("fresh", true)
                put("teamId", teamId)
                put("snapshotVersion", version)
                put("expiresAt", expiresAt)
                put("entryCount", normalized.size)
                put("trustAnchorFingerprint", pinnedIssuerFingerprint())
            })
        } catch (_: Exception) {
            call.reject("Response-team revocation snapshot is invalid, stale or not signed by the pinned issuer.", "REVOCATION_SNAPSHOT_INVALID")
        }
    }

    private fun parseCanonicalUtcMillis(value: String): Long {
        val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        format.isLenient = false
        format.timeZone = TimeZone.getTimeZone("UTC")
        val parsed = format.parse(value) ?: throw GeneralSecurityException("Invalid canonical UTC timestamp.")
        if (format.format(parsed) != value) throw GeneralSecurityException("Timestamp is not canonical UTC ISO-8601.")
        return parsed.time
    }

    private fun pinnedIssuerFingerprint(): String {
        val encoded = BuildConfig.WLMS_RESPONSE_TEAM_ISSUER_PUBLIC_KEY_SPKI
        if (encoded.isBlank()) throw GeneralSecurityException("Offline issuer trust anchor is not pinned.")
        return sha256Hex(Base64.decode(encoded, Base64.DEFAULT))
    }

    private fun verifyPinnedIssuerSignature(message: ByteArray, signatureEncoded: String) {
        com.google.crypto.tink.config.TinkConfig.register()
        val encoded = BuildConfig.WLMS_RESPONSE_TEAM_ISSUER_PUBLIC_KEY_SPKI
        if (encoded.isBlank()) throw GeneralSecurityException("Offline issuer trust anchor is not pinned.")
        val der = Base64.decode(encoded, Base64.DEFAULT)
        val prefix = byteArrayOf(0x30,0x2a,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x03,0x21,0x00)
        if (der.size != prefix.size + 32 || !der.copyOfRange(0, prefix.size).contentEquals(prefix)) {
            throw GeneralSecurityException("Pinned issuer key is not Ed25519 SPKI.")
        }
        val signature = Base64.decode(signatureEncoded, Base64.DEFAULT)
        if (signature.size != 64 || Base64.encodeToString(signature, Base64.NO_WRAP) != signatureEncoded) {
            throw GeneralSecurityException("Issuer signature encoding is invalid.")
        }
        val publicKey = Ed25519PublicKey.newBuilder().setVersion(0)
            .setKeyValue(ByteString.copyFrom(der.copyOfRange(prefix.size, der.size))).build()
        val keyData = KeyData.newBuilder()
            .setTypeUrl("type.googleapis.com/google.crypto.tink.Ed25519PublicKey")
            .setValue(publicKey.toByteString())
            .setKeyMaterialType(KeyData.KeyMaterialType.ASYMMETRIC_PUBLIC)
            .build()
        val key = Keyset.Key.newBuilder().setKeyData(keyData).setStatus(KeyStatusType.ENABLED)
            .setKeyId(1).setOutputPrefixType(OutputPrefixType.RAW).build()
        val keyset = Keyset.newBuilder().setPrimaryKeyId(1).addKey(key).build()
        val handle = com.google.crypto.tink.KeysetHandle.readNoSecret(keyset.toByteArray())
        handle.getPrimitive(PublicKeyVerify::class.java).verify(signature, message)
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

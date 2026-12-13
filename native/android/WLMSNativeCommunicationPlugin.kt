package np.wlms.nativecommunication

import android.os.Build
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.crypto.tink.Aead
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
        private val SELF_TEST_PLAINTEXT = "wlms-crypto-storage-self-test-v1".toByteArray(Charsets.UTF_8)
        private val SELF_TEST_AAD = "wlms-crypto-storage-aad-v1".toByteArray(Charsets.UTF_8)
    }
}

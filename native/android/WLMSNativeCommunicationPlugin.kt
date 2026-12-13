package np.wlms.nativecommunication

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Native boundary for WLMS offline communications.
 *
 * This first Android increment intentionally advertises no radio transport.
 * Wi-Fi Direct is added only after the Android host, permission lifecycle,
 * secure framing and device tests are in place. Never resolve a send as
 * successful until a real transport has acknowledged the frame.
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
}

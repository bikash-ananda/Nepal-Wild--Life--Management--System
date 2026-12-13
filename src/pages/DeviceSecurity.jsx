import { useCallback, useEffect, useState } from "react";
import { Fingerprint, ShieldCheck, ShieldAlert, RefreshCw, Smartphone, Loader2, Ban } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { api } from "@/api/apiClient";
import { useAuth } from "@/lib/AuthContext";
import { getCryptoCapabilitiesAsync, getDeviceEnrollmentIdentity, signDeviceEnrollmentChallenge } from "@/lib/communicationBridge";

export default function DeviceSecurity() {
  const { user } = useAuth();
  const [devices, setDevices] = useState([]);
  const [crypto, setCrypto] = useState(null);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [revoking, setRevoking] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [result, capabilities] = await Promise.all([api.devices.list(), getCryptoCapabilitiesAsync()]);
      setDevices(result.devices || []);
      setCrypto(capabilities);
    } catch (err) {
      setError(err.message || "Could not load device security information.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const enroll = async () => {
    setEnrolling(true);
    setError("");
    setNotice("");
    try {
      const identity = await getDeviceEnrollmentIdentity();
      if (!identity?.ok || !identity.publicKeySpki) throw new Error(identity?.message || "Open WLMS in the installed Android app to enroll this phone.");
      const challenge = await api.devices.enrollChallenge({ publicKeySpki: identity.publicKeySpki });
      const proof = await signDeviceEnrollmentChallenge({
        userId: user.id,
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        fingerprint: challenge.fingerprint,
        expiresAt: challenge.expiresAt,
      });
      if (!proof?.signature || proof.fingerprint !== challenge.fingerprint) throw new Error("Native device proof did not match the server challenge.");
      await api.devices.enroll({
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        signature: proof.signature,
        publicKeySpki: identity.publicKeySpki,
        platform: "android",
        deviceLabel: "WLMS Android device",
      });
      setNotice("This Android device is now enrolled with the authenticated WLMS account.");
      await load();
    } catch (err) {
      setError(err.message || "Device enrollment failed. No device was registered.");
    } finally { setEnrolling(false); }
  };

  const revoke = async (device) => {
    if (!window.confirm("Revoke this device identity? It will no longer be accepted for signed SOS delivery.")) return;
    setRevoking(device.id);
    setError("");
    try {
      await api.devices.revoke(device.id);
      setNotice("Device identity revoked.");
      await load();
    } catch (err) {
      setError(err.message || "Device revocation failed.");
    } finally { setRevoking(""); }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="Device Security & Enrollment" description="Enroll this Android phone as a revocable WLMS device identity. Private keys stay on the device." icon={Fingerprint} />
      <section className="grid gap-3 sm:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><ShieldCheck className="h-5 w-5 text-emerald-700" />Secure storage</div>
          <p className="mt-2 text-sm text-slate-600">{crypto?.storage_key_initialized ? "Android Keystore wrapping key is initialized." : crypto?.reason || "Checking native secure storage…"}</p>
          <p className="mt-2 text-xs text-slate-500">Tink keysets are encrypted at rest with Android Keystore AEAD. This does not by itself enable SOS encryption.</p>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Smartphone className="h-5 w-5 text-slate-700" />Device identity</div>
          <p className="mt-2 text-sm text-slate-600">{crypto?.android_keystore_supported ? "Native Android host detected." : "Open this page in the installed WLMS Android app to enroll a device."}</p>
          <p className="mt-2 text-xs text-slate-500">The server receives the public signing key and proof only. The private key never leaves the phone.</p>
        </article>
      </section>
      {(error || notice) && <div role={error ? "alert" : "status"} className={"rounded-xl border p-3 text-sm " + (error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>{error || notice}</div>}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold text-slate-900">Enrolled devices</h2><p className="mt-1 text-xs text-slate-500">Identities are bound to your authenticated WLMS account.</p></div>
          <button onClick={load} disabled={loading} className="rounded-lg border border-slate-200 p-2 text-slate-600" aria-label="Refresh devices"><RefreshCw size={17} className={loading ? "animate-spin" : ""} /></button>
        </div>
        {loading ? <div className="py-8 text-center text-sm text-slate-500">Loading device registry…</div> : devices.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No enrolled devices yet.</p> : (
          <div className="mt-4 space-y-3">
            {devices.map((device) => <div key={device.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Smartphone size={16} />{device.device_label || "WLMS device"}<span className={"rounded-full px-2 py-0.5 text-[10px] " + (device.status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800")}>{device.status}</span></div>
                <p className="mt-1 break-all font-mono text-[11px] text-slate-500">{device.key_fingerprint}</p>
                <p className="mt-1 text-xs text-slate-500">Enrolled {new Date(device.enrolled_at).toLocaleString()} · {device.platform}</p>
              </div>
              {device.status === "active" && <button onClick={() => revoke(device)} disabled={revoking === device.id} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50"><Ban size={14} />{revoking === device.id ? "Revoking…" : "Revoke"}</button>}
            </div>)}
          </div>
        )}
        <button onClick={enroll} disabled={enrolling} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto">
          {enrolling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
          {enrolling ? "Enrolling device…" : "Enroll this Android phone"}
        </button>
      </section>
      <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" /><p>Device enrollment is only one security layer. Offline issuer trust-anchor pinning, signed key-revocation freshness, native SOS encryption and physical-phone testing must pass before encrypted SOS delivery can be enabled.</p></div>
    </main>
  );
}

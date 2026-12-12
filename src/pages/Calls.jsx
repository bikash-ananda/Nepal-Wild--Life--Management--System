import React, { useCallback, useEffect, useState } from "react";
import { Phone, PhoneCall, RefreshCw, Wifi, WifiOff, Clock3, ShieldCheck, Info } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/api/apiClient";
import { useAppCalls } from "@/lib/CallContext";
import { useLanguage } from "@/lib/LanguageContext";
import { useAuth } from "@/lib/AuthContext";

export default function Calls() {
  const { socketState, callUser, activeCall, setCallError, callError } = useAppCalls();
  const { lang } = useLanguage();
  const { user } = useAuth();
  const [contacts, setContacts] = useState([]);
  const [history, setHistory] = useState([]);
  const [callConsent, setCallConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const ne = lang === "ne";

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    else setRefreshing(true);
    try {
      const [contactResult, historyResult, setup] = await Promise.all([api.calls.contacts(), api.calls.history(), api.emergencyCommunication.setup()]);
      setContacts(contactResult.contacts || []);
      setHistory(historyResult.calls || []);
      setCallConsent(Boolean(setup.consents?.find((item) => item.channel === "app_call")?.consented));
      setError("");
    } catch (err) {
      setError(err.message || "Could not load WLMS call contacts.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); const timer = window.setInterval(() => load(true), 15000); return () => window.clearInterval(timer); }, [load]);

  const placeCall = (contact) => {
    try { callUser(contact); }
    catch (err) { setCallError(err.message); }
  };

  const formatDate = (value) => value ? new Date(value).toLocaleString(ne ? "ne-NP" : "en-US", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const callLabel = (call) => {
    if (call.status === "missed") return ne ? "जवाफ नआएको" : "Missed";
    if (call.status === "rejected") return ne ? "अस्वीकार" : "Declined";
    if (call.status === "failed") return ne ? "असफल" : "Failed";
    if (call.status === "ended") return ne ? "समाप्त" : "Ended";
    if (call.status === "accepted") return ne ? "जडान भएको" : "Connected";
    return call.status;
  };

  return (
    <main className="mx-auto max-w-5xl space-y-6">
      <header className="rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">WLMS · Internet calling</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{ne ? "इन्टरनेट भ्वाइस कल" : "Internet voice calls"}</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">{ne ? "WLMS प्रयोगकर्ताबीच Wi-Fi वा मोबाइल डेटाबाट अडियो कल गर्नुहोस्।" : "Make audio calls to other WLMS users over Wi-Fi or mobile data."}</p>
          </div>
          <div className={`flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold ${socketState === "connected" ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200" : "border-amber-400/40 bg-amber-400/10 text-amber-200"}`}>
            {socketState === "connected" ? <Wifi size={15} /> : <WifiOff size={15} />}
            {socketState === "connected" ? (ne ? "कल सेवा जडान भयो" : "Call service online") : socketState === "consent_required" ? (ne ? "कल सहमति आवश्यक" : "Call consent required") : socketState === "connecting" ? (ne ? "जडान हुँदैछ" : "Connecting") : (ne ? "अफलाइन" : "Offline")}
          </div>
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3"><PhoneCall className="h-5 w-5 text-emerald-300" /><div className="mt-2 text-sm font-semibold">{ne ? "App-to-App" : "App-to-App"}</div><p className="mt-1 text-xs text-slate-400">{ne ? "SIM कल आवश्यक छैन" : "No SIM call required"}</p></div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3"><ShieldCheck className="h-5 w-5 text-emerald-300" /><div className="mt-2 text-sm font-semibold">{ne ? "सहमति आधारित" : "Consent-based"}</div><p className="mt-1 text-xs text-slate-400">{ne ? "प्रापकले कल अनुमति दिएको हुनुपर्छ" : "Recipient must opt in to WLMS calls"}</p></div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3"><Wifi className="h-5 w-5 text-emerald-300" /><div className="mt-2 text-sm font-semibold">{ne ? "इन्टरनेट आवश्यक" : "Internet required"}</div><p className="mt-1 text-xs text-slate-400">{ne ? "डेटा शुल्क लागू हुन सक्छ" : "Mobile data charges may apply"}</p></div>
        </div>
      </header>

      {(error || callError) && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error || callError}</div>}
      {!callConsent && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><span>{ne ? "इन्टरनेट कल प्राप्त गर्न र गर्न Emergency Communication मा छुट्टै सहमति सक्षम गर्नुहोस्।" : "Enable separate WLMS internet-call consent in Emergency Communication to place and receive calls."}</span><Link to="/emergency-setup" className="font-semibold underline underline-offset-4">{ne ? "सहमति सेटिङ खोल्नुहोस्" : "Open consent settings"}</Link></div>}
      {activeCall && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{ne ? "कल चलिरहेको छ:" : "Call in progress:"} {activeCall.peer?.name || "WLMS user"} · {activeCall.status}</div>}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div><h2 className="text-lg font-bold text-slate-900">{ne ? "कल गर्न मिल्ने प्रयोगकर्ता" : "Available WLMS users"}</h2><p className="mt-1 text-xs text-slate-500">{ne ? "समान Site/Team का र Internet Call सहमति दिएका प्रयोगकर्ताहरू।" : "Users in your site/team who have opted in to receive internet calls."}</p></div>
          <button onClick={() => load(true)} disabled={refreshing} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Refresh contacts"><RefreshCw size={17} className={refreshing ? "animate-spin" : ""} /></button>
        </div>
        {loading ? <div className="py-10 text-center text-sm text-slate-500">{ne ? "प्रयोगकर्ता खोज्दै…" : "Loading users…"}</div>
          : contacts.length === 0 ? <div className="py-10 text-center"><Phone className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-700">{ne ? "अहिले कल गर्न मिल्ने प्रयोगकर्ता भेटिएनन्।" : "No call-enabled users found."}</p><p className="mt-1 text-xs text-slate-500">{ne ? "दुवै प्रयोगकर्ताले Emergency Communication मा WLMS Internet Calls सक्षम गर्नुपर्छ।" : "Both users must enable WLMS Internet Calls in Emergency Communication settings."}</p></div>
          : <div className="mt-4 divide-y divide-slate-100">{contacts.map((contact) => <div key={contact.id} className="flex items-center gap-3 py-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-50 font-semibold text-emerald-800">{(contact.full_name || "WLMS user").slice(0,1).toUpperCase()}</div>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-slate-900">{contact.full_name || "WLMS user"}</div><div className="mt-1 flex items-center gap-2 text-xs text-slate-500"><span className={`h-2 w-2 rounded-full ${contact.online ? "bg-emerald-500" : "bg-slate-300"}`} />{contact.online ? (ne ? "अनलाइन" : "Online") : (ne ? "अफलाइन" : "Offline")} · {contact.role}</div></div>
            <button onClick={() => placeCall(contact)} disabled={!callConsent || !contact.online || socketState !== "connected" || Boolean(activeCall)} className="flex shrink-0 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300"><Phone size={16} />{ne ? "कल" : "Call"}</button>
          </div>)}</div>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2"><Clock3 className="h-5 w-5 text-slate-500" /><h2 className="text-lg font-bold text-slate-900">{ne ? "हालका कलहरू" : "Recent calls"}</h2></div>
        {history.length === 0 ? <p className="py-6 text-sm text-slate-500">{ne ? "अहिलेसम्म कल इतिहास छैन।" : "No call history yet."}</p> : <div className="mt-3 divide-y divide-slate-100">{history.map((call) => <div key={call.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><div className="truncate text-sm font-medium text-slate-800">{call.caller_id === user?.id ? call.callee_name : call.caller_name}</div><div className="mt-1 text-xs text-slate-500">{formatDate(call.created_at)}</div></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{callLabel(call)}</span></div>)}</div>}
      </section>

      <div className="flex items-start gap-2 rounded-xl bg-blue-50 p-4 text-xs leading-5 text-blue-900"><Info className="mt-0.5 h-4 w-4 shrink-0" /><p>{ne ? "कल गर्दा माइक्रोफोन अनुमति आवश्यक हुन्छ। मोबाइल नेटवर्कका केही प्रकारमा प्रत्यक्ष जडान नहुन सक्छ; विश्वसनीय मोबाइल कलका लागि TURN relay server थप जडान गर्नुपर्छ। App बन्द, फोन अफ वा नेटवर्क विच्छेद हुँदा incoming call पुग्दैन।" : "Microphone permission is required. Some mobile networks block direct peer connections; a TURN relay is needed for reliable calling. Incoming calls cannot ring when the app is closed, the phone is off or the device is disconnected."}</p></div>
    </main>
  );

  function userIdFallback() { return window.__wlmsCurrentUserId || ""; }
}

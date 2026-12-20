import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Headphones, Mic, MicOff, Phone, PhoneCall, ShieldCheck, Volume2, Wifi, WifiOff } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/api/apiClient";
import { connectWlmsAudioCall } from "@/lib/wlmsCallRtc";

const TOPICS = [
  { id: "wildlife_sighting", np: "वन्यजन्तु देखिएको", en: "Wildlife sighting" },
  { id: "crop_or_livestock_damage", np: "बाली वा पशुधनमा क्षति", en: "Crop or livestock damage" },
  { id: "safety_guidance", np: "सुरक्षा सल्लाह चाहियो", en: "Safety guidance" },
  { id: "other", np: "अन्य सहयोग", en: "Other help" },
];

const text = {
  np: {
    title: "WLMS मा कुरा गर्नुहोस्",
    subtitle: "पहिले सुरक्षित कदमबारे छोटो आवाज मार्गदर्शन सुन्नुहोस्। आवश्यक परे WLMS कर्मचारीसँग एपभित्रै इन्टरनेट अडियो कल जोड्नुहोस्।",
    start: "आवाज मार्गदर्शन सुरु",
    startHint: "फोन नेटवर्कमा कल जाँदैन। इन्टरनेट चाहिन्छ।",
    topic: "कुन विषयमा सहयोग चाहिन्छ?",
    listen: "निर्देशन फेरि सुन्नुहोस्",
    staff: "WLMS कर्मचारीसँग कुरा गर्नुहोस्",
    waiting: "कर्मचारी उपलब्ध हुन पर्खँदै…",
    join: "अडियो कलमा जोडिनुहोस्",
    joined: "कल जोडिँदैछ",
    connected: "कर्मचारीसँग कल जोडिएको छ",
    end: "कल बन्द गर्नुहोस्",
    cancel: "सहयोग अनुरोध बन्द गर्नुहोस्",
    online: "इन्टरनेट जडान उपलब्ध",
    offline: "इन्टरनेट छैन। फेरि जडान भएपछि मात्र WLMS कल चल्छ।",
    mic: "कलमा जोडिँदा मात्र माइक्रोफोन अनुमति मागिन्छ।",
    noRelay: "WLMS को इन्टरनेट अडियो relay सेटअप जाँच्न बाँकी छ। कर्मचारीले उठाएपछि पनि यो नेटवर्कमा अडियो नजोडिन सक्छ।",
    relayReady: "WLMS अडियो relay उपलब्ध छ।",
    noAudio: "अडियो आएन भने यो बटन थिचेर फेरि सुन्नुहोस्।",
    guideLabel: "स्वचालित आवाज मार्गदर्शन",
    guideLimit: "यो निश्चित सुरक्षा निर्देशन र विकल्पमा आधारित मार्गदर्शन हो; खुला कुराकानी गर्ने AI होइन।",
    privacy: "कर्मचारीसँग जोडिएपछि मात्र तपाईंको माइक्रोफोनबाट आवाज पठाइन्छ। WLMS ले कलको आवाज रेकर्ड गर्दैन।",
    emergency: "तत्काल खतरा भए सुरक्षित ठाउँमा जानुहोस् र स्थानीय प्रहरी वा वन्यजन्तु अधिकारीलाई सम्पर्क गर्नुहोस्। WLMS कल आपतकालीन सेवा होइन।",
    error: "कल सुरु गर्न सकिएन। इन्टरनेट जाँचेर फेरि प्रयास गर्नुहोस्।",
    signedOut: "कर्मचारीको कल सहायता लगइन गरेर मात्र उपलब्ध हुन्छ।",
    activeCall: "इन्टरनेट अडियो कल",
    mute: "माइक्रोफोन बन्द",
    unmute: "माइक्रोफोन खोल",
    close: "बन्द",
    safeStep: "पहिले नजिक नजानुहोस् र सुरक्षित ठाउँमा जानुहोस्। तपाईं अहिले सुरक्षित हुनुहुन्छ?",
    safeYes: "म सुरक्षित छु",
    safeHelp: "मलाई कर्मचारीसँग कुरा चाहियो",
    safetyReply: "ठीक छ। जनावरलाई नलखेट्नुहोस्, नछुनुहोस् र नजिक नजानुहोस्। अरू मानिसलाई पनि सुरक्षित दूरी कायम गर्न भन्नुहोस्। आवश्यक भए कर्मचारीलाई जोड्नुहोस्।",
    waitingBody: "कर्मचारी online भएर यो कल उठाएपछि मात्र अडियो जोडिन्छ।",
    language: "भाषा",
  },
  en: {
    title: "Talk with WLMS",
    subtitle: "Hear a short safety guide first. If you need more help, connect to a WLMS staff member through an in-app internet audio call.",
    start: "Start voice guide",
    startHint: "This does not call a phone number. Internet is required.",
    topic: "What do you need help with?",
    listen: "Hear the guidance again",
    staff: "Talk to WLMS staff",
    waiting: "Waiting for an available staff member…",
    join: "Join the audio call",
    joined: "Connecting the call",
    connected: "Call connected to staff",
    end: "End call",
    cancel: "Cancel help request",
    online: "Internet connection is available",
    offline: "No internet. WLMS calls work after you reconnect.",
    mic: "Microphone access is requested only when you join an audio call.",
    noRelay: "The WLMS internet audio relay setup still needs verification. Audio may not connect on this network even after staff answers.",
    relayReady: "WLMS audio relay is available.",
    noAudio: "If you cannot hear audio, tap this button to try again.",
    guideLabel: "Automated voice guide",
    guideLimit: "This guide uses fixed safety prompts and choices. It is not an open-conversation AI.",
    privacy: "Your microphone is sent only after you join staff. WLMS does not record call audio.",
    emergency: "If anyone is in immediate danger, move to safety and contact local police or wildlife officers. WLMS calls are not an emergency service.",
    error: "Could not start the call. Check your internet connection and try again.",
    signedOut: "Staff call support is available after signing in.",
    activeCall: "Internet audio call",
    mute: "Mute microphone",
    unmute: "Unmute microphone",
    close: "Close",
    safeStep: "First, keep away from wildlife and move to safety. Are you safe right now?",
    safeYes: "I am safe",
    safeHelp: "I need to talk to staff",
    safetyReply: "Good. Do not chase, touch or approach the animal. Ask other people to keep a safe distance too. Connect to staff if you need help.",
    waitingBody: "Audio starts only after an online staff member accepts the call.",
    language: "Language",
  },
};

function speak(text, language) {
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language === "np" ? "ne-NP" : "en-US";
  utterance.rate = 0.92;
  window.speechSynthesis.speak(utterance);
}

export default function PublicWLMSCall() {
  const params = new URLSearchParams(window.location.search);
  const [language, setLanguage] = useState(params.get("lang") === "en" ? "en" : "np");
  const t = text[language];
  const [online, setOnline] = useState(() => navigator.onLine);
  const [session, setSession] = useState(null);
  const [topic, setTopic] = useState("other");
  const [guideMessage, setGuideMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [callState, setCallState] = useState("idle");
  const [relayConfigured, setRelayConfigured] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const rtcRef = useRef(null);
  const audioRef = useRef(null);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.speechSynthesis?.cancel();
      rtcRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!session || !["waiting_staff", "connected"].includes(session.status)) return undefined;
    let active = true;
    const check = async () => {
      try {
        const result = await api.calls.status(session.id, session.callerToken);
        if (active && result?.call) {
          setSession((current) => current?.id === result.call.id
            ? { ...current, ...result.call, callerToken: current.callerToken }
            : current);
          if (result.call.status === "connected") setCallState((current) => current === "waiting_staff" ? "connected" : current);
          if (["ended", "missed", "failed", "expired"].includes(result.call.status)) setCallState("ended");
        }
      } catch (pollError) {
        if (active && pollError.status === 404) {
          setCallState("expired");
          setError(t.error);
        }
      }
    };
    void check();
    const timer = window.setInterval(check, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [session?.id, session?.status, session?.callerToken, t.error]);

  const startGuide = async () => {
    if (!online || busy) return;
    setBusy(true);
    setError("");
    try {
      const started = await api.calls.start(language === "np" ? "ne" : "en");
      let config = null;
      try {
        config = await api.calls.config(started.call.id);
      } catch {
        // Keep the guided safety flow available even if voice relay configuration is unavailable.
      }
      setRelayConfigured(Boolean(config?.relay_configured));
      setSession({ ...started.call, callerToken: started.caller_token });
      setCallState("assistant");
      const line = language === "np"
        ? "नमस्कार। म WLMS को स्वचालित सुरक्षा आवाज मार्गदर्शन हुँ। कुन विषयमा सहयोग चाहिन्छ?"
        : "Hello. This is the WLMS automated safety voice guide. What do you need help with?";
      setGuideMessage(line);
      speak(line, language);
    } catch (startError) {
      setError(startError.message || t.error);
    } finally {
      setBusy(false);
    }
  };

  const selectTopic = (nextTopic) => {
    setTopic(nextTopic);
    const line = t.safeStep;
    setGuideMessage(line);
    speak(line, language);
  };

  const confirmSafe = () => {
    setGuideMessage(t.safetyReply);
    speak(t.safetyReply, language);
  };

  const requestStaff = async () => {
    if (!session || busy || !online) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.calls.requestStaff(session.id, session.callerToken, topic);
      setSession((current) => ({ ...current, ...result.call }));
      setCallState("waiting_staff");
      setGuideMessage(t.waiting);
      speak(t.waitingBody, language);
    } catch (requestError) {
      setError(requestError.message || t.error);
    } finally {
      setBusy(false);
    }
  };

  const joinCall = async () => {
    if (!session || busy || !online) return;
    setBusy(true);
    setError("");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const connection = await connectWlmsAudioCall({
        callId: session.id,
        role: "caller",
        callerToken: session.callerToken,
        mediaStream: stream,
        onStatus: (state) => setCallState(state === "connected" ? "in_call" : state),
        onRemoteStream: async (remoteStream) => {
          if (audioRef.current) {
            audioRef.current.srcObject = remoteStream;
            try {
              await audioRef.current.play();
              setAudioBlocked(false);
            } catch {
              setAudioBlocked(true);
            }
          }
        },
        onError: (message) => setError(message),
        onEnded: () => {
          setCallState("ended");
          setSession((current) => current ? { ...current, status: "ended" } : current);
        },
      });
      rtcRef.current = connection;
      setRelayConfigured(Boolean(connection.config?.relay_configured));
      setCallState("connecting");
    } catch (joinError) {
      stream?.getTracks().forEach((track) => track.stop());
      setError(joinError.message || t.error);
      setCallState("connected");
    } finally {
      setBusy(false);
    }
  };

  const endCall = async () => {
    if (session) {
      try { await api.calls.end(session.id, session.callerToken); } catch {}
    }
    rtcRef.current?.close();
    rtcRef.current = null;
    setSession((current) => current ? { ...current, status: "ended" } : current);
    setCallState("ended");
    window.speechSynthesis?.cancel();
  };

  const toggleMute = () => {
    const next = !muted;
    for (const track of rtcRef.current?.peer?.getSenders?.().map((sender) => sender.track).filter(Boolean) || []) {
      if (track.kind === "audio") track.enabled = !next;
    }
    setMuted(next);
  };

  return (
    <main className="min-h-screen bg-[#f7f5ed] px-4 py-5 text-[#17261f] sm:px-6 sm:py-10">
      <div className="mx-auto max-w-2xl">
        <header className="mb-6 flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-900/5"><ArrowLeft className="h-4 w-4" /> WLMS</Link>
          <button type="button" onClick={() => setLanguage((current) => current === "np" ? "en" : "np")} className="min-h-11 rounded-xl border border-emerald-900/15 px-4 text-sm font-semibold" aria-label={t.language}>{language === "np" ? "English" : "नेपाली"}</button>
        </header>

        <section className="rounded-3xl border border-emerald-950/10 bg-white p-5 shadow-[0_18px_50px_-35px_rgba(11,36,27,.4)] sm:p-8">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-950 text-lime-200"><Headphones className="h-6 w-6" /></div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-emerald-800">WLMS · {t.activeCall}</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{t.title}</h1>
          <p className="mt-3 text-sm leading-7 text-slate-600">{t.subtitle}</p>

          <div className={`mt-5 flex items-center gap-2 rounded-xl px-3 py-3 text-sm ${online ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`} role="status">
            {online ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
            {online ? t.online : t.offline}
          </div>

          {!session && (
            <div className="mt-6">
              <button type="button" onClick={startGuide} disabled={!online || busy} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-950 px-5 text-sm font-semibold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50">
                <Volume2 className="h-4 w-4" /> {busy ? "…" : t.start}
              </button>
              <p className="mt-3 text-xs leading-5 text-slate-500">{t.startHint}</p>
            </div>
          )}

          {session && callState === "assistant" && (
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl bg-[#f7f5ed] p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">{t.guideLabel}</p>
                <p className="mt-2 text-sm leading-6">{guideMessage}</p>
                <p className="mt-3 text-xs leading-5 text-slate-500">{t.guideLimit}</p>
              </div>
              <div>
                <h2 className="mb-2 text-sm font-semibold">{t.topic}</h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  {TOPICS.map((item) => (
                    <button key={item.id} type="button" onClick={() => selectTopic(item.id)} className={`min-h-12 rounded-xl border px-4 text-left text-sm font-medium ${topic === item.id ? "border-emerald-900 bg-emerald-50 text-emerald-950" : "border-slate-200 hover:bg-slate-50"}`}>
                      {language === "np" ? item.np : item.en}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <button type="button" onClick={() => speak(guideMessage || t.safeStep, language)} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold"><Volume2 className="h-4 w-4" />{t.listen}</button>
                <button type="button" onClick={confirmSafe} className="min-h-11 flex-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold">{t.safeYes}</button>
              </div>
              <button type="button" onClick={requestStaff} disabled={busy || !online} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-lime-300 px-5 text-sm font-bold text-emerald-950 hover:bg-lime-200 disabled:opacity-50">
                <Phone className="h-4 w-4" />{busy ? "…" : t.staff}
              </button>
            </div>
          )}

          {session && callState === "waiting_staff" && (
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl bg-emerald-50 p-4" role="status">
                <p className="font-semibold text-emerald-950">{t.waiting}</p>
                <p className="mt-1 text-sm leading-6 text-emerald-900">{t.waitingBody}</p>
              </div>
              {!relayConfigured && <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-950">{t.noRelay}</p>}
              <button type="button" onClick={endCall} className="min-h-11 w-full rounded-xl border border-slate-200 text-sm font-semibold">{t.cancel}</button>
            </div>
          )}

          {session && ["connected", "connecting", "signaling", "checking", "in_call", "disconnected"].includes(callState) && (
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl bg-emerald-50 p-4" role="status">
                <p className="font-semibold text-emerald-950">{callState === "in_call" ? t.connected : t.joined}</p>
                <p className="mt-1 text-sm text-emerald-900">{t.mic}</p>
              </div>
              {!relayConfigured && <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-950">{t.noRelay}</p>}
              {!rtcRef.current && callState === "connected" && <button type="button" onClick={joinCall} disabled={busy || !online} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-950 px-5 text-sm font-semibold text-white disabled:opacity-50"><Mic className="h-4 w-4" />{busy ? "…" : t.join}</button>}
              {rtcRef.current && <div className="flex gap-2">
                <button type="button" onClick={toggleMute} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 text-sm font-semibold">{muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{muted ? t.unmute : t.mute}</button>
                <button type="button" onClick={endCall} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-rose-700 text-sm font-semibold text-white"><PhoneCall className="h-4 w-4" />{t.end}</button>
              </div>}
              {audioBlocked && <button type="button" onClick={() => audioRef.current?.play().then(() => setAudioBlocked(false)).catch(() => {})} className="min-h-11 w-full rounded-xl border border-slate-200 text-sm font-semibold">{t.noAudio}</button>}
              <audio ref={audioRef} autoPlay playsInline className="hidden" />
            </div>
          )}

          {callState === "ended" || callState === "expired" ? <div className="mt-6 rounded-xl bg-slate-50 p-4 text-sm" role="status">{language === "np" ? "WLMS कल बन्द भयो। नयाँ सहयोगका लागि फेरि सुरु गर्नुहोस्।" : "The WLMS call has ended. Start again to request more help."}<button type="button" className="ml-2 font-semibold text-emerald-800 underline" onClick={() => { setSession(null); setCallState("idle"); setError(""); }}>{t.close}</button></div> : null}

          {error && <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800" role="alert">{error}</p>}
          <div className="mt-6 space-y-2 border-t border-slate-100 pt-5">
            <p className="flex items-start gap-2 text-xs leading-5 text-slate-500"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />{t.privacy}</p>
            <p className="text-xs leading-5 text-slate-500">{t.emergency}</p>
          </div>
        </section>
        <p className="mt-4 text-center text-xs text-slate-500">{t.startHint}</p>
      </div>
    </main>
  );
}

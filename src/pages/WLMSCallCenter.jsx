import React, { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff, PhoneCall, RefreshCw, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { api } from "@/api/apiClient";
import { connectWlmsAudioCall } from "@/lib/wlmsCallRtc";

const TOPIC_LABELS = {
  wildlife_sighting: "Wildlife sighting",
  crop_or_livestock_damage: "Crop or livestock damage",
  safety_guidance: "Safety guidance",
  other: "Other",
};

function CallButton({ children, variant = "default", className = "", ...props }) {
  const variantClasses = {
    default: "bg-emerald-700 text-white hover:bg-emerald-800",
    outline: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
    destructive: "bg-rose-700 text-white hover:bg-rose-800",
  };
  return (
    <button
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 ${variantClasses[variant] || variantClasses.default} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export default function WLMSCallCenter() {
  const [calls, setCalls] = useState([]);
  const [activeCall, setActiveCall] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [online, setOnline] = useState(() => navigator.onLine);
  const [muted, setMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const audioRef = useRef(null);
  const rtcRef = useRef(null);
  const activeIdRef = useRef(null);

  const loadQueue = useCallback(async () => {
    try {
      const result = await api.calls.queue();
      setCalls(Array.isArray(result?.calls) ? result.calls : []);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Could not load the WLMS call queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    void loadQueue();
    const timer = window.setInterval(() => {
      if (!activeIdRef.current) void loadQueue();
    }, 2500);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.clearInterval(timer);
      rtcRef.current?.close();
    };
  }, [loadQueue]);

  useEffect(() => {
    if (!activeCall?.id) return undefined;
    let active = true;
    const check = async () => {
      try {
        const result = await api.calls.operatorStatus(activeCall.id);
        if (active && result?.call && ["ended", "missed", "failed", "expired"].includes(result.call.status)) {
          rtcRef.current?.close();
          rtcRef.current = null;
          activeIdRef.current = null;
          setActiveCall(null);
          setCalls((current) => current.filter((item) => item.id !== activeCall.id));
          setStatus("The WLMS call has ended.");
        }
      } catch (pollError) {
        if (active && pollError.status === 404) {
          rtcRef.current?.close();
          rtcRef.current = null;
          activeIdRef.current = null;
          setActiveCall(null);
          setCalls((current) => current.filter((item) => item.id !== activeCall.id));
          setStatus("The WLMS call has ended or expired.");
        }
      }
    };
    void check();
    const timer = window.setInterval(check, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeCall?.id]);

  const accept = async (call) => {
    if (busyId || !online) return;
    setBusyId(call.id);
    setError("");
    let stream;
    let accepted = false;
    try {
      // Ask for the microphone directly from the staff member's Answer action.
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const result = await api.calls.accept(call.id);
      accepted = true;
      setMuted(false);
      setActiveCall(result.call);
      activeIdRef.current = call.id;
      setStatus("Waiting for the caller to join…");
      const connection = await connectWlmsAudioCall({
        callId: call.id,
        role: "operator",
        mediaStream: stream,
        onStatus: (state) => setStatus(state === "connected" ? "Audio call connected" : state),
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
      });
      rtcRef.current = connection;
      setStatus("Waiting for the caller to join…");
    } catch (acceptError) {
      stream?.getTracks().forEach((track) => track.stop());
      if (accepted) await api.calls.operatorEnd(call.id).catch(() => {});
      setError(acceptError.message || "Could not answer this WLMS call.");
      setActiveCall(null);
      activeIdRef.current = null;
      await loadQueue();
    } finally {
      setBusyId("");
    }
  };

  const endCall = async () => {
    if (!activeCall) return;
    const callId = activeCall.id;
    try { await api.calls.operatorEnd(callId); } catch (endError) {
      setError(endError.message || "Could not end the WLMS call.");
    }
    rtcRef.current?.close();
    rtcRef.current = null;
    activeIdRef.current = null;
    setActiveCall(null);
    setCalls((current) => current.filter((item) => item.id !== callId));
    setStatus("Call ended.");
  };

  const toggleMute = () => {
    const next = !muted;
    for (const track of rtcRef.current?.peer?.getSenders?.().map((sender) => sender.track).filter(Boolean) || []) {
      if (track.kind === "audio") track.enabled = !next;
    }
    setMuted(next);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="WLMS In-App Call Center" description="Answer internet audio calls from people asking WLMS for wildlife safety support." icon={PhoneCall} />
      <div className={`flex items-center gap-2 rounded-xl p-3 text-sm ${online ? "bg-emerald-50 text-emerald-950" : "bg-amber-50 text-amber-950"}`} role="status">
        {online ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
        {online ? "Internet connection is available." : "You are offline. Calls cannot connect until you are online."}
      </div>
      {activeCall ? (
        <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm" aria-live="polite">
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">Active WLMS call</p>
          <h2 className="mt-2 text-lg font-semibold">{TOPIC_LABELS[activeCall.topic] || TOPIC_LABELS.other}</h2>
          <p className="mt-1 text-sm text-slate-500">Language: {activeCall.language === "ne" ? "Nepali" : "English"} · No call audio is recorded by WLMS.</p>
          <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-950" role="status">{status || "Connecting…"}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <CallButton type="button" variant="outline" onClick={toggleMute}><span className="inline-flex items-center gap-2">{muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{muted ? "Unmute" : "Mute"}</span></CallButton>
            <CallButton type="button" variant="destructive" onClick={endCall}><PhoneCall className="mr-2 h-4 w-4" />End call</CallButton>
            {audioBlocked && <CallButton type="button" variant="outline" onClick={() => audioRef.current?.play().then(() => setAudioBlocked(false)).catch(() => {})}>Enable caller audio</CallButton>}
          </div>
          <audio ref={audioRef} autoPlay className="hidden" />
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Waiting calls</h2>
              <p className="mt-1 text-sm text-slate-500">This page checks for calls every few seconds while it remains open.</p>
            </div>
            <CallButton type="button" variant="outline" onClick={() => { setLoading(true); void loadQueue(); }} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh</CallButton>
          </div>
          {loading ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-emerald-700" /></div>
          ) : error ? (
            <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>
          ) : calls.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">No callers are waiting.</p>
          ) : (
            <div className="space-y-3">
              {calls.filter((call) => call.status === "waiting_staff").map((call) => (
                <article key={call.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="font-semibold text-slate-900">{TOPIC_LABELS[call.topic] || TOPIC_LABELS.other}</h3>
                    <p className="mt-1 text-sm text-slate-500">{call.language === "ne" ? "Nepali" : "English"} · Requested {new Date(call.created_at).toLocaleTimeString()}</p>
                  </div>
                  <CallButton type="button" onClick={() => accept(call)} disabled={!online || Boolean(busyId)}>
                    {busyId === call.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PhoneCall className="mr-2 h-4 w-4" />}
                    Answer
                  </CallButton>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
        WLMS stores call status and audit events only. It does not store call audio or create transcripts.
      </div>
      {error && activeCall && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {status && !activeCall && <p role="status" className="text-sm text-slate-500">{status}</p>}
    </div>
  );
}

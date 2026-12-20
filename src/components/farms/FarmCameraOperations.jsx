import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, Camera, Clock3, Lightbulb, Loader2, Play, Radio,
  RefreshCw, ShieldAlert, Siren, Square, Volume2, Wifi, WifiOff,
} from "lucide-react";
import { api } from "@/api/apiClient";
import { useAuth } from "@/lib/AuthContext";
import WebRTCPlayer from "@/components/cameras/WebRTCPlayer";
import { Button } from "@/components/ui/button";

function formatDate(value) {
  if (!value) return "समय उपलब्ध छैन";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "समय उपलब्ध छैन" : date.toLocaleString();
}

function eventLabel(event) {
  return event.species || event.species_name || event.event_type || event.event_code ||
    event.detection_type || event.title || "वन्यजन्तु घटना";
}

function eventSource(event) {
  if (event.kind === "detection") return "AI Detection · मानव समीक्षा आवश्यक";
  return "Camera Event · Snapshot";
}

/**
 * Site-authorized farmer camera panel. Live playback uses a short-lived server token;
 * device commands are sent only when the camera's private control profile advertises support.
 */
export default function FarmCameraOperations({ camera, status }) {
  const { user } = useAuth();
  const canOperate = ["super_admin", "user", "farmer"].includes(user?.role);
  const [connection, setConnection] = useState(null);
  const [session, setSession] = useState(null);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [controlBusy, setControlBusy] = useState("");
  const [sirenActive, setSirenActive] = useState(false);
  const [lightActive, setLightActive] = useState(false);
  const [message, setMessage] = useState("");
  const [eventError, setEventError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setEventError("");
    const results = await Promise.allSettled([
      api.cameras.events(camera.id, 20),
      api.entities.DetectionEvent.filter({ camera_id: String(camera.id) }, "-detected_at", 20),
      canOperate ? api.cameras.getControlConnection(camera.id) : Promise.resolve(null),
    ]);
    const cameraEvents = results[0].status === "fulfilled" ? results[0].value : [];
    const detections = results[1].status === "fulfilled" ? results[1].value : [];
    setConnection(results[2].status === "fulfilled" ? results[2].value : null);
    if (results[0].status === "rejected" && results[1].status === "rejected") {
      setEventError("घटना इतिहास लोड गर्न सकिएन। पुनः प्रयास गर्नुहोस्।");
    }
    const merged = [
      ...(Array.isArray(cameraEvents) ? cameraEvents : []).map((item) => ({ ...item, kind: "camera" })),
      ...(Array.isArray(detections) ? detections : []).map((item) => ({ ...item, kind: "detection" })),
    ].sort((a, b) => new Date(b.detected_at || b.created_date || 0) - new Date(a.detected_at || a.created_date || 0));
    setEvents(merged.slice(0, 12));
    setLoading(false);
  }, [camera.id, canOperate]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let disposed = false;
    let retryTimer;
    let socket;
    let delay = 1500;
    const url = new URL(api.cameras.eventFeedUrl(camera.id), window.location.origin);
    url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(url);
      socket.onopen = () => { delay = 1500; };
      socket.onmessage = (messageEvent) => {
        try {
          const envelope = JSON.parse(messageEvent.data || "{}");
          if (envelope.type !== "camera-event" || !envelope.data) return;
          setEvents((current) => [
            { ...envelope.data, kind: "camera" },
            ...current.filter((item) => item.id !== envelope.data.id),
          ].slice(0, 12));
        } catch { /* Ignore malformed event notifications. */ }
      };
      socket.onclose = (event) => {
        if (disposed || event.code === 1008) return;
        retryTimer = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30000);
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      socket?.close(1000, "Farm dashboard camera panel closed");
    };
  }, [camera.id]);

  const startLive = async () => {
    setStarting(true);
    setMessage("");
    try {
      const view = await api.cameras.viewToken(camera.id);
      setSession({
        ...view,
        whep_url: new URL(view.whep_url, window.location.origin).toString(),
      });
    } catch (error) {
      setMessage(error.message || "Live video सुरु गर्न सकिएन।");
    } finally {
      setStarting(false);
    }
  };

  const stopLive = () => setSession(null);

  const controlAvailable = Boolean(
    canOperate && connection?.configured !== false &&
    ["vpn_routed", "p2p_tunnel"].includes(connection?.network_mode)
  );
  const sirenAvailable = controlAvailable && connection?.siren_control_enabled === true;
  const lightAvailable = controlAvailable && connection?.light_control_enabled === true;

  const setDeterrence = async (device, state) => {
    setControlBusy(device);
    setMessage("");
    try {
      const result = await api.cameras.deterrence(camera.id, { device, state });
      if (!result?.success) throw new Error("उपकरणले command स्वीकार गरेको पुष्टि भएन।");
      if (device === "siren") {
        setSirenActive(state === "on");
        if (state === "on") {
          window.setTimeout(() => setSirenActive(false), Math.max(1, Number(result.auto_off_seconds || 10)) * 1000);
        }
      } else {
        setLightActive(state === "manual");
      }
      setMessage(
        device === "siren" && state === "on"
          ? "क्यामेराले Siren command स्वीकार गर्‍यो। सुरक्षा कारणले १० सेकेन्डपछि बन्द गर्ने command पठाइन्छ।"
          : `${device === "light" ? "Light" : "Siren"} command स्वीकार भयो।`
      );
    } catch (error) {
      setMessage(error.message || "उपकरण command असफल भयो।");
    } finally {
      setControlBusy("");
    }
  };

  const orderedEvents = useMemo(() => events, [events]);
  const cameraOnline = status?.online === true;
  const configured = status?.configured === true;

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${cameraOnline ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}><Camera className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h3 className="truncate font-semibold text-slate-900">{camera.name || camera.camera_id || "WLMS Camera"}</h3>
            <p className="mt-0.5 truncate text-xs text-slate-500">{camera.site_name || "Assigned site"} · {camera.camera_id || camera.id}</p>
          </div>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${cameraOnline ? "bg-emerald-100 text-emerald-800" : configured ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
          {cameraOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {cameraOnline ? "Online" : configured ? "Offline / idle" : "Not configured"}
        </span>
      </header>

      <div className="space-y-4 p-4">
        <div className="overflow-hidden rounded-xl bg-slate-950">
          <div className="aspect-video">
            {session ? (
              <WebRTCPlayer
                key={session.token}
                whepEndpoint={session.whep_url}
                token={session.token}
                audioAvailable={session.audio_enabled === true}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-5 text-center text-slate-300">
                <Radio className="h-8 w-8 text-slate-500" />
                <p className="text-sm font-medium">{cameraOnline ? "क्यामेरा Live हेर्न तयार छ" : "क्यामेरा अहिले Live छैन"}</p>
                <p className="text-xs text-slate-500">Live video हेर्न सुरु गर्नुहोस्।</p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-slate-900 px-3 py-2">
            <span className="text-[11px] text-slate-400">{session ? "Secure WebRTC session" : "Live stream बन्द छ"}</span>
            {session ? (
              <Button size="sm" variant="outline" onClick={stopLive} className="h-8 border-slate-600 bg-transparent text-white hover:bg-slate-800"><Square className="mr-1.5 h-3.5 w-3.5" /> Stop</Button>
            ) : (
              <Button size="sm" onClick={startLive} disabled={starting || !configured} className="h-8 bg-emerald-600 hover:bg-emerald-700">
                {starting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}
                {starting ? "Connecting…" : "Watch live"}
              </Button>
            )}
          </div>
        </div>

        {canOperate && (
          <section className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-amber-700" /><h4 className="text-sm font-semibold text-slate-900">Deterrent controls</h4></div>
            <p className="mt-1 text-xs leading-5 text-slate-500">क्यामेरा र private control route ले समर्थन गरेको अवस्थामा मात्र command पठाइन्छ। AI detection ले आफैँ Siren चलाउँदैन।</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {sirenAvailable ? (
                <Button size="sm" disabled={Boolean(controlBusy)} onClick={() => setDeterrence("siren", sirenActive ? "off" : "on")} className={sirenActive ? "bg-rose-800 hover:bg-rose-900" : "bg-rose-600 hover:bg-rose-700"}>
                  <Siren className="mr-1.5 h-4 w-4" />{controlBusy === "siren" ? "Sending…" : sirenActive ? "Turn siren off" : "Siren · 10 sec"}
                </Button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600"><Siren className="h-4 w-4" /> Siren not configured</span>
              )}
              {lightAvailable ? (
                <Button size="sm" variant="outline" disabled={Boolean(controlBusy)} onClick={() => setDeterrence("light", lightActive ? "off" : "manual")}>
                  <Lightbulb className="mr-1.5 h-4 w-4" />{controlBusy === "light" ? "Sending…" : lightActive ? "Turn light off" : "Warning light on"}
                </Button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600"><Lightbulb className="h-4 w-4" /> Light not configured</span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600"><Volume2 className="h-4 w-4" /> External speaker gateway not connected</span>
            </div>
            {message && <p role="status" className="mt-3 rounded-lg bg-slate-50 p-2 text-xs leading-5 text-slate-700">{message}</p>}
            {!connection && !loading && <p className="mt-2 text-xs text-amber-700">नियन्त्रण अवस्था जाँच गर्न सकिएन।</p>}
          </section>
        )}

        <section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h4 className="text-sm font-semibold text-slate-900">Wildlife event history</h4><p className="mt-0.5 text-xs text-slate-500">यो क्यामेरासँग सम्बन्धित घटना र AI detections</p></div>
            <Button size="sm" variant="ghost" onClick={load} disabled={loading} className="h-8"><RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Refresh</Button>
          </div>
          {eventError && <p role="alert" className="mt-2 text-xs text-rose-700">{eventError}</p>}
          {loading ? <p className="py-4 text-center text-xs text-slate-500">घटना लोड हुँदैछ…</p> : orderedEvents.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">यस क्यामेरामा अहिलेसम्म घटना अभिलेख छैन।</p>
          ) : (
            <div className="mt-3 max-h-96 space-y-3 overflow-y-auto pr-1">
              {orderedEvents.map((event, index) => {
                const image = event.photo_url || event.image_url || "";
                const clip = event.video_url || event.clip_url || event.recording_url || "";
                return (
                  <article key={event.id || `${event.kind}-${index}`} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                    {clip ? (
                      <video src={clip} controls playsInline preload="metadata" className="max-h-56 w-full bg-black" />
                    ) : image ? (
                      <a href={image} target="_blank" rel="noreferrer" className="block bg-slate-950">
                        <img src={image} alt={`Wildlife event evidence: ${eventLabel(event)}`} loading="lazy" className="max-h-52 w-full object-contain" />
                      </a>
                    ) : (
                      <div className="flex h-20 items-center justify-center gap-2 text-xs text-slate-500"><AlertTriangle className="h-4 w-4" />Evidence media not attached</div>
                    )}
                    <div className="space-y-1.5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-slate-900">{eventLabel(event)}</p><span className="rounded-full bg-white px-2 py-1 text-[10px] text-slate-600">{event.status || "pending review"}</span></div>
                      <p className="text-[11px] text-slate-500">{eventSource(event)}</p>
                      <p className="flex items-center gap-1 text-[11px] text-slate-600"><Clock3 className="h-3 w-3" />{formatDate(event.detected_at || event.observed_at || event.created_date)}</p>
                      {event.confidence != null && <p className="text-[11px] text-slate-500">AI confidence: {Math.round(Number(event.confidence) * (Number(event.confidence) <= 1 ? 100 : 1))}% · Model: {event.ai_model_version || event.model_version || "not recorded"}</p>}
                      {image && <a href={image} target="_blank" rel="noreferrer" className="inline-flex text-xs font-medium text-emerald-700 hover:underline">Open event snapshot</a>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <span className="text-[11px] text-slate-500">Live video is a current stream, not a saved recording.</span>
          <Link to={`/cameras/${camera.id}/live`} className="text-xs font-semibold text-emerald-700 hover:underline">Full camera console →</Link>
        </footer>
      </div>
    </article>
  );
}

import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/api/apiClient";
import { useAuth } from "@/lib/AuthContext";
import {
  Activity, AlertTriangle, ArrowRight, Bell, Camera, CheckCircle2,
  Clock3, Cpu, MapPin, Radio, RefreshCw, ShieldAlert, Target, Video,
  Wifi, WifiOff,
} from "lucide-react";

const shortcuts = [
  { label: "Live cameras", description: "Open live video, recording and camera controls", href: "/cameras", icon: Video },
  { label: "Devices & equipment", description: "See equipment assigned to your farm", href: "/device-dashboard", icon: Cpu },
  { label: "Wildlife events", description: "Review camera events and wildlife detections", href: "/detections", icon: Target },
  { label: "Alerts & notifications", description: "See warnings and response updates", href: "/notifications", icon: Bell },
  { label: "My reports", description: "Submit and follow wildlife/conflict reports", href: "/hwc", icon: ShieldAlert },
  { label: "My farm records", description: "Browse observations and incident history", href: "/sightings", icon: Activity },
];

function eventTime(item) {
  return item?.detected_at || item?.occurred_at || item?.observed_at || item?.triggered_at || item?.created_date || item?.created_at || "";
}

function formatTime(value) {
  if (!value) return "Time not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time not recorded" : date.toLocaleString();
}

function Metric({ icon: Icon, label, value, detail, tone = "slate" }) {
  const tones = {
    slate: "bg-slate-50 text-slate-700",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-800",
    red: "bg-rose-50 text-rose-700",
    blue: "bg-blue-50 text-blue-700",
  };
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tones[tone] || tones.slate}`}><Icon className="h-4 w-4" /></span>
      </div>
      <div className="mt-3 text-2xl font-bold tabular-nums text-slate-950">{value}</div>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </div>
  );
}

export default function UserDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState({
    sites: [], cameras: [], cameraStatuses: [], sensors: [], devices: [],
    alerts: [], cameraEvents: [], detections: [], observations: [], incidents: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    const requests = await Promise.allSettled([
      api.entities.Site.list("-created_date", 200),
      api.entities.Camera.list("-created_date", 200),
      api.cameras.status(),
      api.entities.Sensor.list("-created_date", 200),
      api.entities.Device.list("-created_date", 200),
      api.entities.Alert.filter({ acknowledged: false }, "-triggered_at", 30),
      api.entities.CameraEvent.list("-detected_at", 30),
      api.entities.DetectionEvent.list("-detected_at", 30),
      api.entities.WildlifeObservation.list("-observed_at", 30),
      api.entities.HwcCase.list("-occurred_at", 30),
    ]);
    const values = requests.map((item) => item.status === "fulfilled" ? item.value : []);
    if (requests.every((item) => item.status === "rejected")) {
      setError("Could not load your WLMS farm information. Please try again.");
    }
    setData({
      sites: values[0] || [],
      cameras: values[1] || [],
      cameraStatuses: values[2] || [],
      sensors: values[3] || [],
      devices: values[4] || [],
      alerts: values[5] || [],
      cameraEvents: values[6] || [],
      detections: values[7] || [],
      observations: values[8] || [],
      incidents: values[9] || [],
    });
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const cameraStatusById = useMemo(
    () => new Map(data.cameraStatuses.map((item) => [String(item.camera_id), item])),
    [data.cameraStatuses]
  );
  const onlineCameras = data.cameras.filter((camera) => cameraStatusById.get(String(camera.id))?.online === true).length;
  const configuredCameras = data.cameras.filter((camera) => cameraStatusById.get(String(camera.id))?.configured).length;
  const offlineCameras = Math.max(0, configuredCameras - onlineCameras);
  const activeEvents = useMemo(() => [
    ...data.cameraEvents.map((item) => ({ ...item, kind: "Camera event", when: eventTime(item) })),
    ...data.detections.map((item) => ({ ...item, kind: "Wildlife detection", when: eventTime(item) })),
    ...data.observations.map((item) => ({ ...item, kind: "Wildlife observation", when: eventTime(item) })),
    ...data.incidents.map((item) => ({ ...item, kind: "Conflict report", when: eventTime(item) })),
  ].sort((a, b) => new Date(b.when || 0) - new Date(a.when || 0)).slice(0, 8), [data]);
  const assignedEquipment = data.devices.length + data.sensors.length;
  const totalRecords = data.cameraEvents.length + data.detections.length + data.observations.length + data.incidents.length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-emerald-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-emerald-300">WLMS · Farm Operations</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">नमस्कार, {user?.full_name || "Farm User"}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-emerald-50/85">
              आफ्नो फार्मको वन्यजन्तु गतिविधि, CCTV live video, उपकरणको अवस्था, चेतावनी र घटना अभिलेख यहाँबाट हेर्नुहोस्।
            </p>
          </div>
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/15 disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5"><MapPin className="h-4 w-4" /> {data.sites.length} assigned site(s)</span>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5"><Bell className="h-4 w-4" /> {data.alerts.length} active alert(s)</span>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5"><Radio className="h-4 w-4" /> {onlineCameras}/{configuredCameras} cameras online</span>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}

      {!loading && data.sites.length === 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="font-semibold text-amber-950">तपाईंको फार्म अझै WLMS खातासँग जोडिएको छैन</h2>
          <p className="mt-1 text-sm leading-6 text-amber-900">खाता सक्रिय छ, तर Super Admin ले तपाईंको फार्म/site assign गर्न बाँकी छ। फार्म assign भएपछि सम्बन्धित camera, device, event र data देखिनेछ।</p>
        </section>
      )}

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric icon={Wifi} label="Cameras online" value={loading ? "—" : onlineCameras} detail={`${configuredCameras} configured camera(s)`} tone="green" />
        <Metric icon={WifiOff} label="Cameras offline" value={loading ? "—" : offlineCameras} detail="Configured cameras not currently streaming" tone={offlineCameras ? "amber" : "slate"} />
        <Metric icon={AlertTriangle} label="Active wildlife alerts" value={loading ? "—" : data.alerts.length} detail="Unacknowledged alerts for assigned sites" tone={data.alerts.length ? "red" : "green"} />
        <Metric icon={Activity} label="Recent records" value={loading ? "—" : totalRecords} detail="Events, detections, observations and reports" tone="blue" />
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Monitoring & response</h2>
            <p className="text-sm text-slate-500">आफ्नो फार्मको निगरानी र प्रतिक्रिया प्रणाली</p>
          </div>
          <Link to="/device-dashboard" className="text-sm font-semibold text-emerald-700 hover:underline">All equipment <ArrowRight className="inline h-4 w-4" /></Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.href} to={item.href} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><Icon className="h-5 w-5" /></span>
                <h3 className="mt-4 font-semibold text-slate-900">{item.label}</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">{item.description}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">Open <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-1" /></span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <div><h2 className="font-semibold text-slate-900">My cameras</h2><p className="mt-1 text-xs text-slate-500">Live status from the WLMS camera service</p></div>
            <Link to="/cameras" className="text-xs font-semibold text-emerald-700 hover:underline">Open cameras</Link>
          </div>
          {loading ? <p className="mt-4 text-sm text-slate-500">Loading camera status…</p> : data.cameras.length === 0 ? <p className="mt-4 text-sm text-slate-500">No camera assigned to your site yet.</p> : (
            <div className="mt-3 space-y-2">
              {data.cameras.slice(0, 6).map((camera) => {
                const status = cameraStatusById.get(String(camera.id));
                const online = status?.online === true;
                return <Link key={camera.id} to="/cameras" className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 hover:bg-emerald-50">
                  <span className="flex min-w-0 items-center gap-3"><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${online ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}><Camera className="h-4 w-4" /></span><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{camera.name || camera.camera_id || "WLMS Camera"}</span><span className="block truncate text-xs text-slate-500">{status?.state || "Not configured"}{status?.last_test_at ? ` · Tested ${formatTime(status.last_test_at)}` : ""}</span></span></span>
                  <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${online ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{online ? "Online" : "Offline"}</span>
                </Link>;
              })}
            </div>
          )}
          {!loading && data.cameraStatuses.some((item) => item.media_service_available === false) && <p className="mt-3 text-xs text-amber-700">Camera streaming service status is unavailable. The displayed connection state may be incomplete.</p>}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Active wildlife alerts</h2><p className="mt-1 text-xs text-slate-500">Warnings for your assigned sites</p></div><Link to="/notifications" className="text-xs font-semibold text-emerald-700 hover:underline">All alerts</Link></div>
          {loading ? <p className="mt-4 text-sm text-slate-500">Loading alerts…</p> : data.alerts.length === 0 ? <p className="mt-4 text-sm text-slate-500">अहिले कुनै सक्रिय चेतावनी छैन।</p> : (
            <div className="mt-3 space-y-2">{data.alerts.slice(0, 6).map((alert) => <div key={alert.id} className="rounded-xl border border-amber-100 bg-amber-50 p-3"><div className="flex items-start justify-between gap-2"><p className="text-sm font-semibold text-amber-950">{alert.title || "Wildlife alert"}</p><span className="text-[10px] font-semibold uppercase text-amber-800">{alert.severity || "notice"}</span></div><p className="mt-1 text-xs leading-5 text-amber-900">{alert.message || "Please review the wildlife alert."}</p><p className="mt-2 flex items-center gap-1 text-[10px] text-amber-800"><Clock3 className="h-3 w-3" />{formatTime(alert.triggered_at || alert.created_date)}</p></div>)}</div>
          )}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">My assigned sites & equipment</h2>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Assigned equipment</p><p className="mt-1 text-xl font-bold text-slate-900">{loading ? "—" : assignedEquipment}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Sensors</p><p className="mt-1 text-xl font-bold text-slate-900">{loading ? "—" : data.sensors.length}</p></div>
          </div>
          {data.sites.length > 0 && <div className="mt-3 space-y-2">{data.sites.map((site) => <Link key={site.id} to="/sites" className="flex items-center justify-between rounded-xl bg-slate-50 p-3 hover:bg-emerald-50"><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{site.name || site.site_name || "Monitoring site"}</span><span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3" />{site.municipality || site.location || site.ward || "Location not specified"}</span></span><ArrowRight className="h-4 w-4 shrink-0 text-slate-400" /></Link>)}</div>}
          <p className="mt-3 text-xs leading-5 text-slate-500">Device inventory counts show equipment assigned to your sites. A device is marked online only when its live service reports that status.</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Recent wildlife events & reports</h2><p className="mt-1 text-xs text-slate-500">AI detections, camera events and human reports are shown separately by source.</p></div><Link to="/detections" className="text-xs font-semibold text-emerald-700 hover:underline">View history</Link></div>
          {loading ? <p className="mt-4 text-sm text-slate-500">Loading event history…</p> : activeEvents.length === 0 ? <p className="mt-4 text-sm text-slate-500">तपाईंको फार्ममा अहिलेसम्म कुनै घटना वा रिपोर्ट छैन।</p> : (
            <div className="mt-3 divide-y divide-slate-100">
              {activeEvents.map((item, index) => <div key={item.id || `${item.kind}-${index}`} className="flex items-start justify-between gap-3 py-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium text-slate-900">{item.species || item.detection_type || item.title || item.event_type || item.kind}</span><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">{item.kind}</span></div><p className="mt-1 text-xs text-slate-500">{item.site_name || item.location_name || "Assigned site"}{item.status ? ` · ${item.status}` : ""}</p></div><span className="shrink-0 text-right text-[10px] text-slate-500">{formatTime(item.when)}</span></div>)}
            </div>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
        <div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /><div><h2 className="font-semibold text-emerald-950">WLMS farm safety & access</h2><p className="mt-1 text-sm leading-6 text-emerald-900">तपाईंले आफ्नो खातामा assign गरिएको फार्मको मात्र camera, event, alert र उपकरणसम्बन्धी जानकारी हेर्न सक्नुहुन्छ। Siren, light वा camera control उपलब्धता सम्बन्धित उपकरणको क्षमता र administrator ले दिएको अनुमतिमा निर्भर हुन्छ। Command पठाएपछि वास्तविक device response नै सफल/असफल अवस्थाको आधार हुनेछ।</p></div></div>
      </section>
    </div>
  );
}

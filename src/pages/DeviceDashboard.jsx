import React, { useEffect, useMemo, useState } from "react";
import { Cpu, Radio, ShieldAlert, Wifi, WifiOff } from "lucide-react";
import { api } from "@/api/apiClient";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import FarmCameraOperations from "@/components/farms/FarmCameraOperations";

export default function DeviceDashboard() {
  const [devices, setDevices] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [cameraStatuses, setCameraStatuses] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const results = await Promise.allSettled([
      api.entities.Device.list("-created_date", 500),
      api.entities.Camera.list("-created_date", 200),
      api.cameras.status(),
    ]);
    setDevices(results[0].status === "fulfilled" ? results[0].value : []);
    setCameras(results[1].status === "fulfilled" ? results[1].value : []);
    setCameraStatuses(results[2].status === "fulfilled" ? results[2].value : []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const statusByCamera = useMemo(
    () => new Map(cameraStatuses.map((item) => [String(item.camera_id), item])),
    [cameraStatuses]
  );
  const online = cameraStatuses.filter((item) => item.online === true).length;
  const offline = cameraStatuses.filter((item) => item.configured && item.online !== true).length;
  const counts = devices.reduce((all, device) => {
    const key = String(device.category || device.device_type || "other").toLowerCase();
    all[key] = (all[key] || 0) + 1;
    return all;
  }, {});

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Farm Monitoring & Equipment"
        description="आफ्नो साइटका CCTV, live stream, वन्यजन्तु घटना र जडित उपकरणहरूको अवस्था एउटै ठाउँमा हेर्नुहोस्।"
        icon={Cpu}
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric icon={Radio} label="Registered cameras" value={loading ? "—" : cameras.length} />
        <Metric icon={Wifi} label="Cameras online" value={loading ? "—" : online} />
        <Metric icon={WifiOff} label="Cameras offline" value={loading ? "—" : offline} />
        <Metric icon={Cpu} label="Equipment records" value={loading ? "—" : devices.length} />
      </section>

      <section className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Telemetry र नियन्त्रणको वास्तविक अवस्था</p>
          <p className="mt-1 leading-6">क्यामेराको Online/Offline अवस्था streaming service बाट आउँछ। अन्य Device/Sensor का inventory records मात्र उपलब्ध छन्; ESP32 बाट signed heartbeat/telemetry नआएसम्म तिनलाई Online भनेर देखाइँदैन। External Speaker को command gateway हाल जोडिएको छैन।</p>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-slate-900">Cameras, live view & wildlife events</h2><p className="text-sm text-slate-500">प्रत्येक क्यामेराको Live stream, समर्थित deterrent controls र event evidence</p></div>
          <button type="button" onClick={load} disabled={loading} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Refresh</button>
        </div>
        {loading ? <p className="py-12 text-center text-sm text-slate-500">Loading farm monitoring…</p> : cameras.length ? (
          <div className="grid gap-4 xl:grid-cols-2">
            {cameras.map((camera) => (
              <FarmCameraOperations
                key={camera.id}
                camera={camera}
                status={statusByCamera.get(String(camera.id))}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white"><EmptyState icon={Radio} title="No cameras assigned" description="क्यामेरा Super Admin ले तपाईंको site मा assign र configure गरेपछि यहाँ देखिन्छ।" /></div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2"><Cpu className="h-5 w-5 text-emerald-700" /><h2 className="font-semibold text-slate-900">Assigned equipment inventory</h2></div>
        <p className="mt-1 text-xs leading-5 text-slate-500">यो सूचीमा site मा assign भएका төхөөрөмжहरू देखिन्छन्। Inventory entry हुनु भनेको төхөөрөмж online वा remotely controllable छ гэсэн प्रमाण होइन।</p>
        {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading equipment…</p> : devices.length ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {devices.map((device) => (
              <article key={device.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-2"><h3 className="font-medium text-slate-900">{device.name || device.device_name || device.device_id || "WLMS device"}</h3><span className="rounded-full bg-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700">{device.status || "Inventory only"}</span></div>
                <p className="mt-1 text-xs text-slate-500">{device.category || device.device_type || "Other equipment"} · {device.site_name || device.site_id || "Site not specified"}</p>
                <p className="mt-2 text-xs text-slate-500">{device.description || device.model || "No additional device details recorded."}</p>
              </article>
            ))}
          </div>
        ) : <div className="mt-4"><EmptyState icon={Cpu} title="No equipment inventory" description="यस site मा उपकरण अभिलेख थपिएको छैन।" /></div>}
        {Object.keys(counts).length > 0 && <p className="mt-4 text-xs text-slate-500">Inventory categories: {Object.entries(counts).map(([key, count]) => `${key}: ${count}`).join(" · ")}</p>}
      </section>
    </div>
  );
}

function Metric({ icon: Icon, label, value }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-slate-500">{label}</span><Icon className="h-4 w-4 text-emerald-700" /></div><div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{value}</div></div>;
}

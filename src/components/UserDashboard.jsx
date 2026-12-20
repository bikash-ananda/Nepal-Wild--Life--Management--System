import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/api/apiClient";
import { useAuth } from "@/lib/AuthContext";
import { Camera, Activity, Cpu, Bell, Leaf, MapPin, ShieldAlert, ArrowRight, RefreshCw } from "lucide-react";

const tiles = [
  { label: "Cameras", key: "cameras", href: "/cameras", icon: Camera, description: "View your farm cameras" },
  { label: "Sensors", key: "sensors", href: "/sensors", icon: Activity, description: "Monitor farm conditions" },
  { label: "Devices", key: "devices", href: "/devices", icon: Cpu, description: "Manage connected devices" },
  { label: "Deterrents", key: "deterrents", href: "/deterrents", icon: ShieldAlert, description: "Manage permitted alerts and deterrents" },
];

export default function UserDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState({ sites: [], cameras: [], sensors: [], devices: [], alerts: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    const requests = await Promise.allSettled([
      api.entities.Site.list("-created_date", 200),
      api.entities.Camera.list("-created_date", 200),
      api.entities.Sensor.list("-created_date", 200),
      api.entities.Device.list("-created_date", 200),
      api.entities.Alert.filter({ acknowledged: false }, "-triggered_at", 30),
    ]);
    const values = requests.map((item) => item.status === "fulfilled" ? item.value : []);
    if (requests.every((item) => item.status === "rejected")) {
      setError("Could not load your farm information. Please try again.");
    }
    setData({
      sites: values[0] || [],
      cameras: values[1] || [],
      sensors: values[2] || [],
      devices: values[3] || [],
      alerts: values[4] || [],
    });
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const deviceCounts = {
    cameras: data.cameras.length,
    sensors: data.sensors.length,
    devices: data.devices.length,
    deterrents: data.devices.filter((item) => item.category === "deterrent").length,
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-800 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-emerald-200">My WLMS</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Welcome, {user?.full_name || "User"}</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-emerald-50/85">
              Monitor your registered farm, check wildlife alerts and operate the devices assigned to your farm.
            </p>
          </div>
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/15 disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5"><Leaf className="h-4 w-4" /> {data.sites.length} assigned farm(s)</span>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5"><Bell className="h-4 w-4" /> {data.alerts.length} active alert(s)</span>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}

      {!loading && data.sites.length === 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="font-semibold text-amber-950">Your farm is not linked yet</h2>
          <p className="mt-1 text-sm leading-6 text-amber-900">Your account is ready, but a WLMS farm has not been assigned. Contact the WLMS administrator to link your farm before operating devices.</p>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">My farm devices</h2>
          <Link to="/devices" className="text-sm font-medium text-emerald-700 hover:underline">View devices</Link>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <Link key={tile.key} to={tile.href} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md">
                <div className="flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><Icon className="h-5 w-5" /></span>
                  <span className="text-2xl font-bold tabular-nums text-slate-900">{loading ? "—" : deviceCounts[tile.key]}</span>
                </div>
                <h3 className="mt-4 font-semibold text-slate-900">{tile.label}</h3>
                <p className="mt-1 text-xs text-slate-500">{tile.description}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">Open <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-1" /></span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">My farms</h2>
          {loading ? <p className="mt-3 text-sm text-slate-500">Loading farms…</p> : data.sites.length === 0 ? <p className="mt-3 text-sm text-slate-500">No farm has been assigned to this account yet.</p> : (
            <div className="mt-3 space-y-2">
              {data.sites.map((site) => <Link key={site.id} to="/sites" className="flex items-center justify-between rounded-xl bg-slate-50 p-3 hover:bg-emerald-50"><span><span className="block text-sm font-medium text-slate-900">{site.name || site.site_name || "Farm"}</span><span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3" />{site.municipality || site.location || "Location not specified"}</span></span><ArrowRight className="h-4 w-4 text-slate-400" /></Link>)}
            </div>
          )}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><h2 className="font-semibold text-slate-900">Wildlife alerts</h2><Link to="/notifications" className="text-xs font-semibold text-emerald-700 hover:underline">All alerts</Link></div>
          {loading ? <p className="mt-3 text-sm text-slate-500">Loading alerts…</p> : data.alerts.length === 0 ? <p className="mt-3 text-sm text-slate-500">No active alerts for your assigned farms.</p> : (
            <div className="mt-3 space-y-2">{data.alerts.slice(0, 5).map((alert) => <div key={alert.id} className="rounded-xl bg-amber-50 p-3"><p className="text-sm font-medium text-amber-950">{alert.title || "Wildlife alert"}</p><p className="mt-1 text-xs text-amber-800">{alert.message || "Please check your farm notification."}</p></div>)}</div>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">Report wildlife activity</h2>
        <p className="mt-1 text-sm text-slate-600">Submit a wildlife sighting or human-wildlife conflict report with a photo and location.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to="/field-capture" className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">Create report</Link>
          <Link to="/hwc" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Report damage</Link>
        </div>
      </section>
    </div>
  );
}

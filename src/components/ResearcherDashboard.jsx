import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/api/apiClient";
import { BookOpen, Camera, ChartNoAxesCombined, ClipboardCheck, FileBarChart, Globe2, Map, RefreshCw, ShieldAlert, Target } from "lucide-react";

const shortcuts = [
  { label: "Wildlife observations", description: "Review field and camera observations", href: "/sightings", icon: Target },
  { label: "AI verification", description: "Check model predictions and evidence", href: "/ai-verification", icon: ClipboardCheck },
  { label: "Research analytics", description: "Explore trends and spatial patterns", href: "/analytics", icon: ChartNoAxesCombined },
  { label: "Research library", description: "Manage research material", href: "/research-manager", icon: BookOpen },
  { label: "Camera observations", description: "Review camera records and events", href: "/cameras", icon: Camera },
  { label: "Research reports", description: "Prepare and review reports", href: "/reports", icon: FileBarChart },
];

export default function ResearcherDashboard() {
  const [data, setData] = useState({ observations: [], detections: [], incidents: [], sites: [], cameras: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    const requests = await Promise.allSettled([
      api.entities.WildlifeObservation.list("-observed_at", 1000),
      api.entities.DetectionEvent.list("-detected_at", 1000),
      api.entities.HwcCase.list("-occurred_at", 500),
      api.entities.Site.list("-created_date", 500),
      api.entities.Camera.list("-created_date", 500),
    ]);
    const values = requests.map((item) => item.status === "fulfilled" ? item.value : []);
    if (requests.every((item) => item.status === "rejected")) setError("Could not load research data. Please try again.");
    setData({ observations: values[0] || [], detections: values[1] || [], incidents: values[2] || [], sites: values[3] || [], cameras: values[4] || [] });
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const stats = [
    { label: "Wildlife observations", value: data.observations.length, icon: Target },
    { label: "AI / camera detections", value: data.detections.length, icon: Camera },
    { label: "Conflict reports", value: data.incidents.length, icon: ShieldAlert },
    { label: "Monitoring sites", value: data.sites.length, icon: Map },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section className="rounded-3xl bg-gradient-to-br from-slate-950 via-blue-950 to-indigo-900 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-blue-200">WLMS Research Workspace</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Research Dashboard</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-50/85">Explore wildlife observations, camera detections, human-wildlife conflict reports and spatial patterns. AI predictions remain separate from human-verified records.</p>
          </div>
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/15 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh</button>
        </div>
        <div className="mt-5 flex items-center gap-2 text-sm text-blue-100"><Globe2 className="h-4 w-4" /> Research data workspace</div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map((stat) => { const Icon = stat.icon; return <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-500">{stat.label}</span><Icon className="h-4 w-4 text-blue-700" /></div><div className="mt-3 text-3xl font-bold tabular-nums text-slate-900">{loading ? "—" : stat.value}</div></div>; })}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-slate-900">Research tools</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shortcuts.map((item) => { const Icon = item.icon; return <Link key={item.href} to={item.href} className="group rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-800"><Icon className="h-5 w-5" /></span><h3 className="mt-4 font-semibold text-slate-900">{item.label}</h3><p className="mt-1 text-xs text-slate-500">{item.description}</p><span className="mt-4 inline-block text-xs font-semibold text-blue-700">Open workspace →</span></Link>; })}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">Data interpretation</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">A camera or AI detection is an observation candidate, not automatically a confirmed species record. Use the verification workflow to record expert decisions and preserve the model name, version, confidence and review provenance.</p>
      </section>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, Bot, CheckCircle2, ClipboardCheck, Database, HardDrive, RefreshCw, Search, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/LanguageContext";
import { api } from "@/api/apiClient";

const copy = {
  en: {
    title: "Database Operations Agent", subtitle: "A guarded operations assistant for the WLMS data platform.",
    readOnly: "Read-only by default", approvals: "Human approvals", noSql: "No generated SQL execution",
    command: "Ask the database agent", placeholder: "e.g. check database health, search species Panthera tigris, show roadmap",
    run: "Run request", diagnostics: "Health diagnostics", quality: "Data quality scan", roadmap: "Project roadmap", lifecycle: "Storage & retention",
    pending: "Approval requests", refresh: "Refresh", target: "Target environment / database", operation: "Operation proposal",
    create: "Create approval proposal", proposalOnly: "Approval records do not execute database changes.",
    noApprovals: "No approval requests yet.", adminOnly: "Administrator access required.",
    unavailable: "Some DBA services are not configured yet.", results: "Latest result", language: "Language",
  },
  ne: {
    title: "Database Operations Agent", subtitle: "WLMS डाटाबेसका लागि नियन्त्रित सञ्चालन सहायक।",
    readOnly: "पूर्वनिर्धारित पढ्ने-मात्र", approvals: "मानव स्वीकृति", noSql: "AI ले बनाएको SQL चल्दैन",
    command: "Database Agent लाई निर्देशन दिनुहोस्", placeholder: "उदाहरण: database health जाँच, प्रजाति खोज Panthera tigris, roadmap देखाऊ",
    run: "निर्देशन चलाउनुहोस्", diagnostics: "स्वास्थ्य जाँच", quality: "डेटा गुणस्तर परीक्षण", roadmap: "परियोजना रोडम्याप", lifecycle: "भण्डारण र डेटा अवधि",
    pending: "स्वीकृति अनुरोधहरू", refresh: "फेरि लोड", target: "लक्ष्य वातावरण / Database", operation: "कार्य प्रस्ताव",
    create: "स्वीकृति प्रस्ताव बनाउनुहोस्", proposalOnly: "स्वीकृति अभिलेखले Database मा परिवर्तन आफैँ गर्दैन।",
    noApprovals: "अहिलेसम्म स्वीकृति अनुरोध छैन।", adminOnly: "Administrator अनुमति आवश्यक छ।",
    unavailable: "केही DBA सेवाहरू अझै कन्फिगर भएका छैनन्।", results: "पछिल्लो नतिजा", language: "भाषा",
  },
};

const operations = [
  ["dba.data_quality.scan", "Data quality scan"],
  ["dba.health.snapshot", "Health snapshot"],
  ["dba.backup.verify", "Backup verification"],
  ["dba.backup.restore_drill", "Isolated restore drill (proposal only)"],
  ["dba.migration.apply", "Migration apply (proposal only)"],
  ["dba.record.repair", "Record repair (proposal only)"],
];

function Panel({ title, icon: Icon, children }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-800"><Icon className="h-4 w-4 text-emerald-700" />{title}</div>{children}</section>;
}
function JsonResult({ value }) {
  if (!value) return null;
  return <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3 text-xs leading-5 text-emerald-100">{JSON.stringify(value, null, 2)}</pre>;
}

export default function DatabaseAgent() {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const t = copy[lang === "en" ? "en" : "ne"];
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [approvals, setApprovals] = useState([]);
  const [target, setTarget] = useState("staging");
  const [operation, setOperation] = useState(operations[0][0]);
  const [parameters, setParameters] = useState("{}");

  const loadApprovals = useCallback(async () => {
    try { const data = await api.databaseAgent.approvals(); setApprovals(data.approvals || []); }
    catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { if (user?.role === "admin") loadApprovals(); }, [user?.role, loadApprovals]);

  const run = async (kind) => {
    setLoading(kind); setError("");
    try {
      let data;
      if (kind === "agent") {
        data = await api.databaseAgent.command(message, lang === "en" ? "en" : "ne");
        setMessage("");
      } else if (kind === "diagnostics") data = await api.databaseAgent.diagnostics();
      else if (kind === "quality") data = await api.databaseAgent.dataQuality();
      else if (kind === "lifecycle") data = await api.databaseAgent.dataLifecycle();
      else data = await api.databaseAgent.roadmap();
      setResult({ kind, data });
    } catch (e) { setError(e.message); }
    finally { setLoading(""); }
  };

  const createProposal = async (event) => {
    event.preventDefault(); setLoading("proposal"); setError("");
    try {
      const parsed = JSON.parse(parameters);
      const data = await api.databaseAgent.createApproval({ operation, target, parameters: parsed });
      setResult({ kind: "proposal", data }); await loadApprovals();
    } catch (e) { setError(e instanceof SyntaxError ? "Parameters must be valid JSON." : e.message); }
    finally { setLoading(""); }
  };

  const decide = async (item, decision) => {
    setLoading(item.id); setError("");
    try {
      await api.databaseAgent.decideApproval(item.id, { decision, payloadHash: item.payloadHash });
      await loadApprovals();
    } catch (e) { setError(e.message); }
    finally { setLoading(""); }
  };

  if (user?.role !== "admin") return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">{t.adminOnly}</div>;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 p-5 text-white sm:p-7">
        <div className="flex items-start gap-3"><div className="rounded-xl bg-emerald-400/15 p-3"><Bot className="h-7 w-7 text-emerald-300" /></div><div className="min-w-0"><h1 className="text-xl font-bold sm:text-2xl">{t.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-300">{t.subtitle}</p></div></div>
        <div className="mt-5 flex flex-wrap gap-2 text-xs">
          {[t.readOnly,t.approvals,t.noSql].map((label) => <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5"><ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />{label}</span>)}
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <button onClick={() => run("diagnostics")} disabled={!!loading} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-emerald-300 disabled:opacity-60"><Activity className="h-5 w-5 text-emerald-700" /><span><strong className="block text-sm">{t.diagnostics}</strong><small className="text-slate-500">PostgreSQL health and capacity</small></span></button>
        <button onClick={() => run("quality")} disabled={!!loading} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-emerald-300 disabled:opacity-60"><Search className="h-5 w-5 text-emerald-700" /><span><strong className="block text-sm">{t.quality}</strong><small className="text-slate-500">Bounded, read-only checks</small></span></button>
        <button onClick={() => run("roadmap")} disabled={!!loading} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-emerald-300 disabled:opacity-60"><Sparkles className="h-5 w-5 text-emerald-700" /><span><strong className="block text-sm">{t.roadmap}</strong><small className="text-slate-500">Evidence-gated project direction</small></span></button>
      </div>

      <button onClick={() => run("lifecycle")} disabled={!!loading} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-emerald-300 disabled:opacity-60"><HardDrive className="h-5 w-5 text-emerald-700" /><span><strong className="block text-sm">{t.lifecycle}</strong><small className="text-slate-500">Read-only storage, orphan media and retention review</small></span></button>

      <Panel title={t.command} icon={Bot}>
        <form onSubmit={(e) => { e.preventDefault(); if (message.trim()) run("agent"); }} className="space-y-3">
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={1000} placeholder={t.placeholder} className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
          <div className="flex justify-end"><button disabled={!message.trim() || !!loading} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{loading === "agent" ? "…" : t.run}</button></div>
        </form>
      </Panel>

      <Panel title={t.pending} icon={ClipboardCheck}>
        <div className="mb-3 flex justify-end"><button onClick={loadApprovals} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"><RefreshCw className="h-3.5 w-3.5" />{t.refresh}</button></div>
        {approvals.length === 0 ? <p className="text-sm text-slate-500">{t.noApprovals}</p> : <div className="space-y-3">{approvals.map((item) => <div key={item.id} className="rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-slate-800">{item.operation}</p><p className="mt-1 text-xs text-slate-500">{item.plan?.target} · {item.risk} · {item.status}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{item.status}</span></div><p className="mt-2 break-all font-mono text-[10px] text-slate-400">Hash: {item.payloadHash}</p>{item.status === "pending" && item.requestedBy !== user.id && <div className="mt-3 flex gap-2"><button disabled={!!loading} onClick={() => decide(item,"approve")} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve</button><button disabled={!!loading} onClick={() => decide(item,"reject")} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">Reject</button></div>}</div>)}</div>}
      </Panel>

      <Panel title={t.create} icon={Database}>
        <p className="mb-3 text-xs text-amber-700">{t.proposalOnly}</p>
        <form onSubmit={createProposal} className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-xs font-medium text-slate-600"><span>{t.operation}</span><select value={operation} onChange={(e) => setOperation(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm">{operations.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="space-y-1 text-xs font-medium text-slate-600"><span>{t.target}</span><input value={target} onChange={(e) => setTarget(e.target.value)} maxLength={200} required className="w-full rounded-lg border border-slate-300 p-2.5 text-sm" /></label>
          <label className="space-y-1 text-xs font-medium text-slate-600 md:col-span-2"><span>Parameters (JSON)</span><textarea value={parameters} onChange={(e) => setParameters(e.target.value)} rows={2} className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs" /></label>
          <div className="md:col-span-2"><button disabled={!!loading} className="rounded-xl border border-emerald-700 px-4 py-2.5 text-sm font-semibold text-emerald-800 disabled:opacity-50">{loading === "proposal" ? "…" : t.create}</button></div>
        </form>
      </Panel>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {result && <Panel title={t.results} icon={CheckCircle2}><p className="mb-2 text-xs text-slate-500">{result.kind}</p><JsonResult value={result.data} /></Panel>}
      <p className="text-center text-xs text-slate-400">{t.unavailable} · WLMS DBA Agent</p>
    </div>
  );
}

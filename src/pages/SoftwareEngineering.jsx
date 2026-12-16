import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clock3, Code2, Loader2, Plus, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { api } from "@/api/apiClient";
import PageHeader from "@/components/PageHeader";

const statusStyle = {
  proposed: "border-amber-200 bg-amber-50 text-amber-800",
  approved: "border-blue-200 bg-blue-50 text-blue-800",
  rejected: "border-slate-200 bg-slate-100 text-slate-700",
  expired: "border-rose-200 bg-rose-50 text-rose-800",
  in_progress: "border-blue-200 bg-blue-50 text-blue-800",
  security_review: "border-violet-200 bg-violet-50 text-violet-800",
  tested: "border-emerald-200 bg-emerald-50 text-emerald-800",
  completed: "border-emerald-200 bg-emerald-50 text-emerald-800",
  blocked: "border-rose-200 bg-rose-50 text-rose-800",
};
const emptyForm = { title: "", objective: "", scope_files: "", implementation_plan: "", risk_assessment: "", test_plan: "", base_commit: "" };

function StatusPill({ status }) {
  return <span className={"inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold " + (statusStyle[status] || statusStyle.proposed)}>{String(status || "proposed").replaceAll("_", " ")}</span>;
}

export default function SoftwareEngineering() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [agentStatus, setAgentStatus] = useState(null);
  const [analysisRequest, setAnalysisRequest] = useState("");
  const [analyzing, setAnalyzing] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError("");
    try { setTasks(await api.engineering.listTasks()); }
    catch (err) { setError(err.message || "Could not load engineering tasks."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { loadTasks(); api.engineering.status().then(setAgentStatus).catch(() => {}); }, [loadTasks]);

  const counts = useMemo(() => ({
    proposed: tasks.filter((task) => task.status === "proposed").length,
    approved: tasks.filter((task) => task.status === "approved").length,
    other: tasks.filter((task) => !["proposed", "approved"].includes(task.status)).length,
  }), [tasks]);

  const updateField = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submitProposal = async (event) => {
    event.preventDefault();
    setSaving(true); setError(""); setNotice("");
    try {
      const payload = { ...form, scope_files: form.scope_files.split("\n").map((path) => path.trim()).filter(Boolean) };
      const result = await api.engineering.createTask(payload);
      setNotice("Proposal saved. Task ID: " + result.task.id);
      setForm(emptyForm); setShowForm(false); await loadTasks();
    } catch (err) { setError(err.message || "Proposal could not be saved."); }
    finally { setSaving(false); }
  };

  const decide = async (task, action) => {
    const message = action === "approve"
      ? "Approve this exact development scope for 72 hours? This records permission only. It does not edit code or deploy."
      : "Reject this development proposal?";
    if (!window.confirm(message)) return;
    setBusyId(task.id); setError(""); setNotice("");
    try {
      if (action === "approve") {
        const result = await api.engineering.approveTask(task.id);
        setNotice(result.message || "Approval recorded. No code was changed.");
      } else {
        await api.engineering.rejectTask(task.id, "Rejected by administrator from Engineering Dashboard.");
        setNotice("Proposal rejected.");
      }
      await loadTasks();
    } catch (err) { setError(err.message || "The decision could not be saved."); }
    finally { setBusyId(""); }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Software Engineering Agent" description="WLMS development proposals, scope approvals and engineering activity." icon={Code2} />
      <section className="grid gap-3 sm:grid-cols-3">
        <Metric icon={Clock3} label="Awaiting approval" value={counts.proposed} />
        <Metric icon={ShieldCheck} label="Approved scopes" value={counts.approved} />
        <Metric icon={Activity} label="Other states" value={counts.other} />
      </section>
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
        <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" /><div>
          <h2 className="font-semibold text-amber-950">Approval is not execution</h2>
          <p className="mt-1 text-sm leading-6 text-amber-900">This stage records a time-limited approval for the listed files and plan. It does not run commands, change repository files, apply database migrations or deploy to production. AI code changes are limited to an approved file scope and a draft GitHub pull request. The independent cybersecurity review gate is still planned; nothing is merged or deployed.</p>
        </div></div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-semibold text-slate-900">AI project analysis</h2><p className="mt-1 text-sm text-slate-600">The agent reads the WLMS main-branch structure and selected architecture files, then drafts a scoped development proposal.</p></div>
          <span className={"rounded-full border px-3 py-1 text-xs font-semibold " + (agentStatus?.model_configured ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800")}>{agentStatus?.model_configured ? "AI planning ready" : "AI provider not configured"}</span>
        </div>
        <form className="mt-4 space-y-3" onSubmit={async (event) => {
          event.preventDefault();
          if (analysisRequest.trim().length < 10 || analyzing) return;
          setAnalyzing(true); setError(""); setNotice("");
          try {
            const result = await api.engineering.analyze(analysisRequest.trim());
            setNotice("AI proposal created after reviewing " + (result.repository_files_reviewed?.length || 0) + " project files. Task ID: " + result.task.id);
            setAnalysisRequest("");
            await loadTasks();
          } catch (err) { setError(err.message || "AI analysis could not be completed."); }
          finally { setAnalyzing(false); }
        }}>
          <textarea value={analysisRequest} onChange={(event) => setAnalysisRequest(event.target.value)} minLength={10} maxLength={3000} rows={3} className={inputClass} placeholder="Describe the WLMS problem, missing feature, bug or improvement you want the engineering agent to investigate." />
          <button type="submit" disabled={!agentStatus?.model_configured || analyzing || analysisRequest.trim().length < 10} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Code2 className="h-4 w-4" />} Analyze repository and draft proposal</button>
          {!agentStatus?.model_configured && <p className="text-xs text-amber-800">Set ENGINEERING_LLM_URL, ENGINEERING_LLM_MODEL and ENGINEERING_LLM_API_KEY in the WLMS server environment to enable AI planning. No provider key is exposed to the browser.</p>}
        </form>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-slate-900">Development proposals</h2><p className="text-sm text-slate-500">Only administrator accounts can view and decide proposals.</p></div>
        <div className="flex gap-2">
          <button onClick={loadTasks} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"><RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")} /> Refresh</button>
          <button onClick={() => setShowForm((value) => !value)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800"><Plus className="h-4 w-4" /> New proposal</button>
        </div>
      </div>
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {showForm && <form onSubmit={submitProposal} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div><h3 className="font-semibold text-slate-900">Create a development proposal</h3><p className="mt-1 text-sm text-slate-500">Specify the exact scope. Paths must be repository-relative.</p></div>
        <Field label="Proposal title"><input required minLength={3} maxLength={160} value={form.title} onChange={(e) => updateField("title", e.target.value)} className={inputClass} placeholder="e.g. Add research project approval workflow" /></Field>
        <Field label="Objective"><textarea required minLength={10} maxLength={5000} rows={3} value={form.objective} onChange={(e) => updateField("objective", e.target.value)} className={inputClass} placeholder="What problem should this change solve?" /></Field>
        <Field label="Files in scope (one path per line)"><textarea required rows={3} value={form.scope_files} onChange={(e) => updateField("scope_files", e.target.value)} className={inputClass} placeholder={"server/src/example.js\nsrc/pages/Example.jsx"} /></Field>
        <Field label="Implementation plan"><textarea required minLength={10} maxLength={12000} rows={4} value={form.implementation_plan} onChange={(e) => updateField("implementation_plan", e.target.value)} className={inputClass} /></Field>
        <Field label="Risk assessment"><textarea maxLength={5000} rows={2} value={form.risk_assessment} onChange={(e) => updateField("risk_assessment", e.target.value)} className={inputClass} /></Field>
        <Field label="Test plan"><textarea required minLength={5} maxLength={5000} rows={3} value={form.test_plan} onChange={(e) => updateField("test_plan", e.target.value)} className={inputClass} placeholder="Tests, build, security checks and acceptance criteria" /></Field>
        <Field label="Base commit SHA (optional)"><input value={form.base_commit} onChange={(e) => updateField("base_commit", e.target.value)} className={inputClass} placeholder="40-character commit SHA" /></Field>
        <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Save proposal</button><button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700">Cancel</button></div>
      </form>}
      {loading ? <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-10 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" /> Loading proposals…</div> : tasks.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><Code2 className="mx-auto h-8 w-8 text-slate-400" /><h3 className="mt-3 font-semibold text-slate-800">No proposals yet</h3><p className="mt-1 text-sm text-slate-500">Create the first scoped development proposal.</p></div> : <div className="space-y-3">
        {tasks.map((task) => <article key={task.id} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold text-slate-900">{task.title}</h3><p className="mt-1 text-xs text-slate-500">Created {new Date(task.created_at).toLocaleString()}</p></div><StatusPill status={task.status} /></div>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{task.objective}</p>
          <div className="mt-4 grid gap-4 lg:grid-cols-2"><div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Files in scope</h4><ul className="mt-2 space-y-1">{(task.scope_files || []).map((path) => <li key={path} className="break-all rounded-md bg-slate-50 px-2 py-1 font-mono text-xs text-slate-700">{path}</li>)}</ul></div><div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Implementation plan</h4><p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{task.implementation_plan}</p></div></div>
          {task.risk_assessment && <p className="mt-3 text-sm text-slate-600"><strong>Risks:</strong> {task.risk_assessment}</p>}
          {task.decision_note && <p className="mt-2 break-words rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{task.decision_note}</p>}
          <p className="mt-2 text-sm text-slate-600"><strong>Tests:</strong> {task.test_plan}</p>
          {task.approval_expires_at && <p className="mt-2 text-xs text-slate-500">Approval expires: {new Date(task.approval_expires_at).toLocaleString()}</p>}
          {task.status === "proposed" && <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4"><button disabled={busyId === task.id} onClick={() => decide(task, "approve")} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"><CheckCircle2 className="h-4 w-4" /> Approve exact scope</button><button disabled={busyId === task.id} onClick={() => decide(task, "reject")} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50"><XCircle className="h-4 w-4" /> Reject</button></div>}
          {task.status === "approved" && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-blue-50 p-3">
            <p className="text-sm text-blue-800">Approval recorded. You may request a draft pull request; nothing will be merged or deployed.</p>
            <button disabled={busyId === task.id || !agentStatus?.code_execution_enabled} onClick={async () => {
              if (!window.confirm("Generate code only within the approved file scope and create a draft GitHub pull request? It will not merge or deploy.")) return;
              setBusyId(task.id); setError(""); setNotice("");
              try {
                const result = await api.engineering.executeTask(task.id);
                setNotice("Draft pull request created: " + result.pull_request);
                await loadTasks();
              } catch (err) { setError(err.message || "Approved implementation could not be generated."); }
              finally { setBusyId(""); }
            }} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><Code2 className="h-4 w-4" /> Generate draft pull request</button>
            {!agentStatus?.code_execution_enabled && <span className="text-xs text-blue-800">Configure the AI provider and fine-grained GitHub token to enable this action.</span>}
          </div>}
          {task.status === "security_review" && <div className="mt-4 rounded-lg bg-violet-50 p-3 text-sm text-violet-900">
            <p>Draft pull request created. Run the independent cybersecurity review before considering a merge.</p>
            <button disabled={busyId === task.id || !agentStatus?.security_review_configured} onClick={async () => {
              setBusyId(task.id); setError(""); setNotice("");
              try {
                const result = await api.engineering.securityReview(task.id);
                setNotice("Independent security review completed: " + result.report.verdict + ". Merge and deployment remain disabled.");
                await loadTasks();
              } catch (err) { setError(err.message || "Security review could not be completed."); }
              finally { setBusyId(""); }
            }} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-violet-300 bg-white px-3 py-2 text-sm font-semibold text-violet-900 disabled:opacity-50"><ShieldCheck className="h-4 w-4" /> Run independent security review</button>
            {!agentStatus?.security_review_configured && <p className="mt-2 text-xs">Configure a separate cybersecurity-review provider and a read-only GitHub token on the server to enable this review.</p>}
          </div>}
          {task.status === "blocked" && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">Execution was blocked. Review the task decision note and create a new proposal if the scope needs to change.</p>}
        </article>)}
      </div>}
    </div>
  );
}
const inputClass = "mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100";
function Field({ label, children }) { return <label className="block text-sm font-medium text-slate-700">{label}{children}</label>; }
function Metric({ icon: Icon, label, value }) { return <div className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500"><Icon className="h-4 w-4" />{label}</div><div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{value}</div></div>; }

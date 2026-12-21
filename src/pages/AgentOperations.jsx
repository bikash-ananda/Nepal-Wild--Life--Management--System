import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Bot, CircleAlert, Clock3, History, ListChecks, Play, Plus, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { api } from "@/api/apiClient";
import { buildAgentTaskInput, canManageAgentOperations, getAgentTaskInputConfig, getAgentTaskInputError } from "@/lib/agentTaskInput";

const STATUS_STYLES = {
  queued: "bg-sky-100 text-sky-800",
  assigned: "bg-blue-100 text-blue-800",
  running: "bg-amber-100 text-amber-800",
  waiting_human: "bg-violet-100 text-violet-800",
  succeeded: "bg-emerald-100 text-emerald-800",
  blocked: "bg-rose-100 text-rose-800",
  failed: "bg-rose-100 text-rose-800",
  cancelled: "bg-slate-100 text-slate-700",
  expired: "bg-slate-100 text-slate-700",
};

function Status({ value }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[value] || "bg-slate-100 text-slate-700"}`}>{String(value || "unknown").replaceAll("_", " ")}</span>;
}

function pretty(value) {
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

export default function AgentOperations() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [agents, setAgents] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState("");
  const [capability, setCapability] = useState("");
  const [message, setMessage] = useState("");
  const [siteId, setSiteId] = useState("");
  const [observationId, setObservationId] = useState("");
  const [sampleId, setSampleId] = useState("");
  const [pullRequestNumber, setPullRequestNumber] = useState("");
  const [operation, setOperation] = useState("");
  const [approvalTarget, setApprovalTarget] = useState("");
  const [approvalParameters, setApprovalParameters] = useState("{}");
  const [taskDetails, setTaskDetails] = useState({});
  const [expandedTasks, setExpandedTasks] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [registry, taskResult] = await Promise.all([
        api.agents.registry(),
        api.agents.tasks({ limit: 50 }),
      ]);
      const nextAgents = registry.agents || [];
      setAgents(nextAgents);
      setTasks(taskResult.tasks || []);
      setSelectedAgent((current) => current || nextAgents.find((agent) => agent.id === "orchestrator")?.id || nextAgents[0]?.id || "");
    } catch (err) {
      setError(err.message || "Agent operations could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (canManageAgentOperations(user?.role)) load(); }, [user?.role, load]);

  const activeAgent = useMemo(() => agents.find((agent) => agent.id === selectedAgent), [agents, selectedAgent]);
  const inputConfig = getAgentTaskInputConfig(capability);
  const inputError = getAgentTaskInputError({ capability, message, sampleId, observationId, pullRequestNumber, operation, target: approvalTarget, parameters: approvalParameters });
  useEffect(() => {
    if (activeAgent?.capabilities?.length && !activeAgent.capabilities.includes(capability)) {
      setCapability(activeAgent.capabilities[0]);
    }
  }, [activeAgent, capability]);

  const createTask = async (event) => {
    event.preventDefault();
    if (!selectedAgent || !capability || inputError) return;
    setBusy("create");
    setError("");
    try {
      const taskInput = buildAgentTaskInput({ capability, message, sampleId, observationId, pullRequestNumber, operation, target: approvalTarget, parameters: approvalParameters });
      const task = await api.agents.createTask({
        assigned_agent_id: selectedAgent,
        capability,
        payload: taskInput.payload,
        input_refs: taskInput.input_refs,
        site_id: siteId.trim() || null,
        purpose: "admin_agent_console",
        language: "ne",
        idempotency_key: globalThis.crypto?.randomUUID?.() || `wlms-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        deadline: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      });
      toast({ title: "Agent task created", description: "Task queued. Run it explicitly from the task list." });
      setMessage("");
      setObservationId("");
      setSampleId("");
      setPullRequestNumber("");
      setOperation("");
      setApprovalTarget("");
      setApprovalParameters("{}");
      setShowForm(false);
      await load();
      if (task.task?.id) setTasks((current) => current);
    } catch (err) {
      setError(err.message || "Task could not be created.");
    } finally {
      setBusy("");
    }
  };

  const executeTask = async (task) => {
    setBusy(task.id);
    setError("");
    try {
      const result = await api.agents.executeTask(task.id);
      toast({ title: "Agent task finished", description: `Status: ${result.task?.status || "updated"}` });
      await load();
    } catch (err) {
      setError(err.message || "Agent task could not be executed.");
    } finally {
      setBusy("");
    }
  };

  const toggleTaskHistory = async (task) => {
    const expanded = !expandedTasks[task.id];
    setExpandedTasks((current) => ({ ...current, [task.id]: expanded }));
    if (!expanded || taskDetails[task.id] || busy) return;

    setBusy(`history:${task.id}`);
    setError("");
    try {
      const response = await api.agents.getTask(task.id);
      setTaskDetails((current) => ({ ...current, [task.id]: response.task }));
    } catch (err) {
      setError(err.message || "Task audit history could not be loaded.");
      setExpandedTasks((current) => ({ ...current, [task.id]: false }));
    } finally {
      setBusy("");
    }
  };

  const retryTask = async (task) => {
    if (!["failed", "blocked"].includes(task.status) || Number(task.attempts || 0) >= 3) return;
    setBusy(task.id);
    setError("");
    try {
      const response = await api.agents.retryTask(task.id);
      const detail = await api.agents.getTask(task.id);
      setTaskDetails((current) => ({ ...current, [task.id]: detail.task }));
      toast({ title: "Agent task re-queued", description: `${response.task?.attempts || task.attempts || 0} of 3 attempts used. Execution remains explicit.` });
      await load();
    } catch (err) {
      setError(err.message || "Agent task could not be retried.");
    } finally {
      setBusy("");
    }
  };

  if (!canManageAgentOperations(user?.role)) {
    return <div className="rounded-2xl border border-rose-200 bg-white p-6"><ShieldCheck className="mb-2 h-6 w-6 text-rose-600" /><h2 className="font-semibold text-slate-900">Administrator access required</h2><p className="mt-1 text-sm text-slate-600">Agent task creation and execution are restricted to administrators.</p></div>;
  }

  const counts = tasks.reduce((acc, task) => { acc[task.status] = (acc[task.status] || 0) + 1; return acc; }, {});
  return (
    <div className="space-y-6">
      <PageHeader title="WLMS Agent Operations" description="Monitor the shared agent registry, create bounded tasks, and explicitly execute authorized work." icon={Bot} />
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={Bot} label="Registered agents" value={agents.length} />
        <Metric icon={Activity} label="Recent tasks" value={tasks.length} />
        <Metric icon={Clock3} label="Waiting / queued" value={(counts.queued || 0) + (counts.waiting_human || 0)} />
        <Metric icon={CircleAlert} label="Blocked / failed" value={(counts.blocked || 0) + (counts.failed || 0)} />
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-semibold text-slate-900">Agent registry</h2><p className="text-sm text-slate-500">Status reflects implemented capability, not provider availability.</p></div>
        <div className="flex gap-2">
          <button type="button" onClick={load} disabled={loading || !!busy} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh</button>
          <button type="button" onClick={() => setShowForm((value) => !value)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white"><Plus className="h-4 w-4" />New task</button>
        </div>
      </div>
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      {showForm && <form onSubmit={createTask} className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5">
        <div><h3 className="font-semibold text-slate-900">Create Agent task</h3><p className="mt-1 text-xs text-slate-500">Creating a task does not execute it. Provider-dependent tasks may finish as blocked until their integrations are configured.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">Agent<select required value={selectedAgent} onChange={(event) => setSelectedAgent(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} — {agent.status}</option>)}</select></label>
          <label className="block text-sm font-medium text-slate-700">Capability<select required value={capability} onChange={(event) => setCapability(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">{(activeAgent?.capabilities || []).map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        </div>
        {inputConfig.messageRequired && <label className="block text-sm font-medium text-slate-700">Task instruction<textarea required minLength={2} maxLength={2000} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="नेपाली वा English मा कार्य स्पष्ट लेख्नुहोस्…" className="mt-1.5 w-full rounded-lg border border-slate-300 p-3 text-sm" /></label>}
        {inputConfig.searchTermRequired && <label className="block text-sm font-medium text-slate-700">Species name or search term<input required value={message} onChange={(event) => setMessage(event.target.value)} maxLength={200} placeholder="For example: rhesus macaque or रातो बाँदर" className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>}
        {inputConfig.verificationSampleRequired && <label className="block text-sm font-medium text-slate-700">Verification Sample ID<input required value={sampleId} onChange={(event) => setSampleId(event.target.value)} maxLength={180} placeholder="Sample ID linked to the uploaded photo" className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /><span className="mt-1 block text-xs font-normal text-slate-500">This reads the existing SpeciesNet job for the photo. Predictions remain unverified until a human reviewer confirms them.</span></label>}
        {inputConfig.observationRequired && <label className="block text-sm font-medium text-slate-700">Existing Wildlife Observation ID<input required value={observationId} onChange={(event) => setObservationId(event.target.value)} maxLength={180} placeholder="Paste an authorized observation ID" className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /><span className="mt-1 block text-xs font-normal text-slate-500">This check is read-only. It will not create records or confirm a species.</span></label>}
        {inputConfig.pullRequestRequired && <label className="block text-sm font-medium text-slate-700">WLMS GitHub pull request number<input required type="number" min="1" max="1000000" step="1" value={pullRequestNumber} onChange={(event) => setPullRequestNumber(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /><span className="mt-1 block text-xs font-normal text-slate-500">The reviewer is read-only and cannot merge or deploy.</span></label>}
        {inputConfig.dbaApprovalRequired && <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium text-slate-700">Reviewed operation ID<input required value={operation} onChange={(event) => setOperation(event.target.value)} maxLength={100} placeholder="For example: dba.health.snapshot" className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label><label className="block text-sm font-medium text-slate-700">Target<input required value={approvalTarget} onChange={(event) => setApprovalTarget(event.target.value)} maxLength={200} placeholder="Database or approved target" className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label><label className="block text-sm font-medium text-slate-700 sm:col-span-2">Parameters (JSON object)<textarea value={approvalParameters} onChange={(event) => setApprovalParameters(event.target.value)} rows={2} className="mt-1.5 w-full rounded-lg border border-slate-300 p-3 font-mono text-sm" /></label><p className="text-xs text-slate-600 sm:col-span-2">This creates an approval request only. It does not run a database operation. The operation must be in the server’s fixed review catalogue.</p></div>}
        {inputError && <p role="alert" className="text-sm text-rose-700">{inputError}</p>}
        <label className="block text-sm font-medium text-slate-700">Site ID (optional)<input value={siteId} onChange={(event) => setSiteId(event.target.value)} maxLength={180} placeholder="Use a site ID to scope the task" className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>
        <div className="flex flex-wrap gap-2"><button type="submit" disabled={!!busy || !selectedAgent || !capability || Boolean(inputError)} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy === "create" ? "Creating…" : "Create queued task"}</button><button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700">Cancel</button></div>
      </form>}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        {loading ? <div className="py-10 text-center text-sm text-slate-500">Loading Agent registry and tasks…</div> : agents.length === 0 ? <div className="py-10 text-center text-sm text-slate-500">No registered agents returned.</div> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {agents.map((agent) => <article key={agent.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex items-start justify-between gap-2"><h3 className="font-semibold text-slate-900">{agent.name}</h3><Status value={agent.status} /></div>
            <p className="mt-2 text-sm leading-5 text-slate-600">{agent.description}</p>
            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Capabilities</p>
            <div className="mt-2 flex flex-wrap gap-1.5">{(agent.capabilities || []).map((item) => <span key={item} className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700">{item}</span>)}</div>
          </article>)}
        </div>}
      </section>
      <section className="space-y-3">
        <div className="flex items-center gap-2"><ListChecks className="h-5 w-5 text-slate-600" /><h2 className="font-semibold text-slate-900">Recent Agent tasks</h2></div>
        {!loading && tasks.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">No Agent tasks have been created yet.</div> : tasks.map((task) => {
          const attempts = Number(task.attempts || 0);
          const canRetry = ["failed", "blocked"].includes(task.status) && attempts < 3;
          const detail = taskDetails[task.id];
          const events = Array.isArray(detail?.events) ? detail.events : [];
          return <article key={task.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold text-slate-900">{task.assigned_agent_id} <span className="font-normal text-slate-500">/ {task.requested_capability}</span></h3><p className="mt-1 break-all text-xs text-slate-400">{task.id}</p></div><Status value={task.status} /></div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500"><span>Created {task.created_at ? new Date(task.created_at).toLocaleString() : "—"}</span><span>Attempts {attempts}/3</span>{task.site_id && <span>Site: {task.site_id}</span>}{task.error_code && <span className="font-semibold text-rose-700">Error: {task.error_code}</span>}</div>
            {task.result && <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-slate-700">View task result</summary><pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">{pretty(task.result)}</pre></details>}
            <div className="mt-3 flex flex-wrap gap-2">
              {task.status === "queued" && <button type="button" onClick={() => executeTask(task)} disabled={!!busy} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"><Play className="h-4 w-4" />{busy === task.id ? "Running…" : "Execute task"}</button>}
              {canRetry && <button type="button" onClick={() => retryTask(task)} disabled={!!busy} className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 disabled:opacity-50"><RotateCcw className="h-4 w-4" />{busy === task.id ? "Re-queuing…" : "Retry task"}</button>}
              {["failed", "blocked"].includes(task.status) && attempts >= 3 && <span className="self-center text-xs font-medium text-slate-500">Retry limit reached.</span>}
              <button type="button" onClick={() => toggleTaskHistory(task)} disabled={!!busy} aria-expanded={!!expandedTasks[task.id]} aria-controls={`agent-task-history-${task.id}`} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"><History className="h-4 w-4" />{expandedTasks[task.id] ? "Hide audit history" : "Audit history"}</button>
            </div>
            {expandedTasks[task.id] && <div id={`agent-task-history-${task.id}`} className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="grid gap-2 text-xs text-slate-600 sm:grid-cols-2"><p className="break-all"><span className="font-semibold">Correlation:</span> {detail?.correlation_id || task.correlation_id || "—"}</p><p className="break-all"><span className="font-semibold">Parent task:</span> {detail?.parent_task_id || task.parent_task_id || "None"}</p></div>
              {!detail ? <p className="mt-3 text-sm text-slate-500">Loading task history…</p> : events.length === 0 ? <p className="mt-3 text-sm text-slate-500">No audit events recorded for this task.</p> : <ol className="mt-3 space-y-3 border-l border-slate-300 pl-4">{events.map((event, index) => <li key={`${event.event_type}-${event.created_at}-${index}`} className="relative"><span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-emerald-600" /><p className="text-sm font-semibold text-slate-800">{String(event.event_type || "event").replaceAll("_", " ")}</p><p className="mt-0.5 text-xs text-slate-500">{event.created_at ? new Date(event.created_at).toLocaleString() : "—"} · {event.actor_type || "system"}{event.from_status || event.to_status ? ` · ${event.from_status || "start"} → ${event.to_status || "unchanged"}` : ""}</p>{event.details && <details className="mt-1"><summary className="cursor-pointer text-xs font-medium text-slate-600">Event details</summary><pre className="mt-1 max-h-48 overflow-auto rounded bg-slate-900 p-2 text-xs text-slate-100">{pretty(event.details)}</pre></details>}</li>)}</ol>}
            </div>}
          </article>;
        })}
      </section>
      <p className="text-xs leading-5 text-slate-500">Safety: execution is explicit and admin-only. External calls, WhatsApp sends, physical device control, destructive database operations, code merges and production deployments remain unavailable unless their separate provider, approval and safety gates are implemented.</p>
    </div>
  );
}

function Metric({ icon: Icon, label, value }) {
  return <article className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500"><Icon className="h-4 w-4" />{label}</div><div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{value}</div></article>;
}

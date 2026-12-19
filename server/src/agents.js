import { randomUUID } from "node:crypto";

/**
 * WLMS Agent Foundation (Phase 1).
 *
 * This registry is intentionally deterministic: it describes specialist
 * capabilities and routes requests, but never executes tools or makes
 * operational decisions. Provider-backed reasoning is added behind these
 * contracts in later phases.
 */

export const AGENT_REGISTRY = Object.freeze([
  { id: "orchestrator", name: "WLMS AI Orchestrator", phase: 1, status: "active", description: "Coordinates specialist agents through bounded, audited task routing and capability checks.", capabilities: ["task_routing", "agent_status"], permissions: ["agent:read"] },
  { id: "project-director", name: "WLMS Project Director / Roadmap Agent", phase: 1, status: "partial", description: "Returns an evidence-gated, read-only project roadmap; production completion requires independently verified gates and evidence.", capabilities: ["project_roadmap"], permissions: ["project:read"] },
  { id: "software-engineering", name: "WLMS Software Engineering Agent", phase: 1, status: "partial", description: "The lead full-stack engineering specialist: understands the existing WLMS architecture, identifies required software, plans and reviews frontend/backend/database/API work, proposes safe code changes, tests and release plans. It must reuse existing modules and obtain approval for protected operations.", capabilities: ["project_architecture_audit", "software_requirements_analysis", "technology_market_research", "technology_evaluation", "system_gap_analysis", "fullstack_development", "frontend_backend_api_design", "database_schema_review", "bug_analysis", "code_change_proposal", "task_proposal_persistence", "scope_bound_human_approval", "repository_aware_ai_planning", "approved_github_pull_request_execution", "approved_code_implementation", "test_planning", "security_review_coordination", "release_and_rollback_planning", "technical_documentation"], permissions: ["project:read", "research:web", "code:propose", "code:apply_approved", "test:run", "security:review_required", "release:request"] },
  { id: "wildlife-recognition", name: "Wildlife Recognition Agent", phase: 2, status: "partial", description: "Extends the existing authenticated image-analysis and human-review workflow; analyzes authorized images and model detections; all outputs remain unverified.", capabilities: ["image_analysis", "detection_review"], permissions: ["media:read", "ai:analyze"] },
  { id: "wildlife-knowledge", name: "Wildlife Knowledge Agent", phase: 2, status: "partial", description: "Searches the current read-only WLMS Master Species catalogue and returns taxonomy and provenance; external authoritative registry synchronization remains planned.", capabilities: ["species_lookup", "knowledge_retrieval"], permissions: ["knowledge:read"] },
  { id: "conflict-analysis", name: "Human-Wildlife Conflict Agent", phase: 2, status: "partial", description: "Provides bounded, site-scoped read-only summaries of HwcCase, Incident and WildlifeObservation records; does not predict risk or trigger interventions.", capabilities: ["conflict_summary", "risk_triage"], permissions: ["incident:read", "review:create"] },
  { id: "emergency-response", name: "Emergency Response Agent", phase: 3, status: "partial", description: "Provides human-reviewed incident triage drafts from stored Incident, HwcCase and ResponseAction records; provider dispatch and acknowledgements are not enabled.", capabilities: ["sos_triage", "response_coordination"], permissions: ["incident:read", "notification:request"] },
  { id: "communications", name: "AI Call & Communication Agent", phase: 3, status: "partial", description: "Prepares bounded message drafts and reports provider delivery as unavailable until phone and WhatsApp integrations are configured; never claims unconfirmed delivery.", capabilities: ["message_draft", "delivery_status"], permissions: ["notification:draft", "notification:send_approved"] },
  { id: "field-research", name: "Field Research Agent", phase: 3, status: "partial", description: "Checks referenced observations for research-field completeness without changing records or confirming species; summarizes published ResearchStudy records. Study-protocol workflows remain planned.", capabilities: ["observation_assist", "research_summary"], permissions: ["research:read", "research:draft"] },
  { id: "sensor-iot", name: "Sensor & IoT Agent", phase: 3, status: "partial", description: "Reads site-scoped Sensor, Device, EdgeDevice and Camera inventory metadata; live telemetry ingestion and physical actuation are not enabled.", capabilities: ["device_health", "telemetry_summary"], permissions: ["device:read"] },
  { id: "database-management", name: "Database Management Agent", phase: 4, status: "existing", description: "Uses the existing database observer and approved operational controls.", capabilities: ["database_health", "data_quality", "migration_status", "dba_intent_dispatch", "dba_approval_request", "data_lifecycle", "master_species_lookup"], permissions: ["database:observe"] },
  { id: "mesh-network", name: "Mesh Network Agent", phase: 4, status: "planned", description: "Android peer-to-peer transport, encrypted durable queue, multi-hop routing and server sync are not yet integrated; status requests fail honestly as unavailable.", capabilities: ["mesh_status", "sync_queue"], permissions: ["mesh:read"] },
  { id: "report-analytics", name: "Report & Analytics Agent", phase: 4, status: "partial", description: "Produces bounded, site-scoped summaries of recent operational records; does not claim full historical totals.", capabilities: ["report_draft", "trend_summary"], permissions: ["report:read", "report:draft"] },
  { id: "security-audit", name: "WLMS Cybersecurity Agent", phase: 1, status: "partial", description: "Read-only model-assisted pull-request security review is available through shared orchestration when a separate reviewer model and GitHub read-only token are configured. Continuous dependency, API, authentication, database, server, and deployment monitoring remains planned; no autonomous remediation or merge authority.", capabilities: ["secure_code_review", "audit_review"], permissions: ["project:read", "security:review", "audit:read"] },
]);

const ROUTES = Object.freeze([
  { agent_id: "project-director", patterns: [/\b(project roadmap|roadmap|project plan|milestone plan|completion matrix|completion status)\b/i], reason: "project_roadmap" },
  { agent_id: "software-engineering", patterns: [/\b(software|develop|development|developer|engineer|engineering|full.?stack|frontend|backend|api|bug|debug|code|coding|refactor|feature|module|architecture|deploy|deployment|release|test|testing|update|upgrade|github|repository|repo)\b/i], reason: "software_engineering" },
  { agent_id: "wildlife-recognition", patterns: [/\b(photo|image|picture|camera|cctv)\b/i], reason: "wildlife_image_or_camera" },
  { agent_id: "wildlife-knowledge", patterns: [/\b(species|animal|habitat|biodiversity)\b/i], reason: "wildlife_knowledge" },
  { agent_id: "conflict-analysis", patterns: [/\b(conflict|crop|damage|risk|raid)\b/i], reason: "human_wildlife_conflict" },
  { agent_id: "emergency-response", patterns: [/\b(sos|emergency|urgent|rescue)\b/i], reason: "emergency" },
  { agent_id: "communications", patterns: [/\b(call|whatsapp|sms|notify|message)\b/i], reason: "communications" },
  { agent_id: "field-research", patterns: [/\b(observation|wildlife report|field sighting)\b/i], reason: "observation_assist" },
  { agent_id: "field-research", patterns: [/\b(research|study|field|survey)\b/i], reason: "field_research" },
  { agent_id: "sensor-iot", patterns: [/\b(sensor|esp32|device|telemetry|relay)\b/i], reason: "sensor_iot" },
  { agent_id: "database-management", patterns: [/\b(database|postgres|sql|migration)\b/i], reason: "database_management" },
  { agent_id: "mesh-network", patterns: [/\b(mesh|offline network|peer.to.peer)\b/i], reason: "mesh_network" },
  { agent_id: "report-analytics", patterns: [/\b(report|analytics|statistics|dashboard)\b/i], reason: "report_analytics" },
  { agent_id: "security-audit", patterns: [/\b(security|permission|audit|access)\b/i], reason: "security_audit" },
]);

// JavaScript \b is ASCII-oriented and unreliable around Devanagari text.
const NEPALI_ROUTES = Object.freeze([
  { agent_id: "project-director", pattern: /परियोजना रोडम्याप|परियोजना योजना|परियोजना प्रगति|अगिल्लो चरण/i, reason: "project_roadmap" },
  { agent_id: "software-engineering", pattern: /सफ्टवेयर|विकास|प्रोग्रामिङ|कोड|इन्जिनियर|अपडेट|त्रुटि|बग|मोड्युल|प्रणाली विकास/i, reason: "software_engineering" },
  { agent_id: "wildlife-recognition", pattern: /वन्यजन्तु पहिचान|फोटो|तस्बिर|क्यामेरा/i, reason: "wildlife_image_or_camera" },
  { agent_id: "wildlife-knowledge", pattern: /प्रजाति|बासस्थान|जैविक विविधता|जनावर/i, reason: "wildlife_knowledge" },
  { agent_id: "conflict-analysis", pattern: /क्षति|बाली|जोखिम|द्वन्द्व/i, reason: "human_wildlife_conflict" },
  { agent_id: "emergency-response", pattern: /आपत्कालीन|उद्धार|आपत/i, reason: "emergency" },
  { agent_id: "communications", pattern: /फोन|सूचना|सन्देश/i, reason: "communications" },
  { agent_id: "field-research", pattern: /अवलोकन|वन्यजन्तु देखियो|जनावर देखियो|वन्यजन्तुको रिपोर्ट/i, reason: "observation_assist" },
  { agent_id: "field-research", pattern: /अनुसन्धान|अध्ययन|सर्वेक्षण/i, reason: "field_research" },
  { agent_id: "sensor-iot", pattern: /सेन्सर|उपकरण/i, reason: "sensor_iot" },
  { agent_id: "database-management", pattern: /डेटाबेस|डाटाबेस/i, reason: "database_management" },
  { agent_id: "mesh-network", pattern: /मेश|अफलाइन नेटवर्क/i, reason: "mesh_network" },
  { agent_id: "report-analytics", pattern: /प्रतिवेदन|विश्लेषण|तथ्याङ्क/i, reason: "report_analytics" },
  { agent_id: "security-audit", pattern: /सुरक्षा|अनुमति|अडिट/i, reason: "security_audit" },
]);

const APPROVAL_REQUIRED = new Set([
  "notification:send_approved", "incident:close", "model:activate",
  "database:write", "database:migrate", "device:control",
  "deterrent:activate", "deployment:production", "public:release",
]);

export const TASK_STATUSES = Object.freeze([
  "queued", "assigned", "running", "waiting_human", "succeeded", "failed", "cancelled", "expired",
]);
const TERMINAL = new Set(["succeeded", "failed", "cancelled", "expired"]);
const TRANSITIONS = Object.freeze({
  queued: new Set(["assigned", "cancelled", "expired", "failed"]),
  assigned: new Set(["running", "queued", "cancelled", "expired", "failed"]),
  running: new Set(["waiting_human", "succeeded", "failed", "cancelled", "expired"]),
  waiting_human: new Set(["queued", "succeeded", "failed", "cancelled", "expired"]),
  succeeded: new Set(), failed: new Set(), cancelled: new Set(), expired: new Set(),
});

const cleanString = (value, name, max = 200) => {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(`${name} must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
};
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}
export function stableScopeHash(scope) {
  // Deterministic scope binding only; not a cryptographic signature.
  return JSON.stringify(canonicalize(scope));
}
export function listAgents() {
  return AGENT_REGISTRY.map((agent) => ({ ...agent, capabilities: [...agent.capabilities], permissions: [...agent.permissions] }));
}
export function routeAgentRequest(input) {
  const text = String(input ?? "").trim().slice(0, 2000);
  if (!text) return { agent_id: "orchestrator", reason: "empty_request", requires_human_approval: false, execution: "not_started" };
  const match = NEPALI_ROUTES.find((route) => route.pattern.test(text))
    || ROUTES.find((route) => route.patterns.some((pattern) => pattern.test(text)));
  return { agent_id: match?.agent_id || "orchestrator", reason: match?.reason || "general_or_unclassified", requires_human_approval: false, execution: "not_started" };
}
export function requiresHumanApproval(permission) {
  return APPROVAL_REQUIRED.has(String(permission || ""));
}
export function resolveCapability(capability, agents = AGENT_REGISTRY) {
  const requested = cleanString(capability, "requested_capability", 120);
  const matches = agents.filter((agent) => agent.capabilities.includes(requested));
  if (!matches.length) return { supported: false, status: "unsupported", capability: requested, agent: null };
  if (matches.length > 1) return { supported: false, status: "ambiguous", capability: requested, agent: null };
  const agent = matches[0];
  return {
    supported: true,
    status: agent.status === "planned" || agent.status === "disabled" ? "unavailable" : "available",
    capability: requested,
    agent: { id: agent.id, status: agent.status, permissions: [...agent.permissions] },
  };
}

/**
 * Requester identity and grants must come from authenticated server context.
 * Client-supplied requester and permission_context fields are never trusted.
 */
export function createTaskEnvelope(input, authority, { now = Date.now, maxDeadlineMs = 86400000 } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("task input must be an object");
  if (!authority || typeof authority !== "object") throw new TypeError("trusted authority context is required");
  const requester = authority.requester;
  if (!requester || !["user", "agent", "system"].includes(requester.type)) throw new TypeError("trusted requester type is invalid");
  const trustedRequester = { type: requester.type, id: cleanString(requester.id, "requester.id", 160) };
  const permissions = Array.isArray(authority.permissions) ? authority.permissions : [];
  if (permissions.some((p) => typeof p !== "string" || p.length > 120)) throw new TypeError("trusted permissions are invalid");
  const requested_capability = cleanString(input.requested_capability, "requested_capability", 120);
  const idempotency_key = cleanString(input.idempotency_key, "idempotency_key", 160);
  if (!/^[A-Za-z0-9._:-]+$/.test(idempotency_key)) throw new TypeError("idempotency_key contains unsupported characters");
  const deadlineMs = Date.parse(input.deadline);
  const current = Number(now());
  if (!Number.isFinite(deadlineMs) || deadlineMs <= current || deadlineMs > current + maxDeadlineMs) {
    throw new RangeError("deadline must be in the future and within the allowed task window");
  }
  const refs = input.input_refs ?? [];
  if (!Array.isArray(refs) || refs.length > 20) throw new TypeError("input_refs must contain at most 20 references");
  const input_refs = refs.map((ref) => {
    if (!ref || typeof ref !== "object") throw new TypeError("each input reference must be an object");
    return { type: cleanString(ref.type, "input_ref.type", 60), id: cleanString(ref.id, "input_ref.id", 200) };
  });
  if (!input.scope || typeof input.scope !== "object" || Array.isArray(input.scope)) throw new TypeError("scope must be an object");
  if (Object.keys(input.scope).some((key) => !["site_id", "purpose"].includes(key))) throw new TypeError("scope contains unsupported fields");
  const site_id = input.scope.site_id ? cleanString(input.scope.site_id, "scope.site_id", 160) : null;
  const allowedSites = new Set([
    ...(Array.isArray(authority.allowed_site_ids) ? authority.allowed_site_ids : []),
    ...(authority.site_id ? [authority.site_id] : []),
  ]);
  if (site_id && !allowedSites.has(site_id)) throw new Error("site scope is not authorized by server context");
  const scope = {
    ...(site_id ? { site_id } : {}),
    purpose: cleanString(input.scope.purpose, "scope.purpose", 120),
  };
  const parent_task_id = authority.parent_task_id == null ? null : cleanString(authority.parent_task_id, "authority.parent_task_id", 80);
  if (parent_task_id && !/^[0-9a-f-]{36}$/i.test(parent_task_id)) throw new TypeError("trusted parent_task_id must be a UUID");
  const correlation_id = authority.correlation_id ? cleanString(authority.correlation_id, "authority.correlation_id", 80) : randomUUID();
  const language = input.language === "ne" ? "ne" : "en";
  const timestamp = new Date(current).toISOString();
  return {
    task_id: randomUUID(),
    correlation_id,
    parent_task_id, requested_capability, requester: trustedRequester, input_refs, scope,
    permission_context: { grants: [...new Set(permissions)] }, language, idempotency_key,
    deadline: new Date(deadlineMs).toISOString(), status: "queued", attempt: 0,
    created_at: timestamp, updated_at: timestamp,
  };
}

export function authorizeHandoff(task, { agents = AGENT_REGISTRY, capabilityPolicies = {}, approval = null, now = Date.now } = {}) {
  if (!task || typeof task !== "object" || !task.task_id) return { allowed: false, reason: "invalid_task" };
  const capability = resolveCapability(task.requested_capability, agents);
  if (!capability.supported) return { allowed: false, reason: capability.status, capability: task.requested_capability };
  if (capability.status !== "available") return { allowed: false, reason: "agent_unavailable", agent_id: capability.agent.id };
  const policy = capabilityPolicies[task.requested_capability];
  if (!policy || !Array.isArray(policy.required_permissions)) return { allowed: false, reason: "policy_not_configured", agent_id: capability.agent.id };
  const declared = new Set(capability.agent.permissions);
  const grants = new Set(task.permission_context?.grants || []);
  for (const permission of policy.required_permissions) {
    if (!declared.has(permission)) return { allowed: false, reason: "agent_permission_not_declared", permission };
    if (!grants.has(permission)) return { allowed: false, reason: "permission_denied", permission };
  }
  const needsApproval = policy.human_approval === true || policy.required_permissions.some(requiresHumanApproval);
  if (needsApproval) {
    if (!approval || approval.task_id !== task.task_id ||
        approval.capability !== task.requested_capability ||
        approval.scope_hash !== stableScopeHash(task.scope) ||
        !Number.isFinite(Date.parse(approval.expires_at)) ||
        Date.parse(approval.expires_at) <= Number(now())) {
      return { allowed: false, reason: "human_approval_required", agent_id: capability.agent.id };
    }
  }
  return {
    allowed: true, status: "authorized_not_executed", task_id: task.task_id,
    agent_id: capability.agent.id, capability: task.requested_capability,
    required_permissions: [...policy.required_permissions], execution: "not_started",
  };
}

export function transitionTask(task, nextStatus, { now = Date.now, note = null } = {}) {
  if (!task || !TASK_STATUSES.includes(task.status)) throw new TypeError("task has an invalid current status");
  if (!TASK_STATUSES.includes(nextStatus)) throw new TypeError("unknown task status");
  if (!TRANSITIONS[task.status].has(nextStatus)) throw new Error(`invalid task transition: ${task.status} -> ${nextStatus}`);
  const updated_at = new Date(Number(now())).toISOString();
  const updated = { ...task, status: nextStatus, updated_at };
  if (note !== null) updated.status_note = cleanString(note, "note", 500);
  if (TERMINAL.has(nextStatus)) updated.completed_at = updated_at;
  return updated;
}

export function createHandoffResult({ task_id, agent_id, status, result_ref = null, claims = [], evidence_refs = [], next_capability = null, error = null }) {
  if (!task_id || !agent_id) throw new TypeError("task_id and agent_id are required");
  if (!["succeeded", "waiting_human", "blocked", "failed"].includes(status)) throw new TypeError("invalid handoff status");
  if (!Array.isArray(claims) || !Array.isArray(evidence_refs)) throw new TypeError("claims and evidence_refs must be arrays");
  const safeClaims = claims.map((claim) => {
    if (!claim || typeof claim !== "object") throw new TypeError("claim must be an object");
    const confidence = Number(claim.confidence);
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new RangeError("claim confidence must be between 0 and 1");
    return { value: cleanString(String(claim.value ?? ""), "claim.value", 240), confidence, verification: "unverified" };
  });
  return {
    task_id, agent_id, status,
    result_ref: result_ref == null ? null : cleanString(result_ref, "result_ref", 240),
    claims: safeClaims,
    evidence_refs: evidence_refs.map((ref) => cleanString(ref, "evidence_ref", 240)),
    next_capability: next_capability == null ? null : cleanString(next_capability, "next_capability", 120),
    error: error == null ? null : cleanString(error, "error", 500),
  };
}

/**
 * Process-local idempotency helper for tests/single-process use only.
 * Multi-instance production use requires a durable shared ledger.
 */
export class IdempotencyLedger {
  #entries = new Map();
  reserve(task) {
    const key = `${task.requester.id}:${task.idempotency_key}`;
    const fingerprint = JSON.stringify(canonicalize({
      requested_capability: task.requested_capability, parent_task_id: task.parent_task_id,
      input_refs: task.input_refs, scope: task.scope, language: task.language, deadline: task.deadline,
    }));
    const existing = this.#entries.get(key);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new Error("idempotency key was already used for a different task payload");
      return { created: false, task: existing.task };
    }
    this.#entries.set(key, { fingerprint, task });
    return { created: true, task };
  }
  get(requesterId, idempotencyKey) {
    return this.#entries.get(`${requesterId}:${idempotencyKey}`)?.task ?? null;
  }
}

/**
 * In-process adapter executor for controlled integration tests and the first
 * staging slice. Adapters are injected by trusted server code, never by users.
 * This is not a durable queue and must not be used for multi-instance work.
 */
export function createAgentExecutor({
  agents = AGENT_REGISTRY,
  capabilityPolicies = {},
  adapters = {},
  ledger = new IdempotencyLedger(),
  now = Date.now,
  defaultTimeoutMs = 15000,
  maxRetries = 1,
  audit = () => {},
} = {}) {
  const completed = new Map();
  const active = new Map();

  function emit(event) {
    try {
      audit({
        task_id: event.task_id,
        capability: event.capability,
        agent_id: event.agent_id ?? null,
        status: event.status,
        attempt: event.attempt ?? 0,
        event: event.event,
        at: new Date(Number(now())).toISOString(),
      });
    } catch {
      // An audit sink failure must not turn an otherwise safe adapter result
      // into an unbounded retry or duplicate external operation.
    }
  }

  async function execute(task, {
    approval = null,
    timeoutMs = defaultTimeoutMs,
    retries = maxRetries,
  } = {}) {
    const reservation = ledger.reserve(task);
    const current = reservation.task;
    const prior = completed.get(current.task_id);
    if (prior) return { ...prior, duplicate: !reservation.created };
    if (active.has(current.task_id)) {
      return { task: active.get(current.task_id), result: null, duplicate: true, in_progress: true };
    }

    const capability = resolveCapability(current.requested_capability, agents);
    const agentId = capability.agent?.id ?? "orchestrator";
    const blocked = (reason) => {
      const result = createHandoffResult({
        task_id: current.task_id, agent_id: agentId, status: "blocked", error: reason,
      });
      const failedTask = current.status === "queued"
        ? transitionTask(current, "failed", { now, note: reason })
        : current;
      const outcome = { task: failedTask, result, duplicate: !reservation.created };
      completed.set(current.task_id, outcome);
      emit({ task_id: current.task_id, capability: current.requested_capability, agent_id: agentId, status: "blocked", event: reason });
      return outcome;
    };

    const authorization = authorizeHandoff(current, { agents, capabilityPolicies, approval, now });
    if (!authorization.allowed) return blocked(authorization.reason);
    const adapter = adapters[current.requested_capability];
    if (typeof adapter !== "function") return blocked("adapter_not_configured");
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120000) throw new RangeError("timeoutMs must be between 100 and 120000");
    if (!Number.isInteger(retries) || retries < 0 || retries > 2) throw new RangeError("retries must be between 0 and 2");

    let state = current;
    if (state.status !== "queued") return blocked("task_not_queued");
    state = transitionTask(state, "assigned", { now });
    state = transitionTask(state, "running", { now });
    emit({ task_id: state.task_id, capability: state.requested_capability, agent_id: agentId, status: "running", event: "assigned" });

    const run = (async () => {
      let raw = null;
      let lastError = null;
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        const controller = new AbortController();
        let timer;
        try {
          emit({ task_id: state.task_id, capability: state.requested_capability, agent_id: agentId, status: "running", attempt, event: "attempt_started" });
          const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              reject(new Error("adapter_timeout"));
            }, timeoutMs);
          });
          raw = await Promise.race([
            Promise.resolve().then(() => adapter(
              Object.freeze({ ...state, attempt }),
              {
                signal: controller.signal,
                idempotency_key: state.idempotency_key,
                correlation_id: state.correlation_id,
                deadline: state.deadline,
              },
            )),
            timeout,
          ]);
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          emit({ task_id: state.task_id, capability: state.requested_capability, agent_id: agentId, status: "running", attempt, event: "attempt_failed" });
          if (attempt >= retries) break;
        } finally {
          if (timer) clearTimeout(timer);
        }
      }

      let result;
      let nextState;
      if (lastError) {
        result = createHandoffResult({
          task_id: state.task_id, agent_id: agentId, status: "failed",
          error: String(lastError.message || "adapter_failed").slice(0, 500),
        });
        nextState = transitionTask(state, "failed", { now, note: result.error });
      } else {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
          result = createHandoffResult({
            task_id: state.task_id, agent_id: agentId, status: "failed",
            error: "adapter_returned_invalid_result",
          });
          nextState = transitionTask(state, "failed", { now, note: result.error });
        } else {
          result = createHandoffResult({
            ...raw,
            task_id: state.task_id,
            agent_id: agentId,
          });
          const taskStatus = result.status === "waiting_human" ? "waiting_human"
            : result.status === "succeeded" ? "succeeded" : "failed";
          nextState = transitionTask(state, taskStatus, {
            now,
            note: result.error || null,
          });
        }
      }
      const outcome = { task: nextState, result, duplicate: !reservation.created };
      completed.set(state.task_id, outcome);
      emit({ task_id: state.task_id, capability: state.requested_capability, agent_id: agentId, status: result.status, event: "completed" });
      return outcome;
    })();

    active.set(current.task_id, state);
    try {
      return await run;
    } finally {
      active.delete(current.task_id);
    }
  }

  return Object.freeze({ execute });
}


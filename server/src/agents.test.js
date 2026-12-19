import test from "node:test";
import assert from "node:assert/strict";
import {
  listAgents, routeAgentRequest, requiresHumanApproval, resolveCapability,
  createTaskEnvelope, authorizeHandoff, transitionTask, createHandoffResult,
  IdempotencyLedger, stableScopeHash, createAgentExecutor,
} from "./agents.js";

test("agent registry has unique IDs and a single active orchestrator", () => {
  const agents = listAgents();
  const ids = agents.map((agent) => agent.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(agents.filter((agent) => agent.id === "orchestrator" && agent.status === "active").length, 1);
});

test("software engineering agent is registered as the lead full-stack specialist", () => {
  const agent = listAgents().find((item) => item.id === "software-engineering");
  assert.ok(agent);
  assert.equal(agent.status, "partial");
  for (const capability of ["project_architecture_audit", "technology_market_research", "technology_evaluation", "fullstack_development", "approved_code_implementation", "task_proposal_persistence", "scope_bound_human_approval", "repository_aware_ai_planning", "approved_github_pull_request_execution", "security_review_coordination", "test_planning", "release_and_rollback_planning"]) {
    assert.ok(agent.capabilities.includes(capability));
  }
});

test("software development requests route to the engineering agent", () => {
  for (const message of [
    "We need full stack software development",
    "Please fix this backend API bug",
    "Plan a frontend module and test it",
    "हाम्रो सफ्टवेयर अपडेट र विकास गर",
    "GitHub repository को architecture audit गर",
  ]) {
    assert.equal(routeAgentRequest(message).agent_id, "software-engineering", message);
  }
});

test("router assigns wildlife image requests to recognition agent", () => {
  assert.equal(routeAgentRequest("Please analyze this camera photo").agent_id, "wildlife-recognition");
  assert.equal(routeAgentRequest("यो तस्बिरमा कुन जनावर छ?").agent_id, "wildlife-recognition");
});

test("router routes emergency and database requests to specialists", () => {
  assert.equal(routeAgentRequest("SOS emergency support needed").agent_id, "emergency-response");
  assert.equal(routeAgentRequest("Postgres database migration status").agent_id, "database-management");
});

test("empty and unclassified requests stay with orchestrator and do not execute", () => {
  assert.equal(routeAgentRequest("").agent_id, "orchestrator");
  assert.equal(routeAgentRequest("Hello").agent_id, "orchestrator");
  assert.equal(routeAgentRequest("Hello").execution, "not_started");
});

test("high-impact permissions require explicit human approval", () => {
  assert.equal(requiresHumanApproval("device:control"), true);
  assert.equal(requiresHumanApproval("deterrent:activate"), true);
  assert.equal(requiresHumanApproval("agent:read"), false);
});

test("cybersecurity agent exposes only its implemented read-only review capabilities", () => {
  const agent = listAgents().find((item) => item.id === "security-audit");
  assert.ok(agent);
  assert.equal(agent.status, "partial");
  for (const capability of ["secure_code_review", "audit_review"]) {
    assert.ok(agent.capabilities.includes(capability));
  }
});

const NOW = Date.parse("2026-12-16T02:00:00.000Z");
const authority = { requester: { type: "user", id: "user-42" }, permissions: ["media:read", "ai:analyze", "incident:read", "review:create", "notification:draft"], allowed_site_ids: ["farm-7"] };
function taskInput(overrides = {}) {
  return {
    requested_capability: "image_analysis",
    input_refs: [{ type: "observation", id: "obs-100" }, { type: "media", id: "media-200" }],
    scope: { site_id: "farm-7", purpose: "case_triage" },
    language: "ne", idempotency_key: "obs-100-image-analysis",
    deadline: new Date(NOW + 60_000).toISOString(), ...overrides,
  };
}
function makeTask(overrides = {}) {
  return createTaskEnvelope(taskInput(overrides), authority, { now: () => NOW });
}


test("Nepali and mixed-language routing handles Devanagari text", () => {
  assert.equal(routeAgentRequest("हाम्रो सफ्टवेयर अपडेट र विकास गर").agent_id, "software-engineering");
  assert.equal(routeAgentRequest("यो तस्बिरमा कुन जनावर छ?").agent_id, "wildlife-recognition");
  assert.equal(routeAgentRequest("बालीमा क्षति भयो, risk analysis गर").agent_id, "conflict-analysis");
  assert.equal(routeAgentRequest("कृपया SOS उद्धार समन्वय गर").agent_id, "emergency-response");
  assert.equal(routeAgentRequest("फोनबाट सूचना पठाउने draft बनाऊ").agent_id, "communications");
  assert.equal(routeAgentRequest("ESP32 उपकरणको telemetry हेर").agent_id, "sensor-iot");
  assert.equal(routeAgentRequest("डेटाबेसको health जाँच").agent_id, "database-management");
  assert.equal(routeAgentRequest("सुरक्षा audit गर").agent_id, "security-audit");
});

test("capability discovery is exact and marks planned agents unavailable", () => {
  assert.equal(resolveCapability("image_analysis").agent.id, "wildlife-recognition");
  assert.equal(resolveCapability("not_a_capability").status, "unsupported");
  assert.equal(resolveCapability("conflict_summary").status, "available");
  assert.equal(resolveCapability("mesh_status").status, "unavailable");
});

test("task envelope trusts server identity and grants, not client-supplied values", () => {
  const task = createTaskEnvelope(taskInput({
    requester: { type: "agent", id: "forged" },
    permission_context: { grants: ["database:write"] },
  }), authority, { now: () => NOW });
  assert.deepEqual(task.requester, authority.requester);
  assert.deepEqual(task.permission_context.grants, authority.permissions);
  assert.equal(task.status, "queued");
  assert.equal(task.parent_task_id, null);
  assert.equal(task.language, "ne");
  assert.equal(task.input_refs.length, 2);
});

test("task envelope rejects invalid deadlines, authority, refs and scope", () => {
  assert.throws(() => createTaskEnvelope(taskInput({ deadline: new Date(NOW - 1).toISOString() }), authority, { now: () => NOW }), /deadline/);
  assert.throws(() => createTaskEnvelope(taskInput(), null, { now: () => NOW }), /authority/);
  assert.throws(() => createTaskEnvelope(taskInput({ input_refs: [{ type: "media" }] }), authority, { now: () => NOW }), /input_ref.id/);
  assert.throws(() => createTaskEnvelope(taskInput({ scope: { purpose: "test", unexpected: true } }), authority, { now: () => NOW }), /unsupported fields/);
});

test("client cannot select an unauthorized site scope", () => {
  assert.throws(() => createTaskEnvelope(taskInput({
    scope: { site_id: "another-farm", purpose: "case_triage" },
  }), authority, { now: () => NOW }), /site scope is not authorized/);
});

test("parent and correlation IDs are taken only from trusted server context", () => {
  const parent = makeTask();
  const child = createTaskEnvelope(taskInput({
    idempotency_key: "child-1",
    parent_task_id: "11111111-1111-4111-8111-111111111111",
    correlation_id: "client-forged-correlation",
  }), {
    requester: { type: "agent", id: "field-observation" },
    permissions: ["media:read", "ai:analyze"],
    allowed_site_ids: ["farm-7"],
    parent_task_id: parent.task_id,
    correlation_id: parent.correlation_id,
  }, { now: () => NOW });
  assert.equal(child.parent_task_id, parent.task_id);
  assert.equal(child.correlation_id, parent.correlation_id);
});

test("handoff requires a configured policy and every declared permission grant", () => {
  const task = makeTask();
  assert.equal(authorizeHandoff(task).reason, "policy_not_configured");
  assert.equal(authorizeHandoff(task, {
    capabilityPolicies: { image_analysis: { required_permissions: ["media:read", "ai:analyze"] } },
  }).allowed, true);
  const denied = makeTask();
  denied.permission_context.grants = ["media:read"];
  assert.deepEqual(authorizeHandoff(denied, {
    capabilityPolicies: { image_analysis: { required_permissions: ["media:read", "ai:analyze"] } },
  }), { allowed: false, reason: "permission_denied", permission: "ai:analyze" });
});

test("specialists without an implemented adapter capability cannot receive handoffs", () => {
  const task = makeTask({ requested_capability: "mesh_status", idempotency_key: "mesh-1" });
  assert.equal(authorizeHandoff(task, {
    capabilityPolicies: { mesh_status: { required_permissions: ["mesh:read"] } },
  }).reason, "agent_unavailable");
});

test("high-impact handoffs require approval bound to task, capability, scope and expiry", () => {
  const task = makeTask({ requested_capability: "message_draft", idempotency_key: "message-1" });
  const policy = { message_draft: { required_permissions: ["notification:draft"], human_approval: true } };
  assert.equal(authorizeHandoff(task, { capabilityPolicies: policy }).reason, "human_approval_required");
  const approval = {
    task_id: task.task_id, capability: "message_draft", scope_hash: stableScopeHash(task.scope),
    expires_at: new Date(NOW + 30_000).toISOString(),
  };
  assert.equal(authorizeHandoff(task, { capabilityPolicies: policy, approval, now: () => NOW }).allowed, true);
  assert.equal(authorizeHandoff(task, { capabilityPolicies: policy, approval: { ...approval, scope_hash: "other" }, now: () => NOW }).reason, "human_approval_required");
  assert.equal(authorizeHandoff(task, { capabilityPolicies: policy, approval: { ...approval, expires_at: new Date(NOW - 1).toISOString() }, now: () => NOW }).reason, "human_approval_required");
});

test("task lifecycle permits valid transitions and rejects terminal reopening", () => {
  const queued = makeTask();
  const assigned = transitionTask(queued, "assigned", { now: () => NOW + 1 });
  const running = transitionTask(assigned, "running", { now: () => NOW + 2 });
  const waiting = transitionTask(running, "waiting_human", { now: () => NOW + 3 });
  const done = transitionTask(waiting, "succeeded", { now: () => NOW + 4 });
  assert.equal(done.status, "succeeded");
  assert.ok(done.completed_at);
  assert.throws(() => transitionTask(done, "queued"), /invalid task transition/);
});

test("handoff results preserve evidence and force AI claims to remain unverified", () => {
  const result = createHandoffResult({
    task_id: "task-1", agent_id: "wildlife-recognition", status: "waiting_human",
    result_ref: "prediction-1",
    claims: [{ value: "macaque_candidate", confidence: 0.87, verification: "verified" }],
    evidence_refs: ["media-1"], next_capability: "human_verification.review",
  });
  assert.equal(result.claims[0].verification, "unverified");
  assert.equal(result.claims[0].confidence, 0.87);
  assert.equal(result.status, "waiting_human");
  assert.throws(() => createHandoffResult({ task_id: "t", agent_id: "a", status: "succeeded", claims: [{ value: "x", confidence: 1.2 }] }), /confidence/);
});

test("idempotency returns the first task for duplicates and rejects payload collisions", () => {
  const ledger = new IdempotencyLedger();
  const first = makeTask();
  assert.equal(ledger.reserve(first).created, true);
  const replay = ledger.reserve(makeTask());
  assert.equal(replay.created, false);
  assert.equal(replay.task.task_id, first.task_id);
  assert.throws(() => ledger.reserve(makeTask({ requested_capability: "detection_review" })), /different task payload/);
});

test("idempotency keys are isolated by requester", () => {
  const ledger = new IdempotencyLedger();
  ledger.reserve(makeTask());
  const other = createTaskEnvelope(taskInput(), {
    requester: { type: "user", id: "user-99" }, permissions: authority.permissions, allowed_site_ids: ["farm-7"],
  }, { now: () => NOW });
  assert.equal(ledger.reserve(other).created, true);
});

const MOCK_AGENTS = [
  { id: "field-observation", status: "active", capabilities: ["observation_intake"], permissions: ["observation:read"] },
  { id: "wildlife-recognition", status: "active", capabilities: ["image_analysis"], permissions: ["media:read", "ai:analyze"] },
  { id: "human-verification", status: "active", capabilities: ["human_review"], permissions: ["verification:review"] },
  { id: "conflict-analysis", status: "active", capabilities: ["risk_triage"], permissions: ["incident:read"] },
  { id: "communications", status: "active", capabilities: ["message_draft"], permissions: ["notification:draft"] },
];
const MOCK_POLICIES = {
  observation_intake: { required_permissions: ["observation:read"] },
  image_analysis: { required_permissions: ["media:read", "ai:analyze"] },
  human_review: { required_permissions: ["verification:review"], human_approval: true },
  risk_triage: { required_permissions: ["incident:read"] },
  message_draft: { required_permissions: ["notification:draft"] },
};
function mockTask(capability, key, parent = null, refs = []) {
  const permissions = [
    "observation:read", "media:read", "ai:analyze", "verification:review",
    "incident:read", "notification:draft",
  ];
  return createTaskEnvelope({
    requested_capability: capability,
    input_refs: refs,
    scope: { site_id: "farm-7", purpose: "integration_test" },
    language: "ne", idempotency_key: key,
    deadline: new Date(NOW + 60_000).toISOString(),
  }, {
    requester: { type: parent ? "agent" : "user", id: parent ? "wlms-orchestrator" : "user-42" },
    permissions, allowed_site_ids: ["farm-7"],
    parent_task_id: parent?.task_id ?? null,
    correlation_id: parent?.correlation_id,
  }, { now: () => NOW });
}

test("bounded adapter executor retries safely and returns a structured result", async () => {
  let calls = 0;
  const executor = createAgentExecutor({
    agents: MOCK_AGENTS, capabilityPolicies: MOCK_POLICIES,
    adapters: {
      observation_intake: async () => {
        calls += 1;
        if (calls === 1) throw new Error("temporary_adapter_error");
        return { status: "succeeded", result_ref: "observation-1", evidence_refs: ["media-1"] };
      },
    },
    now: () => NOW, maxRetries: 1,
  });
  const outcome = await executor.execute(mockTask("observation_intake", "retry-test"), { timeoutMs: 1000 });
  assert.equal(calls, 2);
  assert.equal(outcome.task.status, "succeeded");
  assert.equal(outcome.result.result_ref, "observation-1");
});

test("adapter timeout fails closed and aborts the adapter signal", async () => {
  let signalAborted = false;
  const executor = createAgentExecutor({
    agents: MOCK_AGENTS, capabilityPolicies: MOCK_POLICIES,
    adapters: {
      observation_intake: async (_task, { signal }) => new Promise((resolve) => {
        signal.addEventListener("abort", () => { signalAborted = true; }, { once: true });
        setTimeout(() => resolve({ status: "succeeded", result_ref: "too-late" }), 250);
      }),
    },
    now: () => NOW, maxRetries: 0,
  });
  const outcome = await executor.execute(mockTask("observation_intake", "timeout-test"), { timeoutMs: 100, retries: 0 });
  assert.equal(outcome.task.status, "failed");
  assert.equal(outcome.result.error, "adapter_timeout");
  assert.equal(signalAborted, true);
});

test("executor denies unauthorized handoffs without calling the adapter", async () => {
  let calls = 0;
  const executor = createAgentExecutor({
    agents: MOCK_AGENTS, capabilityPolicies: MOCK_POLICIES,
    adapters: { image_analysis: async () => { calls += 1; return { status: "succeeded" }; } },
    now: () => NOW,
  });
  const task = createTaskEnvelope(taskInput(), {
    requester: { type: "user", id: "restricted-user" },
    permissions: ["media:read"], allowed_site_ids: ["farm-7"],
  }, { now: () => NOW });
  const outcome = await executor.execute(task);
  assert.equal(outcome.result.status, "blocked");
  assert.equal(outcome.task.status, "failed");
  assert.equal(calls, 0);
});

test("mock end-to-end workflow: observation to wildlife AI to human review to conflict to notification draft", async () => {
  const audit = [];
  const executor = createAgentExecutor({
    agents: MOCK_AGENTS, capabilityPolicies: MOCK_POLICIES, now: () => NOW,
    audit: (event) => audit.push(event),
    adapters: {
      observation_intake: async () => ({
        status: "succeeded", result_ref: "observation-structured-1", evidence_refs: ["media-200"],
      }),
      image_analysis: async () => ({
        status: "waiting_human", result_ref: "prediction-1",
        claims: [{ value: "macaque_candidate", confidence: 0.88 }],
        evidence_refs: ["media-200"], next_capability: "human_review",
      }),
      human_review: async (task) => {
        assert.equal(task.input_refs[0].id, "prediction-1");
        return { status: "succeeded", result_ref: "verified-observation-1", evidence_refs: ["media-200"] };
      },
      risk_triage: async (task) => {
        assert.equal(task.input_refs[0].id, "verified-observation-1");
        return { status: "succeeded", result_ref: "conflict-triage-1", next_capability: "message_draft" };
      },
      message_draft: async (task) => {
        assert.equal(task.input_refs[0].id, "conflict-triage-1");
        return { status: "succeeded", result_ref: "notification-draft-1" };
      },
    },
  });

  const observation = mockTask("observation_intake", "workflow-observation");
  const intake = await executor.execute(observation);
  assert.equal(intake.task.status, "succeeded");

  const recognition = mockTask("image_analysis", "workflow-recognition", observation, [
    { type: "observation", id: intake.result.result_ref },
    { type: "media", id: "media-200" },
  ]);
  const prediction = await executor.execute(recognition);
  assert.equal(prediction.task.status, "waiting_human");
  assert.equal(prediction.result.claims[0].verification, "unverified");

  const review = mockTask("human_review", "workflow-human-review", recognition, [
    { type: "prediction", id: prediction.result.result_ref },
  ]);
  const approval = {
    task_id: review.task_id, capability: "human_review",
    scope_hash: stableScopeHash(review.scope),
    expires_at: new Date(NOW + 30_000).toISOString(),
  };
  const verified = await executor.execute(review, { approval });
  assert.equal(verified.task.status, "succeeded");
  assert.equal(verified.result.result_ref, "verified-observation-1");

  const conflict = mockTask("risk_triage", "workflow-conflict", review, [
    { type: "verified_observation", id: verified.result.result_ref },
  ]);
  const triage = await executor.execute(conflict);
  assert.equal(triage.task.status, "succeeded");

  const notification = mockTask("message_draft", "workflow-notification", conflict, [
    { type: "conflict_triage", id: triage.result.result_ref },
  ]);
  const draft = await executor.execute(notification);
  assert.equal(draft.task.status, "succeeded");
  assert.equal(draft.result.result_ref, "notification-draft-1");
  assert.ok(audit.some((event) => event.event === "attempt_started"));
  assert.ok(audit.some((event) => event.status === "waiting_human"));
  assert.ok(audit.some((event) => event.status === "succeeded"));
});


test("Project Director is a distinct roadmap agent and receives English and Nepali roadmap requests", () => {
  const director = listAgents().find((agent) => agent.id === "project-director");
  assert.ok(director);
  assert.equal(director.status, "partial");
  assert.ok(director.capabilities.includes("project_roadmap"));
  assert.equal(routeAgentRequest("Show the project roadmap").agent_id, "project-director");
  assert.equal(routeAgentRequest("परियोजना रोडम्याप देखाउनुहोस्").agent_id, "project-director");
  assert.equal(routeAgentRequest("Review this wildlife observation").reason, "observation_assist");
  assert.equal(routeAgentRequest("यो वन्यजन्तुको अवलोकन समीक्षा गर").reason, "observation_assist");
  assert.equal(routeAgentRequest("Summarize the field research").reason, "field_research");
});

import test from "node:test";
import assert from "node:assert/strict";
import { createWlmsAgentAdapters } from "./wlms-agent-adapters.js";

test("Security Audit Agent is exposed through the shared Orchestrator adapter", async () => {
  let received;
  const adapters = createWlmsAgentAdapters({}, null, null, { securityAuditAdapter: async (input) => { received = input; return { status: "review_completed" }; } });
  const task = { requested_capability: "secure_code_review", payload: { pull_request_number: 28 } };
  const result = await adapters["security-audit"]({ task });
  assert.equal(result.status, "review_completed");
  assert.equal(received.task, task);
});

test("Security Audit Agent fails closed when its adapter is not configured", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters["security-audit"]({ task: { requested_capability: "secure_code_review", payload: { pull_request_number: 28 } } });
  assert.equal(result.status, "security_agent_unavailable");
});

test("DBA roadmap intent delegates to Project Director through shared Orchestrator", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters["database-management"]({
    task: { requested_capability: "dba_intent_dispatch", payload: { message: "show project roadmap" }, language: "en", input_refs: [] },
  });
  assert.equal(result.handoff.assignedAgentId, "project-director");
  assert.equal(result.handoff.capability, "project_roadmap");
});

test("Orchestrator task-routing adapter requests a scoped specialist handoff", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters.orchestrator({
    task: { requested_capability: "task_routing", payload: { message: "क्यामेराबाट वन्यजन्तुको फोटो पहिचान गर्नुहोस्" } },
  });
  assert.equal(result.routing.agent_id, "wildlife-recognition");
  assert.equal(result.execution, "delegation_requested");
  assert.equal(result.handoff.assignedAgentId, "wildlife-recognition");
  assert.equal(result.handoff.capability, "image_analysis");
  assert.equal(result.handoff.payload.message, "क्यामेराबाट वन्यजन्तुको फोटो पहिचान गर्नुहोस्");
  assert.match(result.note, /child task/);
});
test("Orchestrator task-routing adapter rejects an empty message without side effects", async () => {
  const result = await createWlmsAgentAdapters({}).orchestrator({
    task: { requested_capability: "task_routing", payload: {} },
  });
  assert.equal(result.status, "needs_message");
  assert.equal(result.execution, "not_started");
});
test("Project Director returns evidence-gated roadmap without trusting client completion claims", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters["project-director"]({
    task: { requested_capability: "project_roadmap", payload: { gates: { foundation: true }, milestones: { foundation: { status: "complete" } } } },
  });
  assert.equal(result.mode, "evidence_gated_advisory");
  assert.equal(result.summary.verified, 0);
  assert.equal(result.milestones[0].status, "not_started");
});

test("DBA intent is bounded and unsupported requests do not execute SQL", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters["database-management"]({
    task: { requested_capability: "dba_intent_dispatch", payload: { message: "DROP TABLE app_records" }, language: "en", input_refs: [] },
  });
  assert.equal(result.status, "needs_clarification");
});

test("DBA approval requests fail closed without a dedicated control pool", async () => {
  const adapters = createWlmsAgentAdapters({});
  await assert.rejects(
    () => adapters["database-management"]({
      task: {
        requested_capability: "dba_approval_request",
        requester_id: "00000000-0000-4000-8000-000000000001",
        payload: { operation: "dba.migration.apply", target: "staging", parameters: {} },
      },
    }),
    /Dedicated DBA approval-control credentials are not configured/,
  );
});

test("Wildlife Knowledge Agent searches the existing master species catalogue read-only", async () => {
  const statements = [];
  const pool = {
    async connect() {
      return {
        async query(sql, values) {
          statements.push({ sql, values });
          if (sql.includes("SELECT id,")) return { rows: [{ id: "species-1", scientific_name: "Macaca mulatta", common_name_en: "Rhesus macaque", common_name_np: "रातो बाँदर", taxonomic_group: "Mammal", conservation_status: "", source: "WLMS", source_url: "", review_status: "unreviewed" }] };
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  const adapters = createWlmsAgentAdapters(pool);
  const result = await adapters["wildlife-knowledge"]({
    task: { requested_capability: "species_lookup", payload: { query: "rhesus macaque" } },
  });
  assert.equal(result.mode, "read_only");
  assert.equal(result.results[0].scientificName, "Macaca mulatta");
  assert.ok(statements.some((entry) => entry.sql.includes("SET TRANSACTION READ ONLY")));
  assert.ok(!statements.some((entry) => /INSERT|UPDATE|DELETE|ALTER|DROP/i.test(entry.sql)));
});

test("Wildlife Knowledge Agent asks for a term instead of running a broad query", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters["wildlife-knowledge"]({ task: { requested_capability: "species_lookup", payload: {} } });
  assert.equal(result.status, "needs_search_term");
});

test("Field Research Agent only summarizes published research and returns bounded fields", async () => {
  let sql = "";
  const pool = { async query(statement) {
    sql = statement;
    return { rows: [{ id: "study-1", data: { title: "Forest edge monitoring", abstract: "Published study", status: "published", internal_notes: "must not leak" }, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z" }] };
  } };
  const adapters = createWlmsAgentAdapters(pool);
  const result = await adapters["field-research"]({ task: { requested_capability: "research_summary" } });
  assert.equal(result.mode, "read_only");
  assert.match(sql, /data->>'status' = 'published'/);
  assert.equal(result.studies[0].abstract, "Published study");
  assert.equal(Object.hasOwn(result.studies[0], "internal_notes"), false);
});


test("Conflict Analysis Agent returns bounded site-scoped summaries without side effects", async () => {
  let args;
  const pool = { async query(sql, values) { args = values; return { rows: [
    { entity: "HwcCase", id: "case-1", data: { status: "open", severity: "high", phone: "must-not-leak" }, created_at: "2026-12-01T00:00:00Z" },
  ] }; } };
  const adapters = createWlmsAgentAdapters(pool);
  const result = await adapters["conflict-analysis"]({ task: { requested_capability: "risk_triage", site_id: "site-1" } });
  assert.equal(args[1], "site-1");
  assert.equal(result.openOrUnresolved, 1);
  assert.equal(result.cases[0].severity, "high");
  assert.equal(Object.hasOwn(result.cases[0], "phone"), false);
});
test("Emergency Response Agent produces triage drafts but never dispatches", async () => {
  const pool = { async query() { return { rows: [{ entity: "Incident", id: "incident-1", data: { status: "open", priority: "urgent" }, created_at: "2026-12-01T00:00:00Z" }] }; } };
  const result = await createWlmsAgentAdapters(pool)["emergency-response"]({ task: { requested_capability: "sos_triage" } });
  assert.equal(result.status, undefined);
  assert.equal(result.dispatchSent, false);
  assert.equal(result.urgentCount, 1);
});
test("Sensor Agent reports stored inventory only and never claims live telemetry or actuation", async () => {
  const pool = { async query() { return { rows: [{ entity: "Sensor", id: "sensor-1", data: { name: "Farm sensor", temperature: 27.1 }, created_at: "2026-12-01T00:00:00Z" }] }; } };
  const result = await createWlmsAgentAdapters(pool)["sensor-iot"]({ task: { requested_capability: "telemetry_summary", site_id: "site-1" } });
  assert.equal(result.liveTelemetryConnected, false);
  assert.equal(result.actuationEnabled, false);
  assert.equal(result.devices[0].temperature, 27.1);
});
test("Mesh Agent fails honestly while Android transport is not integrated", async () => {
  const result = await createWlmsAgentAdapters({})["mesh-network"]({ task: { requested_capability: "mesh_status" } });
  assert.equal(result.status, "mesh_transport_not_integrated");
  assert.equal(result.serverSyncAvailable, false);
});
test("Report Agent returns bounded counts without leaking private fields", async () => {
  const pool = { async query() { return { rows: [{ entity: "WildlifeObservation", id: "obs-1", data: { species_name: "unverified", private_note: "secret" }, created_at: "2026-12-01T00:00:00Z" }] }; } };
  const result = await createWlmsAgentAdapters(pool)["report-analytics"]({ task: { requested_capability: "trend_summary" } });
  assert.equal(result.countsByEntity.WildlifeObservation, 1);
  assert.equal(Object.hasOwn(result.records[0], "private_note"), false);
});
test("Communications Agent drafts but does not send messages without provider integration", async () => {
  const adapter = createWlmsAgentAdapters({})["communications"];
  const draft = await adapter({ task: { requested_capability: "message_draft", payload: { message: "Wildlife alert" } } });
  const delivery = await adapter({ task: { requested_capability: "delivery_status" } });
  assert.equal(draft.status, "draft_ready");
  assert.equal(draft.sent, false);
  assert.equal(delivery.status, "provider_not_connected");
});

test("Wildlife Recognition Agent returns the linked SpeciesNet prediction as unverified", async () => {
  let queryArgs;
  const pool = { async query(sql, args) {
    assert.match(sql, /JOIN app_records AS sample/);
    queryArgs = args;
    return { rows: [{
      status: "ai_identified_unverified",
      model_version: "4.0.3a",
      updated_at: "2026-12-20T00:00:00Z",
      result: { model_id: "SpeciesNet", identification: "rhesus macaque", confidence: 0.88, verified: false },
    }] };
  } };
  const result = await createWlmsAgentAdapters(pool)["wildlife-recognition"]({ task: {
    requested_capability: "image_analysis",
    site_id: "site-21",
    input_refs: [{ type: "verification_sample", id: "sample-1" }],
  } });
  assert.deepEqual(queryArgs, ["sample-1", "site-21"]);
  assert.equal(result.status, "prediction_ready");
  assert.equal(result.result.identification, "rhesus macaque");
  assert.equal(result.verification, "unverified");
  assert.equal(result.requiresHumanReview, true);
});

test("Wildlife Recognition Agent reports pending inference instead of claiming a result", async () => {
  const pool = { async query() { return { rows: [{ status: "queued", result: {}, updated_at: "2026-12-20T00:00:00Z" }] }; } };
  const result = await createWlmsAgentAdapters(pool)["wildlife-recognition"]({ task: {
    requested_capability: "detection_review",
    site_id: "site-21",
    input_refs: [{ type: "verification_sample", id: "sample-1" }],
  } });
  assert.equal(result.status, "inference_pending");
  assert.equal(result.queueStatus, "queued");
  assert.equal(result.verification, "unverified");
});

test("Wildlife Recognition Agent keeps the model result separate from a human correction", async () => {
  const original = { identification: "rhesus macaque", confidence: 0.71, verified: false };
  const humanReview = { decision: "corrected", verified_label: "leopard", reviewed_at: "2026-12-20T00:00:00Z" };
  const pool = { async query() { return { rows: [{
    status: "expert_verified", model_version: "4.0.3a", result: { ...original, human_review: humanReview },
  }] }; } };
  const result = await createWlmsAgentAdapters(pool)["wildlife-recognition"]({ task: {
    requested_capability: "detection_review",
    input_refs: [{ type: "verification_sample", id: "sample-1" }],
  } });
  assert.equal(result.verification, "human_verified");
  assert.deepEqual(result.result.human_review, humanReview);
  assert.equal(result.result.identification, "rhesus macaque");
  assert.equal(result.requiresHumanReview, false);
});

test("Wildlife Recognition Agent requires an authorized sample reference", async () => {
  let queried = false;
  const pool = { async query() { queried = true; return { rows: [] }; } };
  const result = await createWlmsAgentAdapters(pool)["wildlife-recognition"]({ task: {
    requested_capability: "image_analysis", input_refs: [],
  } });
  assert.equal(result.status, "verification_sample_reference_required");
  assert.equal(queried, false);
});


test("Field Research observation assist checks a linked site-scoped record without writing or classifying", async () => {
  let sql = "";
  let values = [];
  const pool = { async query(statement, params) {
    sql = statement;
    values = params;
    return { rowCount: 1, rows: [{ id: "observation-1", data: { species_name: "unverified candidate", observed_at: "2026-12-01T10:00:00Z", latitude: 28.2, longitude: 83.9, media_uri: "private://observation-1", animal_count: 2 }, created_at: "2026-12-01T10:00:00Z" }] };
  } };
  const result = await createWlmsAgentAdapters(pool)["field-research"]({ task: {
    requested_capability: "observation_assist",
    site_id: "site-21",
    input_refs: [{ type: "observation", id: "observation-1" }],
    payload: {},
  } });
  assert.match(sql, /entity='WildlifeObservation'/);
  assert.match(sql, /data->>'site_id'=?\$2/);
  assert.deepEqual(values, ["observation-1", "site-21"]);
  assert.equal(result.status, "ready_for_human_review");
  assert.equal(result.classificationPerformed, false);
  assert.equal(result.saved, false);
  assert.deepEqual(result.requiredFieldsMissing, []);
});

test("Field Research observation assist asks for a linked record instead of inventing one", async () => {
  const result = await createWlmsAgentAdapters({})["field-research"]({ task: {
    requested_capability: "observation_assist",
    payload: {},
  } });
  assert.equal(result.status, "needs_observation_reference");
  assert.equal(result.checked, false);
  assert.equal(result.saved, false);
});

test("Orchestrator leaves unclassified requests for an operator instead of recursively delegating", async () => {
  const result = await createWlmsAgentAdapters({}).orchestrator({
    task: { requested_capability: "task_routing", payload: { message: "Hello" } },
  });
  assert.equal(result.status, "needs_human_routing");
  assert.equal(result.routing.agent_id, "orchestrator");
  assert.equal(result.execution, "not_started");
  assert.equal(result.requiresHumanReview, true);
  assert.equal(Object.hasOwn(result, "handoff"), false);
});

test("Project Director adapter returns an evidence-gated roadmap without accepting client completion claims", async () => {
  const result = await createWlmsAgentAdapters({})["project-director"]({
    task: { requested_capability: "project_roadmap", payload: { gates: { foundation: true }, evidence: [{ milestoneId: "foundation", ref: "fake://proof" }], milestones: { foundation: { status: "complete" } } } },
  });
  assert.equal(result.mode, "evidence_gated_advisory");
  assert.equal(result.summary.verified, 0);
  assert.equal(result.milestones[0].status, "not_started");
});

test("Orchestrator routes observation requests to the read-only observation assistant", async () => {
  const task = { requested_capability: "task_routing", input_refs: [{ type: "observation", id: "observation-1" }], payload: { message: "Review this wildlife observation" } };
  const result = await createWlmsAgentAdapters({}).orchestrator({ task });
  assert.equal(result.handoff.assignedAgentId, "field-research");
  assert.equal(result.handoff.capability, "observation_assist");
  assert.deepEqual(result.handoff.inputRefs, task.input_refs);
});

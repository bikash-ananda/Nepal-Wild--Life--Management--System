import test from "node:test";
import assert from "node:assert/strict";
import { createWlmsAgentAdapters } from "./wlms-agent-adapters.js";

test("Security Audit Agent is exposed through the shared Orchestrator adapter", async () => {
  let received;
  const adapters = createWlmsAgentAdapters({}, null, null, { securityAuditAdapter: async (input) => { received = input; return { status: "review_completed" }; } });
  const task = { requested_capability: "secure_code_review", payload: { pull_request_number: 28 } };
  const result = await adapters["security-audit"]({ task });
  assert.equal(result.status, "review_completed");
  assert.equal(received.task, task);\n});\n\ntest("Security Audit Agent fails closed when its adapter is not configured", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters["security-audit"]({ task: { requested_capability: "secure_code_review", payload: { pull_request_number: 28 } } });
  assert.equal(result.status, "security_agent_unavailable");\n});\n\ntest("DBA roadmap intent delegates to Project Director through shared Orchestrator", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters["database-management"]({
    task: { requested_capability: "dba_intent_dispatch", payload: { message: "show project roadmap" }, language: "en", input_refs: [] },
  });
  assert.equal(result.handoff.assignedAgentId, "orchestrator");
  assert.equal(result.handoff.capability, "project_roadmap");
});

test("Project Director returns evidence-gated roadmap without trusting client completion claims", async () => {
  const adapters = createWlmsAgentAdapters({});
  const result = await adapters.orchestrator({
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

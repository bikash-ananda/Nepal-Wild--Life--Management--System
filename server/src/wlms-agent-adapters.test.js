import test from "node:test";
import assert from "node:assert/strict";
import { createWlmsAgentAdapters } from "./wlms-agent-adapters.js";

test("DBA roadmap intent delegates to Project Director through shared Orchestrator", async () => {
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

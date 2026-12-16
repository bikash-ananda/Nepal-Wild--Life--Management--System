import test from "node:test";
import assert from "node:assert/strict";
import { listAgents, routeAgentRequest, requiresHumanApproval } from "./agents.js";

test("agent registry has unique IDs and a single active orchestrator", () => {
  const agents = listAgents();
  const ids = agents.map((agent) => agent.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(agents.filter((agent) => agent.id === "orchestrator" && agent.status === "active").length, 1);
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

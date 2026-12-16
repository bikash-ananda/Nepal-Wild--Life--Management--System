import test from "node:test";
import assert from "node:assert/strict";
import { listAgents, routeAgentRequest, requiresHumanApproval } from "./agents.js";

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

test("cybersecurity agent exposes the independent review capability without merge authority", () => {
  const agent = listAgents().find((item) => item.id === "security-audit");
  assert.ok(agent);
  assert.equal(agent.status, "partial");
  for (const capability of ["secure_code_review", "dependency_vulnerability_review", "api_security_review", "deployment_security_gate", "audit_review"]) {
    assert.ok(agent.capabilities.includes(capability));
  }
});

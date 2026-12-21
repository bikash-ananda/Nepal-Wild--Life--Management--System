import test from "node:test";
import assert from "node:assert/strict";
import { buildAgentTaskInput, canManageAgentOperations, getAgentTaskInputError } from "./agentTaskInput.js";

test("agent operations access matches the public Super Admin role", () => {
  assert.equal(canManageAgentOperations("super_admin"), true);
  assert.equal(canManageAgentOperations("admin"), false);
  assert.equal(canManageAgentOperations("researcher"), false);
});

test("SpeciesNet task receives a Verification Sample reference, not a free-form message", () => {
  const input = buildAgentTaskInput({ capability: "image_analysis", sampleId: "sample-21" });
  assert.deepEqual(input, {
    payload: {},
    input_refs: [{ type: "verification_sample", id: "sample-21" }],
  });
});

test("SpeciesNet task requires a sample ID", () => {
  assert.match(getAgentTaskInputError({ capability: "detection_review" }), /Verification Sample ID/);
});

test("species search maps the typed request to the adapter query field", () => {
  assert.deepEqual(buildAgentTaskInput({ capability: "species_lookup", message: "rhesus macaque" }), {
    payload: { query: "rhesus macaque" }, input_refs: [],
  });
});

test("field research task carries an existing observation reference", () => {
  assert.deepEqual(buildAgentTaskInput({ capability: "observation_assist", observationId: "obs-21" }), {
    payload: {}, input_refs: [{ type: "observation", id: "obs-21" }],
  });
});

test("security review task sends a numeric WLMS pull request number", () => {
  assert.deepEqual(buildAgentTaskInput({ capability: "secure_code_review", pullRequestNumber: "59" }), {
    payload: { pull_request_number: 59 }, input_refs: [],
  });
});

test("DBA approval task only accepts a JSON object payload", () => {
  assert.equal(getAgentTaskInputError({ capability: "dba_approval_request", operation: "dba.health.snapshot", target: "staging", parameters: "[]" }), "Parameters must be a JSON object.");
  assert.deepEqual(buildAgentTaskInput({ capability: "dba_approval_request", operation: "dba.health.snapshot", target: "staging", parameters: "{}" }), {
    payload: { operation: "dba.health.snapshot", target: "staging", parameters: {} }, input_refs: [],
  });
});

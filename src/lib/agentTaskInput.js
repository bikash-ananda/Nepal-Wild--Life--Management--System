const MESSAGE_CAPABILITIES = new Set(["task_routing", "message_draft", "dba_intent_dispatch"]);
const SEARCH_CAPABILITIES = new Set(["species_lookup", "knowledge_retrieval"]);
const SPECIESNET_CAPABILITIES = new Set(["image_analysis", "detection_review"]);
const SECURITY_CAPABILITIES = new Set(["secure_code_review", "audit_review"]);

export function canManageAgentOperations(role) {
  return role === "super_admin";
}

export function getAgentTaskInputConfig(capability) {
  return {
    messageRequired: MESSAGE_CAPABILITIES.has(capability),
    searchTermRequired: SEARCH_CAPABILITIES.has(capability),
    verificationSampleRequired: SPECIESNET_CAPABILITIES.has(capability),
    observationRequired: capability === "observation_assist",
    pullRequestRequired: SECURITY_CAPABILITIES.has(capability),
    dbaApprovalRequired: capability === "dba_approval_request",
  };
}

export function getAgentTaskInputError({ capability, message = "", sampleId = "", observationId = "", pullRequestNumber = "", operation = "", target = "", parameters = "{}" }) {
  const config = getAgentTaskInputConfig(capability);
  if (config.messageRequired && !String(message).trim()) return "Enter the task instruction.";
  if (config.searchTermRequired && !String(message).trim()) return "Enter a species name or search term.";
  if (config.verificationSampleRequired && !String(sampleId).trim()) return "Enter the Verification Sample ID linked to the photo.";
  if (config.observationRequired && !String(observationId).trim()) return "Enter an existing Wildlife Observation ID.";
  if (config.pullRequestRequired && (!Number.isSafeInteger(Number(pullRequestNumber)) || Number(pullRequestNumber) < 1)) return "Enter a valid WLMS GitHub pull request number.";
  if (config.dbaApprovalRequired) {
    if (!String(operation).trim()) return "Choose a reviewed database operation.";
    if (!String(target).trim()) return "Enter the database or target name.";
    try {
      const parsed = JSON.parse(parameters);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "Parameters must be a JSON object.";
    } catch {
      return "Parameters must be valid JSON.";
    }
  }
  return "";
}

export function buildAgentTaskInput(input) {
  const error = getAgentTaskInputError(input);
  if (error) throw new Error(error);
  const { capability } = input;
  const message = String(input.message || "").trim();
  const payload = {};
  const inputRefs = [];

  if (MESSAGE_CAPABILITIES.has(capability)) payload.message = message;
  else if (SEARCH_CAPABILITIES.has(capability)) payload.query = message;
  else if (SECURITY_CAPABILITIES.has(capability)) payload.pull_request_number = Number(input.pullRequestNumber);
  else if (capability === "dba_approval_request") {
    payload.operation = String(input.operation).trim();
    payload.target = String(input.target).trim();
    payload.parameters = JSON.parse(input.parameters || "{}");
  } else if (message) payload.message = message;

  if (SPECIESNET_CAPABILITIES.has(capability)) {
    inputRefs.push({ type: "verification_sample", id: String(input.sampleId).trim() });
  } else if (capability === "observation_assist") {
    inputRefs.push({ type: "observation", id: String(input.observationId).trim() });
  }

  return { payload, input_refs: inputRefs };
}

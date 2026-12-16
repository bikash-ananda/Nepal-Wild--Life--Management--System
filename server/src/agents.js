/**
 * WLMS Agent Foundation (Phase 1).
 *
 * This registry is intentionally deterministic: it describes specialist
 * capabilities and routes requests, but never executes tools or makes
 * operational decisions. Provider-backed reasoning is added behind these
 * contracts in later phases.
 */

export const AGENT_REGISTRY = Object.freeze([
  { id: "orchestrator", name: "WLMS AI Orchestrator", phase: 1, status: "active", description: "Coordinates specialist agents and applies routing and approval policy.", capabilities: ["task_routing", "agent_status", "project_roadmap"], permissions: ["agent:read"] },
  { id: "software-engineering", name: "WLMS Software Engineering Agent", phase: 1, status: "partial", description: "The lead full-stack engineering specialist: understands the existing WLMS architecture, identifies required software, plans and reviews frontend/backend/database/API work, proposes safe code changes, tests and release plans. It must reuse existing modules and obtain approval for protected operations.", capabilities: ["project_architecture_audit", "software_requirements_analysis", "technology_market_research", "technology_evaluation", "system_gap_analysis", "fullstack_development", "frontend_backend_api_design", "database_schema_review", "bug_analysis", "code_change_proposal", "task_proposal_persistence", "scope_bound_human_approval", "repository_aware_ai_planning", "approved_github_pull_request_execution", "approved_code_implementation", "test_planning", "security_review_coordination", "release_and_rollback_planning", "technical_documentation"], permissions: ["project:read", "research:web", "code:propose", "code:apply_approved", "test:run", "security:review_required", "release:request"] },
  { id: "wildlife-recognition", name: "Wildlife Recognition Agent", phase: 2, status: "partial", description: "Extends the existing authenticated image-analysis and human-review workflow; analyzes authorized images and model detections; all outputs remain unverified.", capabilities: ["image_analysis", "detection_review"], permissions: ["media:read", "ai:analyze"] },
  { id: "wildlife-knowledge", name: "Wildlife Knowledge Agent", phase: 2, status: "partial", description: "Searches the current read-only WLMS Master Species catalogue and returns taxonomy and provenance; external authoritative registry synchronization remains planned.", capabilities: ["species_lookup", "knowledge_retrieval"], permissions: ["knowledge:read"] },
  { id: "conflict-analysis", name: "Human-Wildlife Conflict Agent", phase: 2, status: "planned", description: "Summarizes incident context and proposes review priorities, not autonomous interventions.", capabilities: ["conflict_summary", "risk_triage"], permissions: ["incident:read", "review:create"] },
  { id: "emergency-response", name: "Emergency Response Agent", phase: 3, status: "planned", description: "Coordinates SOS and human response workflows with delivery acknowledgements.", capabilities: ["sos_triage", "response_coordination"], permissions: ["incident:read", "notification:request"] },
  { id: "communications", name: "AI Call & Communication Agent", phase: 3, status: "partial", description: "Extends the existing WhatsApp Agent admin settings and activity log; prepares and coordinates approved farmer notifications across configured channels.", capabilities: ["message_draft", "delivery_status"], permissions: ["notification:draft", "notification:send_approved"] },
  { id: "field-research", name: "Field Research Agent", phase: 3, status: "partial", description: "Summarizes published ResearchStudy records through a bounded read-only adapter; observation assistance and study-protocol workflows remain planned.", capabilities: ["observation_assist", "research_summary"], permissions: ["research:read", "research:draft"] },
  { id: "sensor-iot", name: "Sensor & IoT Agent", phase: 3, status: "planned", description: "Monitors enrolled sensor and device telemetry; actuation is not enabled.", capabilities: ["device_health", "telemetry_summary"], permissions: ["device:read"] },
  { id: "database-management", name: "Database Management Agent", phase: 4, status: "existing", description: "Uses the existing database observer and approved operational controls.", capabilities: ["database_health", "data_quality", "migration_status", "dba_intent_dispatch", "dba_approval_request", "data_lifecycle", "master_species_lookup"], permissions: ["database:observe"] },
  { id: "mesh-network", name: "Mesh Network Agent", phase: 4, status: "planned", description: "Monitors offline message queues and synchronization status.", capabilities: ["mesh_status", "sync_queue"], permissions: ["mesh:read"] },
  { id: "report-analytics", name: "Report & Analytics Agent", phase: 4, status: "planned", description: "Produces permission-scoped operational and research reports.", capabilities: ["report_draft", "trend_summary"], permissions: ["report:read", "report:draft"] },
  { id: "security-audit", name: "WLMS Cybersecurity Agent", phase: 1, status: "partial", description: "On-demand independent defensive review of approved engineering pull requests is implemented behind a separately configured model provider. Continuous dependency, API, authentication, database, server, and deployment monitoring remains planned; no autonomous remediation or merge authority.", capabilities: ["secure_code_review", "dependency_vulnerability_review", "api_security_review", "authentication_and_authorization_review", "database_security_review", "server_hardening_review", "deployment_security_gate", "security_regression_monitoring", "audit_review"], permissions: ["project:read", "security:review", "audit:read"] },
]);

const ROUTES = Object.freeze([
  { agent_id: "software-engineering", patterns: [/(?:\b(software|develop|development|developer|engineer|engineering|full.?stack|frontend|backend|api|bug|debug|code|coding|refactor|feature|module|architecture|deploy|deployment|release|test|testing|update|upgrade|github|repository|repo)\b|सफ्टवेयर|विकास|प्रोग्रामिङ|कोड|इन्जिनियर|अपडेट|त्रुटि|बग|मोड्युल|प्रणाली विकास)/i], reason: "software_engineering" },
  { agent_id: "wildlife-recognition", patterns: [/(?:\b(photo|image|picture|camera|cctv)\b|वन्यजन्तु पहिचान|फोटो|तस्बिर|क्यामेरा)/i], reason: "wildlife_image_or_camera" },
  { agent_id: "wildlife-knowledge", patterns: [/\b(species|animal|habitat|biodiversity|प्रजाति|बासस्थान|जैविक विविधता)\b/i], reason: "wildlife_knowledge" },
  { agent_id: "conflict-analysis", patterns: [/\b(conflict|crop|damage|risk|raid|क्षति|बाली|जोखिम|द्वन्द्व)\b/i], reason: "human_wildlife_conflict" },
  { agent_id: "emergency-response", patterns: [/\b(sos|emergency|urgent|rescue|आपत्कालीन|उद्धार|आपत)\b/i], reason: "emergency" },
  { agent_id: "communications", patterns: [/\b(call|whatsapp|sms|notify|message|फोन|सूचना|सन्देश)\b/i], reason: "communications" },
  { agent_id: "field-research", patterns: [/\b(research|study|field|observation|survey|अनुसन्धान|अध्ययन|अवलोकन)\b/i], reason: "field_research" },
  { agent_id: "sensor-iot", patterns: [/\b(sensor|esp32|device|telemetry|relay|सेन्सर|उपकरण)\b/i], reason: "sensor_iot" },
  { agent_id: "database-management", patterns: [/\b(database|postgres|sql|migration|डेटाबेस|डाटाबेस)\b/i], reason: "database_management" },
  { agent_id: "mesh-network", patterns: [/\b(mesh|offline network|peer.to.peer|मेश|अफलाइन नेटवर्क)\b/i], reason: "mesh_network" },
  { agent_id: "report-analytics", patterns: [/\b(report|analytics|statistics|dashboard|प्रतिवेदन|विश्लेषण|तथ्याङ्क)\b/i], reason: "report_analytics" },
  { agent_id: "security-audit", patterns: [/\b(security|permission|audit|access|सुरक्षा|अनुमति|अडिट)\b/i], reason: "security_audit" },
]);

const APPROVAL_REQUIRED = new Set([
  "notification:send_approved",
  "incident:close",
  "model:activate",
  "database:write",
  "device:control",
  "deterrent:activate",
]);

export function listAgents() {
  return AGENT_REGISTRY.map((agent) => ({ ...agent, capabilities: [...agent.capabilities], permissions: [...agent.permissions] }));
}

export function routeAgentRequest(input) {
  const text = String(input ?? "").trim().slice(0, 2000);
  if (!text) return { agent_id: "orchestrator", reason: "empty_request", requires_human_approval: false };
  const match = ROUTES.find((route) => route.patterns.some((pattern) => pattern.test(text)));
  return {
    agent_id: match?.agent_id || "orchestrator",
    reason: match?.reason || "general_or_unclassified",
    requires_human_approval: false,
    execution: "not_started",
  };
}

export function requiresHumanApproval(permission) {
  return APPROVAL_REQUIRED.has(String(permission || ""));
}

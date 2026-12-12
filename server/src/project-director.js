/** Deterministic, evidence-gated roadmap core; LLMs cannot self-certify delivery. */
export const projectMilestones=Object.freeze([
{id:"foundation",order:1,title:"Project foundation and governance",outcome:"Approved scope, architecture, data contracts, security boundaries and baseline audit.",gates:["scope_approved","architecture_reviewed","baseline_tests_pass"]},
{id:"field-workflow",order:2,title:"Field reporting and offline reliability",outcome:"Mobile capture, GPS/manual pin, media, offline queue, sync and duplicate-safe submission.",gates:["field_schema_verified","offline_sync_e2e_pass","field_acceptance_signed"]},
{id:"wildlife-data",order:3,title:"National wildlife data catalogue",outcome:"Versioned taxonomy, provenance, data quality and sensitive-location protection.",gates:["taxonomy_sources_reviewed","data_quality_rules_verified","privacy_review_pass"]},
{id:"camera-iot",order:4,title:"Camera, streaming and IoT integration",outcome:"Secure camera onboarding, authenticated streaming, event capture and approved device commands.",gates:["camera_security_test_pass","device_identity_verified","command_approval_test_pass"]},
{id:"ai-evidence",order:5,title:"AI-assisted wildlife intelligence",outcome:"Licensed pretrained models, calibration, human review and measured field validation.",gates:["model_licence_reviewed","benchmark_reported","human_review_flow_pass"]},
{id:"alerts-response",order:6,title:"Emergency communication and response workflow",outcome:"Consent-governed, multi-channel life-safety communication with verified contacts, delivery receipts, safe escalation and field response.",gates:["alert_precision_measured","onboarding_consent_api_pass","contact_otp_verification_pass","push_consent_enforced","delivery_outbox_idempotency_pass","nepal_sms_provider_validated","whatsapp_policy_reviewed","voice_provider_nepal_validated","escalation_safety_review_pass","delivery_retries_tested","response_drill_signed"]},
{id:"research-analytics",order:7,title:"Research, mapping and reporting",outcome:"Auditable maps, dashboards, research reports and aggregate insights.",gates:["metric_definitions_approved","sensitive_data_controls_pass","report_reconciliation_pass"]},
{id:"dba-agent",order:8,title:"Database Management AI Agent",outcome:"Six safe engines: roles, quality, health, backup/recovery, approval and bilingual orchestration.",gates:["role_privilege_tests_pass","quality_contract_tests_pass","health_observer_tests_pass","backup_restore_drill_pass","approval_state_tests_pass","orchestrator_policy_tests_pass"]},
{id:"pilot-validation",order:9,title:"Pokhara pilot acceptance",outcome:"Field-tested workflow, trained users, limitations, measured outcomes and signed acceptance.",gates:["field_trial_complete","incident_and_data_review_complete","pilot_acceptance_signed"]},
{id:"national-readiness",order:10,title:"National rollout readiness",outcome:"Multi-site operations, capacity/cost evidence, governance, support and rollout playbook.",gates:["capacity_test_pass","disaster_recovery_pass","operational_owner_assigned","rollout_approval_signed"]}
]);
const allowed=new Set(["not_started","in_progress","blocked","verified","accepted","complete"]);
export function buildProjectRoadmap(snapshot={}){
 const evidence=Array.isArray(snapshot.evidence)?snapshot.evidence:[];
 const gateResults=snapshot.gates&&typeof snapshot.gates==="object"?snapshot.gates:{};
 const milestones=projectMilestones.map(m=>{
  const supplied=snapshot.milestones?.[m.id]||{},candidate=supplied.status;
  const status=allowed.has(candidate)?candidate:"not_started";
  const passedGates=m.gates.filter(g=>gateResults[g]===true),missingGates=m.gates.filter(g=>gateResults[g]!==true);
  const evidenceRefs=evidence.filter(e=>e&&e.milestoneId===m.id&&typeof e.ref==="string"&&e.ref.length<=300).map(e=>e.ref).slice(0,20);
  const completionEligible=["verified","accepted","complete"].includes(status)&&missingGates.length===0&&evidenceRefs.length>0;
  return {...m,status:completionEligible?status:status==="blocked"||status==="in_progress"?status:"not_started",completionEligible,passedGates,missingGates,evidenceRefs,blockers:Array.isArray(supplied.blockers)?supplied.blockers.filter(x=>typeof x==="string").slice(0,10):[]};
 });
 const next=milestones.find(m=>!m.completionEligible);
 return {project:"Nepal Wildlife Management System",generatedAt:new Date().toISOString(),mode:"evidence_gated_advisory",finalOutcome:"A secure, reliable, field-validated wildlife information and human-wildlife conflict management system that can scale from the Pokhara pilot to authorized national use.",milestones,nextMilestone:next?{id:next.id,title:next.title,outcome:next.outcome,missingGates:next.missingGates}:null,summary:{total:milestones.length,verified:milestones.filter(m=>m.completionEligible).length,blocked:milestones.filter(m=>m.status==="blocked").length,remaining:milestones.filter(m=>!m.completionEligible).length},guardrails:["An LLM cannot self-certify a milestone or fabricate evidence.","Completion requires every declared gate and traceable evidence.","Merges, deployments, database mutations and destructive actions require explicit human approval.","Roadmap order is a dependency sequence; parallel work requires dependency review."]};
}
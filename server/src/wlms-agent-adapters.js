import { classifyDbaIntent, dispatchDbaIntent } from "./dba-orchestrator.js";
import { buildProjectRoadmap } from "./project-director.js";
import { runReadOnlyDiagnostics } from "./dba-observer.js";
import { runDataQualityChecks } from "./dba-data-quality.js";
import { inspectDataLifecycle } from "./dba-data-lifecycle.js";
import { inspectMasterSpeciesCatalogue, searchMasterSpecies } from "./master-data.js";
import { createDurableApproval } from "./dba-approval-store.js";
import { listAgents, routeAgentRequest } from "./agents.js";

const SAFE_SUMMARY_FIELDS = ["status", "severity", "priority", "species_name", "common_name", "scientific_name", "observation_type", "reported_at", "created_at", "updated_at", "last_seen_at", "last_reading_at", "battery_level", "signal_strength", "temperature", "humidity", "soil_moisture", "device_type", "name", "site_id", "site_name", "review_status", "response_status"];
function safeRecord(row) {
  const data = row.data && typeof row.data === "object" && !Array.isArray(row.data) ? row.data : {};
  const result = { id: String(row.id), entity: String(row.entity), createdAt: row.created_at };
  for (const key of SAFE_SUMMARY_FIELDS) {
    const value = data[key];
    if (value !== undefined && value !== null && ["string", "number", "boolean"].includes(typeof value)) result[key] = typeof value === "string" ? value.slice(0, 240) : value;
  }
  return result;
}
async function readScopedRecords(pool, entityNames, task, limit = 50) {
  const siteId = task.site_id ? String(task.site_id) : null;
  const result = await pool.query(
    "SELECT entity,id,data,created_at FROM app_records WHERE entity = ANY($1::text[]) AND ($2::text IS NULL OR data->>'site_id' = $2) ORDER BY created_at DESC LIMIT $3",
    [entityNames, siteId, Math.min(100, Math.max(1, limit))]
  );
  return result.rows.map(safeRecord);
}


function speciesTerm(message) {
  return String(message || "").replace(/.*?(?:master data|master species|species search|taxonomy search|प्रजाति खोज|प्रजातिको विवरण|वैज्ञानिक नाम|मास्टर डाटा)\s*/i, "").trim();
}

function cleanResearchStudy(row) {
  const data = row.data && typeof row.data === "object" && !Array.isArray(row.data) ? row.data : {};
  return {
    id: String(row.id),
    title: String(data.title || data.name || "Untitled research study").slice(0, 240),
    abstract: String(data.abstract || data.summary || data.objective || "").slice(0, 1600),
    year: String(data.year || "").slice(0, 4),
    status: "published",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createWlmsAgentAdapters(pool, observerPool = null, controlPool = null, { securityAuditAdapter = null } = {}) {
  return {
    "project-director": async ({ task }) => {
      if (task.requested_capability !== "project_roadmap") return { status: "unsupported_capability" };
      return buildProjectRoadmap();
    },
    orchestrator: async ({ task }) => {
      if (task.requested_capability === "agent_status") return { agents: listAgents() };
      if (task.requested_capability === "task_routing") {
        const message = String(task.payload?.message || "").trim().slice(0, 2000);
        if (!message) return { status: "needs_message", execution: "not_started" };
        const routing = routeAgentRequest(message);
        const capabilityByAgent = {
          "project-director": "project_roadmap",
          "software-engineering": "bug_analysis",
          "wildlife-recognition": "image_analysis",
          "wildlife-knowledge": "species_lookup",
          "conflict-analysis": "conflict_summary",
          "emergency-response": "sos_triage",
          communications: "message_draft",
          "field-research": "research_summary",
          "sensor-iot": "telemetry_summary",
          "database-management": "database_health",
          "mesh-network": "mesh_status",
          "report-analytics": "trend_summary",
          "security-audit": "secure_code_review",
        };
        const capability = routing.agent_id === "field-research" && routing.reason === "observation_assist"
          ? "observation_assist"
          : capabilityByAgent[routing.agent_id];
        if (routing.agent_id === "orchestrator") return { status: "needs_human_routing", routing, execution: "not_started", requiresHumanReview: true };
        if (!capability) return { status: "unsupported_capability", routing };
        return {
          routing,
          handoff: {
            assignedAgentId: routing.agent_id,
            capability,
            payload: { message },
            inputRefs: task.input_refs || [],
          },
          execution: "delegation_requested",
          note: "The shared task orchestrator will create a scoped child task and execute the selected specialist adapter.",
        };
      }
      return { status: "unsupported_capability" };
    },
    "software-engineering": async ({ task }) => {
      const supported = new Set(["project_architecture_audit","software_requirements_analysis","technology_market_research","technology_evaluation","system_gap_analysis","fullstack_development","frontend_backend_api_design","database_schema_review","bug_analysis","code_change_proposal","task_proposal_persistence","scope_bound_human_approval","repository_aware_ai_planning","approved_github_pull_request_execution","approved_code_implementation","test_planning","security_review_coordination","release_and_rollback_planning","technical_documentation"]);
      if (!supported.has(task.requested_capability)) return { status: "unsupported_capability" };
      return {
        status: "provider_not_connected",
        execution: "not_started",
        codeChangesApplied: false,
        message: "The Software Engineering Agent contract is registered, but no WLMS reasoning provider or approved repository executor is configured on this server.",
        safeNextStep: "Configure an approved model provider and read-only repository context; require human approval before any code write, merge, or deployment.",
      };
    },
    "wildlife-recognition": async ({ task }) => {
      if (!["image_analysis","detection_review"].includes(task.requested_capability)) return { status: "unsupported_capability" };
      const sampleRef = (Array.isArray(task.input_refs) ? task.input_refs : [])
        .find((ref) => ref?.type === "verification_sample" && typeof ref.id === "string");
      if (!sampleRef) return { status: "verification_sample_reference_required", execution: "not_started" };
      const job = await pool.query(
        `SELECT job.status, job.result, job.model_version, job.updated_at
         FROM wildlife_ai_jobs AS job
         JOIN app_records AS sample
           ON sample.entity = 'VerificationSample' AND sample.id = job.verification_sample_id
         WHERE job.verification_sample_id = $1
           AND ($2::text IS NULL OR NULLIF(sample.data->>'site_id', '') IS NOT DISTINCT FROM $2::text)
         LIMIT 1`,
        [sampleRef.id, task.site_id ? String(task.site_id) : null]
      );
      if (!job.rows[0]) return { status: "inference_job_not_found", execution: "not_started" };
      const row = job.rows[0];
      if (["queued", "running"].includes(String(row.status))) {
        return {
          status: "inference_pending",
          execution: "durable_speciesnet_queue",
          queueStatus: row.status,
          verification: "unverified",
          model: "SpeciesNet",
          updatedAt: row.updated_at,
        };
      }
      const result = row.result && typeof row.result === "object" && !Array.isArray(row.result) ? row.result : {};
      const humanReview = result.human_review && typeof result.human_review === "object" ? result.human_review : null;
      const verified = row.status === "expert_verified" && Boolean(humanReview?.verified_label);
      return {
        status: "prediction_ready",
        execution: "durable_speciesnet_queue",
        queueStatus: row.status,
        verification: verified ? "human_verified" : "unverified",
        model: result.model_id || "SpeciesNet",
        modelVersion: row.model_version || result.model_version || null,
        result,
        humanReview,
        requiresHumanReview: !verified,
        updatedAt: row.updated_at,
      };
    },
    "wildlife-knowledge": async ({ task }) => {
      const capability = task.requested_capability;
      if (capability !== "species_lookup" && capability !== "knowledge_retrieval") return { status: "unsupported_capability" };
      const query = String(task.payload?.query || task.payload?.term || "").trim();
      if (!query) return { status: "needs_search_term", message: "Provide a species name in Nepali or English, or its scientific name." };
      return searchMasterSpecies(pool, query, { limit: 20 });
    },
    "conflict-analysis": async ({ task }) => {
      if (!["conflict_summary", "risk_triage"].includes(task.requested_capability)) return { status: "unsupported_capability" };
      const records = await readScopedRecords(pool, ["HwcCase", "Incident", "WildlifeObservation"], task, 50);
      const open = records.filter((item) => !["closed", "resolved", "verified_closed"].includes(String(item.status || "").toLowerCase()));
      return { mode: "read_only", siteId: task.site_id || null, totalRecords: records.length, openOrUnresolved: open.length, cases: open.slice(0, 25), limitations: ["This is a bounded summary of stored records, not a predictive risk score.", "No response, deterrent, or notification action is triggered."] };
    },
    "emergency-response": async ({ task }) => {
      if (!["sos_triage", "response_coordination"].includes(task.requested_capability)) return { status: "unsupported_capability" };
      const records = await readScopedRecords(pool, ["Incident", "HwcCase", "ResponseAction"], task, 50);
      const urgent = records.filter((item) => ["critical", "high", "urgent", "emergency", "open", "pending"].includes(String(item.priority || item.severity || item.status || "").toLowerCase()));
      return { mode: "triage_draft_only", siteId: task.site_id || null, urgentCount: urgent.length, cases: urgent.slice(0, 20), dispatchSent: false, limitations: ["No call, SMS, WhatsApp, SOS dispatch, or responder assignment is performed by this adapter.", "A human operator must verify the incident and initiate response."] };
    },
    "sensor-iot": async ({ task }) => {
      if (!["device_health", "telemetry_summary"].includes(task.requested_capability)) return { status: "unsupported_capability" };
      const records = await readScopedRecords(pool, ["Sensor", "Device", "EdgeDevice", "Camera"], task, 100);
      return { mode: "inventory_and_recorded_metadata_only", siteId: task.site_id || null, count: records.length, devices: records, liveTelemetryConnected: false, actuationEnabled: false, limitations: ["Only stored device inventory/metadata is read; live ESP32 telemetry ingestion is not established by this adapter.", "No relay, siren, light, or other physical device is controlled."] };
    },
    "mesh-network": async ({ task }) => {
      if (!["mesh_status", "sync_queue"].includes(task.requested_capability)) return { status: "unsupported_capability" };
      return { status: "mesh_transport_not_integrated", mode: "honest_unavailable", queueAvailable: false, serverSyncAvailable: false, limitation: "The Android peer-to-peer transport and durable encrypted sync queue must be implemented and tested on physical devices before status can be reported." };
    },
    "report-analytics": async ({ task }) => {
      if (!["report_draft", "trend_summary"].includes(task.requested_capability)) return { status: "unsupported_capability" };
      const records = await readScopedRecords(pool, ["WildlifeObservation", "HwcCase", "Incident", "ResearchStudy", "Alert"], task, 100);
      const counts = records.reduce((acc, item) => { acc[item.entity] = (acc[item.entity] || 0) + 1; return acc; }, {});
      return { mode: "bounded_recent_record_summary", siteId: task.site_id || null, sampledRecords: records.length, countsByEntity: counts, records: records.slice(0, 30), limitations: ["Counts reflect only the most recent bounded sample, not full historical totals.", "No sensitive contact details or media content are included."] };
    },
    "communications": async ({ task }) => {
      if (task.requested_capability === "message_draft") {
        const text = String(task.payload?.message || task.payload?.draft || "").trim().slice(0, 1200);
        if (!text) return { status: "needs_message", message: "Provide the text or alert details to prepare a draft." };
        return { status: "draft_ready", channel: String(task.payload?.channel || "unspecified").slice(0, 30), message: text, sent: false, approvalRequired: true };
      }
      if (task.requested_capability === "delivery_status") return { status: "provider_not_connected", sent: false, limitation: "No live phone-call or WhatsApp provider delivery is enabled." };
      return { status: "unsupported_capability" };
    },
    "security-audit": async ({ task }) => {
      if (!["secure_code_review", "audit_review"].includes(task.requested_capability)) return { status: "unsupported_capability" };
      if (!securityAuditAdapter) return { status: "security_agent_unavailable", message: "The read-only security review adapter is not configured." };
      return securityAuditAdapter({ task });
    },
    "field-research": async ({ task }) => {
      if (task.requested_capability === "observation_assist") {
        const reference = Array.isArray(task.input_refs)
          ? task.input_refs.find((item) => item?.type === "observation" && typeof item.id === "string")
          : null;
        let observation = null;
        let observationId = null;
        let createdAt = null;
        if (reference) {
          const found = await pool.query(
            "SELECT id,data,created_at FROM app_records WHERE entity='WildlifeObservation' AND id=$1 AND ($2::text IS NULL OR data->>'site_id'=$2) LIMIT 1",
            [reference.id, task.site_id ? String(task.site_id) : null]
          );
          if (!found.rowCount) return {
            status: "observation_not_found_or_out_of_scope",
            mode: "read_only_observation_completeness_check",
            checked: false,
            saved: false,
            message: "No accessible WLMS observation matched the supplied reference.",
          };
          observationId = String(found.rows[0].id);
          observation = found.rows[0].data && typeof found.rows[0].data === "object" && !Array.isArray(found.rows[0].data)
            ? found.rows[0].data
            : {};
          createdAt = found.rows[0].created_at;
        }
        if (!reference) return {
          status: "needs_observation_reference",
          mode: "read_only_observation_completeness_check",
          checked: false,
          saved: false,
          message: "Link an existing WildlifeObservation record to check its research fields. This capability does not create or classify observations.",
        };

        const textPresent = (...values) => values.some((value) => typeof value === "string" && value.trim().length > 0);
        const speciesPresent = textPresent(observation.species_id, observation.species_name, observation.scientific_name, observation.local_name);
        const timePresent = textPresent(observation.observed_at, observation.observation_time, observation.reported_at, observation.timestamp) || Boolean(createdAt);
        const rawLatitude = observation.latitude ?? observation.lat;
        const rawLongitude = observation.longitude ?? observation.lon ?? observation.lng;
        const latitude = rawLatitude === "" || rawLatitude == null ? NaN : Number(rawLatitude);
        const longitude = rawLongitude === "" || rawLongitude == null ? NaN : Number(rawLongitude);
        const gpsPresent = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
          && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
        const locationPresent = gpsPresent || textPresent(observation.location, observation.location_name, observation.ward, observation.municipality, observation.site_id);
        const mediaPresent = textPresent(observation.media_uri, observation.media_reference, observation.image_uri, observation.photo_uri, observation.snapshot_uri);
        const rawCount = observation.animal_count ?? observation.count ?? observation.number_of_animals;
        const countPresent = rawCount !== undefined && rawCount !== null && rawCount !== "";
        const countValid = !countPresent || (Number.isInteger(Number(rawCount)) && Number(rawCount) > 0);
        const requiredFieldsMissing = [
          ...(!speciesPresent ? ["species_candidate"] : []),
          ...(!timePresent ? ["observation_time"] : []),
          ...(!locationPresent ? ["location_or_valid_gps"] : []),
        ...(!countPresent ? ["animal_count"] : []),
        ...(countPresent && !countValid ? ["valid_animal_count"] : []),
        ];
        const qualityNotes = [];
        if (!gpsPresent) qualityNotes.push("Valid GPS coordinates are not present; textual location can still support expert review.");
        if (!mediaPresent) qualityNotes.push("No media reference is recorded on the observation.");
        if (!countValid) qualityNotes.push("Animal count must be a positive whole number.");
        return {
          status: requiredFieldsMissing.length ? "needs_observation_details" : "ready_for_human_review",
          mode: "read_only_observation_completeness_check",
          observationId,
          checked: true,
          saved: false,
          verification: "unchanged",
          classificationPerformed: false,
          readyForHumanReview: requiredFieldsMissing.length === 0,
          requiredFieldsMissing,
          qualityNotes,
          evidencePresent: { speciesCandidate: speciesPresent, observationTime: timePresent, location: locationPresent, validGps: gpsPresent, mediaReference: mediaPresent, animalCountValid: countValid },
        };
      }
      if (task.requested_capability !== "research_summary") return { status: "unsupported_capability" };
      const result = await pool.query(
        "SELECT id, data, created_at, updated_at FROM app_records WHERE entity = 'ResearchStudy' AND data->>'status' = 'published' ORDER BY CASE WHEN data->>'year' ~ '^[0-9]{4}$' THEN (data->>'year')::int ELSE 0 END DESC, created_at DESC LIMIT 20"
      );
      return {
        source: "wlms_published_research",
        mode: "read_only",
        count: result.rows.length,
        studies: result.rows.map(cleanResearchStudy),
        limitations: ["Only published ResearchStudy records are included.", "This capability summarizes existing records; it does not create or alter research data."],
      };
    },
    "database-management": async ({ task }) => {
      if (task.requested_capability === "database_health") {
        if (!observerPool) throw Object.assign(new Error("Read-only DBA observer is not configured."), { code: "observer_unconfigured" });
        return runReadOnlyDiagnostics(observerPool);
      }
      if (task.requested_capability === "data_quality") return runDataQualityChecks(pool);
      if (task.requested_capability === "data_lifecycle") return inspectDataLifecycle(pool);
      if (task.requested_capability === "master_species_lookup") return inspectMasterSpeciesCatalogue(pool);
      if (task.requested_capability === "migration_status") {
        const result = await pool.query("SELECT to_regclass('public.wlms_schema_migrations') IS NOT NULL AS versioned_migrations_available");
        return { status: result.rows[0]?.versioned_migrations_available ? "versioned_migrations_available" : "not_configured", versionedMigrationsAvailable: Boolean(result.rows[0]?.versioned_migrations_available), note: "This task reports migration metadata only; it never applies migrations." };
      }
      if (task.requested_capability === "dba_approval_request") {
        if (!controlPool) throw Object.assign(new Error("Dedicated DBA approval-control credentials are not configured."), { code: "dba_control_unconfigured" });
        const approval = await createDurableApproval(controlPool, {
          operation: task.payload?.operation,
          target: task.payload?.target,
          parameters: task.payload?.parameters || {},
          requestedBy: task.requester_id,
          ttlMs: Number.isInteger(task.payload?.ttlMs) ? task.payload.ttlMs : 15 * 60 * 1000,
        });
        return { approval, executionEnabled: false, note: "Approval records never execute database operations." };
      }
      if (task.requested_capability !== "dba_intent_dispatch") return { status: "unsupported_capability" };
      const message = String(task.payload?.message || "").slice(0, 1000);
      const language = task.language === "en" ? "en" : "ne";
      const selected = classifyDbaIntent(message);
      if (selected.intent === "roadmap") {
        return {
          handoff: {
            assignedAgentId: "project-director",
            capability: "project_roadmap",
            payload: {},
            inputRefs: task.input_refs || [],
          },
        };
      }
      return dispatchDbaIntent(message, {
        health: async () => {
          if (!observerPool) throw Object.assign(new Error("Read-only DBA observer is not configured."), { code: "observer_unconfigured" });
          return runReadOnlyDiagnostics(observerPool);
        },
        data_quality: async () => runDataQualityChecks(pool),
        data_lifecycle: async () => inspectDataLifecycle(pool),
        master_data: async (text) => {
          if (/catalogue status|species catalogue|taxonomy overview|प्रजाति सूची/i.test(String(text || ""))) return inspectMasterSpeciesCatalogue(pool);
          const term = speciesTerm(text);
          if (!term || term === text.trim()) return { status: "needs_search_term", message: language === "en" ? "Include a species name, or ask for the species catalogue status." : "प्रजातिको नाम लेख्नुहोस् वा प्रजाति सूचीको अवस्था सोध्नुहोस्।" };
          return searchMasterSpecies(pool, term, { limit: 20 });
        },
        roadmap: async () => buildProjectRoadmap(),
      }, language);
    },
  };
}

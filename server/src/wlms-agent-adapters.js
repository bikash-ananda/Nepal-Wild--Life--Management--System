import { classifyDbaIntent, dispatchDbaIntent } from "./dba-orchestrator.js";
import { buildProjectRoadmap } from "./project-director.js";
import { runReadOnlyDiagnostics } from "./dba-observer.js";
import { runDataQualityChecks } from "./dba-data-quality.js";
import { inspectDataLifecycle } from "./dba-data-lifecycle.js";
import { inspectMasterSpeciesCatalogue, searchMasterSpecies } from "./master-data.js";
import { createDurableApproval } from "./dba-approval-store.js";
import { listAgents } from "./agents.js";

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
    orchestrator: async ({ task }) => {
      if (task.requested_capability === "project_roadmap") return buildProjectRoadmap();
      if (task.requested_capability === "agent_status") return { agents: listAgents() };
      return { status: "unsupported_capability" };
    },
    "wildlife-knowledge": async ({ task }) => {
      const capability = task.requested_capability;
      if (capability !== "species_lookup" && capability !== "knowledge_retrieval") return { status: "unsupported_capability" };
      const query = String(task.payload?.query || task.payload?.term || "").trim();
      if (!query) return { status: "needs_search_term", message: "Provide a species name in Nepali or English, or its scientific name." };
      return searchMasterSpecies(pool, query, { limit: 20 });
    },
    "security-audit": async ({ task }) => {
      if (!["secure_code_review", "audit_review"].includes(task.requested_capability)) return { status: "unsupported_capability" };
      if (!securityAuditAdapter) return { status: "security_agent_unavailable", message: "The read-only security review adapter is not configured." };
      return securityAuditAdapter({ task });
    },
    "field-research": async ({ task }) => {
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
            assignedAgentId: "orchestrator",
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

import { createHash, randomUUID } from "node:crypto";
import { AGENT_REGISTRY } from "./agents.js";

const statuses = new Set(["queued","assigned","running","waiting_human","succeeded","failed","blocked","cancelled","expired"]);
const transitions = Object.freeze({
  queued: new Set(["assigned","cancelled","expired","blocked"]),
  assigned: new Set(["running","cancelled","expired","blocked"]),
  running: new Set(["waiting_human","succeeded","failed","blocked","cancelled","expired"]),
  waiting_human: new Set(["queued","succeeded","blocked","cancelled","expired"]),
  blocked: new Set(["queued","cancelled","expired"]),
  succeeded: new Set(), failed: new Set(["queued"]), cancelled: new Set(), expired: new Set(),
});
const registry = new Map(AGENT_REGISTRY.map((agent) => [agent.id, agent]));
const allowedHandoffs = Object.freeze({ orchestrator: new Set(AGENT_REGISTRY.filter((agent) => agent.id !== "orchestrator").map((agent) => agent.id)), "database-management": new Set(["orchestrator", "project-director"]) });

function digest(value) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function safeJson(value) { return value == null ? null : JSON.stringify(value); }
function assertAgent(agentId, capability) {
  const agent = registry.get(String(agentId || ""));
  if (!agent || !agent.capabilities.includes(String(capability || ""))) {
    throw Object.assign(new Error("Agent capability is not registered or allowed."), { statusCode: 400, code: "capability_not_allowed" });
  }
  return agent;
}
function validateDeadline(value) {
  const deadline = new Date(value);
  if (!Number.isFinite(deadline.getTime()) || deadline <= new Date() || deadline > new Date(Date.now() + 24 * 60 * 60 * 1000)) {
    throw Object.assign(new Error("Task deadline must be within the next 24 hours."), { statusCode: 400 });
  }
  return deadline;
}
function validateRefs(refs) {
  if (!Array.isArray(refs) || refs.length > 30) throw Object.assign(new Error("Task input references are invalid."), { statusCode: 400 });
  return refs.map((ref) => {
    if (!ref || typeof ref !== "object" || !["observation","media","camera_event","sos","verification_sample","record"].includes(ref.type) || typeof ref.id !== "string" || ref.id.length > 180) {
      throw Object.assign(new Error("A task input reference is invalid."), { statusCode: 400 });
    }
    return { type: ref.type, id: ref.id };
  });
}

export function createAgentTaskService(pool, { adapters = {}, audit = async () => {} } = {}) {
  async function event(client, taskId, eventType, actor, fromStatus, toStatus, details = {}) {
    await client.query(
      "INSERT INTO agent_task_events(task_id,event_type,actor_type,actor_id,from_status,to_status,details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)",
      [taskId,eventType,actor.type,actor.type === "user" ? actor.id : null,fromStatus,toStatus,JSON.stringify(details)]
    );
  }

  async function createTask(input, actor) {
    const agent = assertAgent(input.assignedAgentId, input.capability);
    const refs = validateRefs(input.inputRefs || []);
    const deadline = validateDeadline(input.deadline);
    const requesterType = actor?.type;
    if (!["user","agent","system"].includes(requesterType)) throw Object.assign(new Error("Server actor context is required."), { statusCode: 401 });
    const requesterId = requesterType === "user" ? actor.id : null;
    if (requesterType === "user" && !requesterId) throw Object.assign(new Error("Authenticated user identity is required."), { statusCode: 401 });
    let permissionContext = [{ actorType: requesterType, role: requesterType, siteIds: [] }];
    let effectiveSiteId = input.siteId ? String(input.siteId) : null;
    if (requesterType === "user") {
      const identity = await pool.query("SELECT role,site_ids,status FROM app_users WHERE id=$1", [requesterId]);
      if (!identity.rowCount || identity.rows[0].status !== "active") throw Object.assign(new Error("Active authenticated account is required."), { statusCode: 403 });
      const role = String(identity.rows[0].role || "");
      const siteIds = Array.isArray(identity.rows[0].site_ids) ? identity.rows[0].site_ids.map(String) : [];
      if (effectiveSiteId) {
        if (["admin","researcher"].includes(role)) {
          const site = await pool.query("SELECT id FROM app_records WHERE entity='Site' AND id=$1", [effectiveSiteId]);
          if (!site.rowCount) throw Object.assign(new Error("Requested site does not exist."), { statusCode: 404 });
        } else if (!siteIds.includes(effectiveSiteId)) {
          throw Object.assign(new Error("Task site is outside the authenticated user's assigned sites."), { statusCode: 403 });
        }
      } else if (!["admin","researcher"].includes(role)) {
        if (siteIds.length === 1) effectiveSiteId = siteIds[0];
        else if (siteIds.length > 1) throw Object.assign(new Error("Choose one of the authenticated user's assigned sites for this task."), { statusCode: 400 });
        else throw Object.assign(new Error("This account has no assigned site for task execution."), { statusCode: 403 });
      }
      permissionContext = [{ actorType: "user", role, siteIds }];
    }
    for (const ref of refs.filter((item) => item.type === "verification_sample")) {
      const sample = await pool.query(
        "SELECT id,data->>'site_id' AS site_id FROM app_records WHERE entity='VerificationSample' AND id=$1",
        [ref.id]
      );
      if (!sample.rowCount) throw Object.assign(new Error("Referenced verification sample was not found."), { statusCode: 404 });
      const sampleSiteId = sample.rows[0].site_id ? String(sample.rows[0].site_id) : null;
      if (effectiveSiteId && sampleSiteId && effectiveSiteId !== sampleSiteId) throw Object.assign(new Error("Verification sample is outside the task site scope."), { statusCode: 403 });
      if (!effectiveSiteId && sampleSiteId) effectiveSiteId = sampleSiteId;
    }
    const idempotencyKey = String(input.idempotencyKey || "");
    if (idempotencyKey.length < 8 || idempotencyKey.length > 180) throw Object.assign(new Error("A valid idempotency key is required."), { statusCode: 400 });
    const payload = input.payload && typeof input.payload === "object" && !Array.isArray(input.payload) ? input.payload : {};
    const payloadHash = digest({ capability: input.capability, assignedAgentId: agent.id, refs, payload, siteId: effectiveSiteId, purpose: input.purpose || "" });
    const id = randomUUID();
    const correlationId = id;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT * FROM agent_tasks WHERE requester_type=$1 AND requester_id IS NOT DISTINCT FROM $2::uuid AND idempotency_key=$3 FOR UPDATE",
        [requesterType,requesterId,idempotencyKey]
      );
      if (existing.rowCount) {
        if (existing.rows[0].payload_sha256 !== payloadHash) throw Object.assign(new Error("Idempotency key was reused with a different task payload."), { statusCode: 409, code: "idempotency_conflict" });
        await client.query("COMMIT");
        return existing.rows[0];
      }
      const result = await client.query(
        `INSERT INTO agent_tasks(id,correlation_id,requested_capability,assigned_agent_id,requester_type,requester_id,site_id,purpose,language,input_refs,permission_context,payload,idempotency_key,payload_sha256,deadline)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,$15) RETURNING *`,
        [id,correlationId,input.capability,agent.id,requesterType,requesterId,effectiveSiteId,String(input.purpose || "").slice(0,120),input.language === "en" ? "en" : "ne",JSON.stringify(refs),JSON.stringify(permissionContext),JSON.stringify(payload),idempotencyKey,payloadHash,deadline]
      );
      await event(client,id,"task.created",{type:requesterType,id:requesterId},"", "queued",{agent:agent.id,capability:input.capability});
      await client.query("COMMIT");
      await audit({ action:"agent.task.created", taskId:id, actor, agentId:agent.id });
      return result.rows[0];
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  async function transition(taskId, nextStatus, actor, details = {}) {
    if (!statuses.has(nextStatus)) throw Object.assign(new Error("Unknown task status."), { statusCode: 400 });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query("SELECT * FROM agent_tasks WHERE id=$1 FOR UPDATE",[taskId]);
      if (!current.rowCount) throw Object.assign(new Error("Task not found."), { statusCode: 404 });
      const task = current.rows[0];
      if (!transitions[task.status]?.has(nextStatus)) throw Object.assign(new Error("Invalid task lifecycle transition."), { statusCode: 409 });
      if (nextStatus === "running" && Number(task.attempts || 0) >= 3) throw Object.assign(new Error("Task attempt limit has been reached."), { statusCode: 409, code: "attempt_limit_reached" });
      if (new Date(task.deadline) <= new Date() && nextStatus !== "expired") throw Object.assign(new Error("Task deadline has expired."), { statusCode: 409 });
      const result = await client.query(
        "UPDATE agent_tasks SET status=$2,attempts=CASE WHEN $2='running' THEN attempts+1 ELSE attempts END,updated_at=now(),started_at=CASE WHEN $2='running' THEN COALESCE(started_at,now()) ELSE started_at END,finished_at=CASE WHEN $2 IN ('succeeded','failed','cancelled','expired') THEN now() ELSE NULL END,result=CASE WHEN $2='queued' THEN NULL WHEN $2 IN ('succeeded','blocked','waiting_human') AND $3 IS NOT NULL THEN $3::jsonb ELSE result END,error_code=CASE WHEN $2 IN ('failed','blocked') THEN $4 ELSE NULL END WHERE id=$1 RETURNING *",
        [taskId,nextStatus,safeJson(details.result),details.errorCode || null]
      );
      await event(client,taskId,"task.status_changed",actor,task.status,nextStatus,{...details,result:undefined});
      await client.query("COMMIT");
      await audit({action:"agent.task.transition",taskId,actor,from:task.status,to:nextStatus});
      return result.rows[0];
    } catch(error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  async function retryTask(taskId, actor) {
    const current = await getTask(taskId);
    if (!current) throw Object.assign(new Error("Task not found."), { statusCode: 404 });
    if (!["failed", "blocked"].includes(current.status)) throw Object.assign(new Error("Only failed or blocked tasks can be retried."), { statusCode: 409 });
    if (Number(current.attempts || 0) >= 3) throw Object.assign(new Error("Task attempt limit has been reached."), { statusCode: 409, code: "attempt_limit_reached" });
    return transition(taskId, "queued", actor, { retryRequested: true, previousError: current.error_code || null });
  }

  async function handoff(parentTaskId, input, actor) {
    const target = assertAgent(input.assignedAgentId,input.capability);
    const refs = validateRefs(input.inputRefs || []);
    const deadline = validateDeadline(input.deadline);
    const payload = input.payload && typeof input.payload === "object" && !Array.isArray(input.payload) ? input.payload : {};
    const idempotencyKey = String(input.idempotencyKey || "");
    if (idempotencyKey.length < 8 || idempotencyKey.length > 180) throw Object.assign(new Error("A valid idempotency key is required."), { statusCode: 400 });
    const client = await pool.connect();
    let child;
    try {
      await client.query("BEGIN");
      const parentResult = await client.query("SELECT * FROM agent_tasks WHERE id=$1 FOR UPDATE",[parentTaskId]);
      if (!parentResult.rowCount) throw Object.assign(new Error("Parent task not found."), { statusCode: 404 });
      const parent = parentResult.rows[0];
      if (actor?.type !== "agent" || actor.id !== parent.assigned_agent_id) throw Object.assign(new Error("Only the authenticated parent agent may delegate this task."), { statusCode: 403 });
      if (!allowedHandoffs[parent.assigned_agent_id]?.has(target.id)) throw Object.assign(new Error("This agent-to-agent handoff is not authorized by the delegation policy."), { statusCode: 403 });
      if (parent.status !== "running" && parent.status !== "assigned") throw Object.assign(new Error("Only active tasks may hand off work."), { statusCode: 409 });
      if (new Date(parent.deadline) <= new Date()) throw Object.assign(new Error("Parent task has expired."), { statusCode: 409 });
      if (deadline > new Date(parent.deadline)) throw Object.assign(new Error("Child task deadline cannot exceed its parent deadline."), { statusCode: 403 });
      const parentRefs = new Set((Array.isArray(parent.input_refs) ? parent.input_refs : []).map((ref) => `${ref.type}:${ref.id}`));
      if (refs.some((ref) => !parentRefs.has(`${ref.type}:${ref.id}`))) {
        throw Object.assign(new Error("Handoff references must be a subset of the parent task's authorized references."), { statusCode: 403, code: "handoff_reference_out_of_scope" });
      }
      const lineage = await client.query(
        `WITH RECURSIVE task_lineage AS (
           SELECT id,parent_task_id,assigned_agent_id,1 AS depth FROM agent_tasks WHERE id=$1
           UNION ALL
           SELECT parent.id,parent.parent_task_id,parent.assigned_agent_id,child.depth+1
           FROM agent_tasks parent JOIN task_lineage child ON parent.id=child.parent_task_id
           WHERE child.depth < 5
         )
         SELECT COALESCE(max(depth),0)::integer AS depth,
                COALESCE(bool_or(assigned_agent_id=$2),false) AS target_seen
         FROM task_lineage`,
        [parentTaskId,target.id]
      );
      if (Number(lineage.rows[0]?.depth || 0) >= 4) throw Object.assign(new Error("Maximum agent delegation depth reached."), { statusCode: 409, code: "delegation_depth_exceeded" });
      if (lineage.rows[0]?.target_seen) throw Object.assign(new Error("Agent delegation cycle detected."), { statusCode: 409, code: "delegation_cycle" });
      const id = randomUUID();
      const hash = digest({capability:input.capability,agent:target.id,refs,payload,siteId:parent.site_id});
      const existing = await client.query("SELECT * FROM agent_tasks WHERE requester_type='agent' AND requester_id IS NULL AND idempotency_key=$1 FOR UPDATE",[idempotencyKey]);
      if (existing.rowCount) {
        if (existing.rows[0].payload_sha256 !== hash || existing.rows[0].parent_task_id !== parentTaskId) throw Object.assign(new Error("Handoff idempotency collision."), { statusCode:409 });
        await client.query("COMMIT");
        return existing.rows[0];
      }
      const inserted = await client.query(
        `INSERT INTO agent_tasks(id,correlation_id,parent_task_id,requested_capability,assigned_agent_id,requester_type,site_id,purpose,language,input_refs,permission_context,payload,idempotency_key,payload_sha256,deadline)
         VALUES($1,$2,$3,$4,$5,'agent',$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14) RETURNING *`,
        [id,parent.correlation_id,parentTaskId,input.capability,target.id,parent.site_id,parent.purpose,parent.language,JSON.stringify(refs),JSON.stringify(parent.permission_context || []),JSON.stringify(payload),idempotencyKey,hash,deadline]
      );
      child = inserted.rows[0];
      await client.query("INSERT INTO agent_task_handoffs(parent_task_id,child_task_id,from_agent_id,to_agent_id,capability) VALUES($1,$2,$3,$4,$5)",[parentTaskId,id,parent.assigned_agent_id,target.id,input.capability]);
      await event(client,id,"task.handoff_received",{type:"agent",id:null},"","queued",{parentTaskId,fromAgent:parent.assigned_agent_id});
      await event(client,parentTaskId,"task.handoff_sent",actor,parent.status,parent.status,{childTaskId:id,toAgent:target.id,capability:input.capability});
      await client.query("COMMIT");
    } catch(error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    await audit({action:"agent.task.handoff",taskId:child.id,parentTaskId,actor,toAgent:target.id,capability:input.capability});
    return child;
  }

  async function execute(taskId) {
    const current = await getTask(taskId);
    if (!current) throw Object.assign(new Error("Task not found."), { statusCode: 404 });
    if (current.status === "queued") await transition(taskId,"assigned",{type:"executor",id:null});
    const claimed = await transition(taskId,"running",{type:"executor",id:null});
    const adapter = adapters[claimed.assigned_agent_id];
    if (typeof adapter !== "function") return transition(taskId,"blocked",{type:"executor",id:null},{errorCode:"adapter_unavailable"});
    try {
      const output = await Promise.race([
        adapter({task:claimed,deadline:claimed.deadline}),
        new Promise((_,reject)=>setTimeout(()=>reject(Object.assign(new Error("Agent adapter timeout."),{code:"timeout"})),5000)),
      ]);
      const result = output && typeof output === "object" ? output : {value:output};
      // An adapter may return a structured, honest "not available" result.
      // Persist it as blocked rather than reporting a successful task completion.
      const unavailableStatuses = new Set([
        "adapter_unavailable",
        "observer_unconfigured",
        "dba_control_unconfigured",
        "model_inference_not_configured",
        "mesh_transport_not_integrated",
        "provider_not_connected",
        "security_agent_unconfigured",
        "security_agent_unavailable",
        "unsupported_capability",
        "inference_pending",
        "inference_job_not_found",
        "verification_sample_reference_required",
      ]);
      if (unavailableStatuses.has(String(result.status || ""))) {
        return transition(taskId, "blocked", { type: "executor", id: null }, {
          result,
          errorCode: String(result.status).slice(0, 80),
        });
      }
      if (claimed.assigned_agent_id === "wildlife-recognition" && Array.isArray(result.claims)) {
        result.claims = result.claims.map((claim)=>({...claim,verification:"unverified"}));
      }
      if (result.handoff && typeof result.handoff === "object") {
        const request = result.handoff;
        const child = await handoff(taskId, {
          assignedAgentId: request.assignedAgentId,
          capability: request.capability,
          inputRefs: request.inputRefs || claimed.input_refs || [],
          payload: request.payload || {},
          idempotencyKey: `handoff-${taskId}-${request.assignedAgentId}-${request.capability}`,
          deadline: claimed.deadline,
        }, { type: "agent", id: claimed.assigned_agent_id });
        const childResult = await execute(child.id);
        const parentResult = {
          handoff: { childTaskId: child.id, agentId: child.assigned_agent_id, capability: child.requested_capability },
          delegatedResult: childResult.result || null,
          delegatedStatus: childResult.status,
        };
        return transition(taskId, childResult.status === "succeeded" ? "succeeded" : "blocked",
          { type: "executor", id: null }, { result: parentResult, errorCode: childResult.status === "succeeded" ? null : "delegated_task_not_succeeded" });
      }
      if (result.requiresHumanReview) return transition(taskId,"waiting_human",{type:"executor",id:null},{result});
      return transition(taskId,"succeeded",{type:"executor",id:null},{result});
    } catch(error) {
      const unavailableErrorCodes = new Set(["observer_unconfigured", "dba_control_unconfigured"]);
      const errorCode = String(error.code || "adapter_failed").slice(0, 80);
      if (unavailableErrorCodes.has(errorCode)) {
        return transition(taskId, "blocked", { type: "executor", id: null }, {
          result: { status: errorCode, message: String(error.message || "Required integration is not configured.").slice(0, 300) },
          errorCode,
        });
      }
      return transition(taskId,"failed",{type:"executor",id:null},{errorCode});
    }
  }

  async function recordHumanReviewOutcome({ sampleId, reviewerId, verifiedLabel, outbox = null }) {
    if (typeof sampleId !== "string" || !sampleId || typeof reviewerId !== "string" || !reviewerId) return { updated: 0 };
    const client = await pool.connect();
    const updated = [];
    try {
      await client.query("BEGIN");
      const found = await client.query(
        `SELECT t.id,t.site_id,t.status
         FROM agent_tasks t
         JOIN app_records sample
           ON sample.entity='VerificationSample' AND sample.id=$1
         WHERE t.status='waiting_human'
           AND t.assigned_agent_id='wildlife-recognition'
           AND t.requested_capability='detection_review'
           AND t.input_refs @> jsonb_build_array(jsonb_build_object('type','verification_sample','id',$1))
           AND t.input_refs @> jsonb_build_array(jsonb_build_object('type','observation','id',sample.data->>'observation_id'))
           AND t.site_id IS NOT DISTINCT FROM NULLIF(sample.data->>'site_id','')
         FOR UPDATE OF t`,
        [sampleId]
      );
      for (const task of found.rows) {
        const result = {
          verification: "human_verified",
          verificationSampleId: sampleId,
          verifiedLabel: String(verifiedLabel || "").slice(0, 120),
          reviewerId,
          notificationOutbox: outbox ? {
            configured: Boolean(outbox.configured),
            queued: Number(outbox.queued || 0),
            eligible: Number(outbox.eligible || 0),
          } : null,
        };
        await client.query(
          "UPDATE agent_tasks SET status='succeeded',result=$2::jsonb,updated_at=now(),finished_at=now() WHERE id=$1",
          [task.id, JSON.stringify(result)]
        );
        await event(client, task.id, "human_review.completed", { type: "user", id: reviewerId }, "waiting_human", "succeeded", result);
        if (outbox) await event(client, task.id, "notification.outbox_recorded", { type: "system", id: null }, "succeeded", "succeeded", result.notificationOutbox);
        updated.push(task.id);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    for (const taskId of updated) await audit({ action: "agent.task.human_review_completed", taskId, actor: { type: "user", id: reviewerId }, sampleId, verifiedLabel });
    return { updated: updated.length, taskIds: updated };
  }

  async function listTasks({ agentId = null, status = null, siteId = null, limit = 50 } = {}) {
    if (agentId !== null && !registry.has(String(agentId))) throw Object.assign(new Error("Unknown agent filter."), { statusCode: 400 });
    if (status !== null && !statuses.has(String(status))) throw Object.assign(new Error("Unknown task status filter."), { statusCode: 400 });
    const boundedLimit = Math.max(1, Math.min(100, Number.isInteger(Number(limit)) ? Number(limit) : 50));
    const result = await pool.query(
      `SELECT id,correlation_id,parent_task_id,requested_capability,assigned_agent_id,
              requester_type,site_id,purpose,language,status,attempts,created_at,updated_at,
              started_at,finished_at,result,error_code
       FROM agent_tasks
       WHERE ($1::text IS NULL OR assigned_agent_id=$1)
         AND ($2::text IS NULL OR status=$2)
         AND ($3::text IS NULL OR site_id=$3)
       ORDER BY created_at DESC
       LIMIT $4`,
      [agentId, status, siteId ? String(siteId) : null, boundedLimit]
    );
    return result.rows;
  }

  async function getTask(taskId) {
    const task = await pool.query("SELECT * FROM agent_tasks WHERE id=$1",[taskId]);
    if (!task.rowCount) return null;
    const events = await pool.query("SELECT event_type,actor_type,from_status,to_status,details,created_at FROM agent_task_events WHERE task_id=$1 ORDER BY created_at,id",[taskId]);
    return {...task.rows[0],events:events.rows};
  }
  return { createTask, transition, handoff, execute, retryTask, getTask, listTasks, recordHumanReviewOutcome };
}

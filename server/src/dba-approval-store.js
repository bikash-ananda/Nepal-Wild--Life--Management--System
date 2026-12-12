import { createApprovalRequest, approvedOperationCatalogue } from "./dba-approval.js";

const MAX_PLAN_BYTES = 8192;
function safePlan(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Action parameters must be a JSON object.");
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded, "utf8") > MAX_PLAN_BYTES) throw new Error("Action parameters exceed the 8 KiB limit.");
  return JSON.parse(encoded);
}
function publicApproval(row) {
  return {
    id: row.id, operation: row.action_type, plan: row.action_plan,
    payloadHash: row.action_plan_sha256, requestedBy: row.requested_by,
    status: row.status, risk: row.risk_level, expiresAt: row.expires_at,
    createdAt: row.created_at, reviewedAt: row.reviewed_at,
    decisions: row.decisions || [],
  };
}
export async function createDurableApproval(pool, { operation, target, parameters = {}, requestedBy, ttlMs = 15 * 60 * 1000, now = new Date() }) {
  const policy = approvedOperationCatalogue[operation];
  if (!policy) throw new Error("Operation is not in the reviewed approval catalogue.");
  const cleanParameters = safePlan(parameters);
  const request = createApprovalRequest({ operation, target, parameters: cleanParameters, requestedBy, ttlMs, now });
  const client = await pool.connect();
  try {
    const result = await client.query(
      `INSERT INTO dba_agent_approvals
       (id, action_type, action_plan, action_plan_sha256, requested_by, status, risk_level, expires_at)
       VALUES ($1,$2,$3::jsonb,$4,$5,'pending',$6,$7) RETURNING *`,
      [request.id, operation, JSON.stringify({target:request.target,parameters:cleanParameters,requiredApprovers:request.requiredApprovers}), request.payloadHash, requestedBy, policy.risk, request.expiresAt]
    );
    return publicApproval(result.rows[0]);
  } finally { client.release(); }
}
export async function decideDurableApproval(pool, { approvalId, approverId, decision, payloadHash, now = new Date() }) {
  if (!["approve","reject"].includes(decision)) throw new Error("Decision must be approve or reject.");
  const client = await pool.connect(); let tx = false;
  try {
    await client.query("BEGIN"); tx = true;
    const found = await client.query("SELECT * FROM dba_agent_approvals WHERE id=$1 FOR UPDATE", [approvalId]);
    if (!found.rowCount) throw new Error("Approval request was not found.");
    const row = found.rows[0];
    if (row.status !== "pending") throw new Error("Approval request is not pending.");
    if (new Date(row.expires_at).getTime() <= now.getTime()) {
      await client.query("UPDATE dba_agent_approvals SET status='expired' WHERE id=$1", [approvalId]);
      await client.query("COMMIT"); tx = false;
      throw new Error("Approval request has expired.");
    }
    if (row.requested_by === approverId) throw new Error("Requester cannot approve their own action.");
    if (payloadHash !== row.action_plan_sha256) throw new Error("Approval payload does not match the requested action.");
    await client.query(
      "INSERT INTO dba_agent_approval_decisions (approval_id,approver_id,decision,payload_sha256) VALUES ($1,$2,$3,$4)",
      [approvalId,approverId,decision,payloadHash]
    );
    if (decision === "reject") {
      await client.query("UPDATE dba_agent_approvals SET status='rejected',reviewed_by=$2,reviewed_at=$3 WHERE id=$1", [approvalId,approverId,now]);
    } else {
      const count = await client.query("SELECT count(DISTINCT approver_id)::int AS approved FROM dba_agent_approval_decisions WHERE approval_id=$1 AND decision='approve'", [approvalId]);
      const required = Number(row.action_plan?.requiredApprovers || (["high","critical"].includes(row.risk_level) ? 2 : 1));
      if (count.rows[0].approved >= required) {
        await client.query("UPDATE dba_agent_approvals SET status='approved',reviewed_by=$2,reviewed_at=$3 WHERE id=$1", [approvalId,approverId,now]);
      }
    }
    const updated = await client.query(
      `SELECT a.*, COALESCE(jsonb_agg(jsonb_build_object('approverId',d.approver_id,'decision',d.decision,'createdAt',d.created_at) ORDER BY d.created_at) FILTER (WHERE d.id IS NOT NULL),'[]'::jsonb) AS decisions
       FROM dba_agent_approvals a LEFT JOIN dba_agent_approval_decisions d ON d.approval_id=a.id
       WHERE a.id=$1 GROUP BY a.id`, [approvalId]
    );
    await client.query("COMMIT"); tx = false;
    return publicApproval(updated.rows[0]);
  } catch (error) {
    if (tx) { try { await client.query("ROLLBACK"); } catch {} }
    if (error.code === "23505") throw new Error("This approver has already decided on this request.");
    throw error;
  } finally { client.release(); }
}
export async function listDurableApprovals(pool, { limit = 50 } = {}) {
  const bounded = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50));
  const result = await pool.query(
    `SELECT a.*, COALESCE(jsonb_agg(jsonb_build_object('approverId',d.approver_id,'decision',d.decision,'createdAt',d.created_at) ORDER BY d.created_at) FILTER (WHERE d.id IS NOT NULL),'[]'::jsonb) AS decisions
     FROM dba_agent_approvals a LEFT JOIN dba_agent_approval_decisions d ON d.approval_id=a.id
     GROUP BY a.id ORDER BY a.created_at DESC LIMIT $1`, [bounded]
  );
  return result.rows.map(publicApproval);
}

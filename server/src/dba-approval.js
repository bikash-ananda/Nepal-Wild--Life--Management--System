import { createHash, randomUUID } from "node:crypto";

export const approvedOperationCatalogue = Object.freeze({
  "dba.data_quality.scan": { risk: "low", mutation: false, secondApprover: false },
  "dba.health.snapshot": { risk: "low", mutation: false, secondApprover: false },
  "dba.backup.verify": { risk: "low", mutation: false, secondApprover: false },
  "dba.backup.restore_drill": { risk: "high", mutation: true, secondApprover: true },
  "dba.migration.apply": { risk: "critical", mutation: true, secondApprover: true },
  "dba.record.repair": { risk: "high", mutation: true, secondApprover: true },
});

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}
const digest = value => createHash("sha256").update(canonical(value)).digest("hex");

export function createApprovalRequest({ operation, target, parameters = {}, requestedBy, now = new Date(), ttlMs = 15 * 60 * 1000 }) {
  const policy = approvedOperationCatalogue[operation];
  if (!policy) throw new Error("Operation is not in the reviewed approval catalogue.");
  if (typeof target !== "string" || !target.trim() || target.length > 200) throw new Error("A bounded target is required.");
  if (typeof requestedBy !== "string" || !requestedBy.trim() || requestedBy.length > 120) throw new Error("A requester identity is required.");
  if (!Number.isInteger(ttlMs) || ttlMs < 1000 || ttlMs > 60 * 60 * 1000) throw new Error("Approval expiry must be between 1 second and 1 hour.");
  const action = { operation, target: target.trim(), parameters, requestedBy: requestedBy.trim() };
  return Object.freeze({
    id: randomUUID(), ...action, risk: policy.risk, mutation: policy.mutation,
    requiredApprovers: policy.secondApprover ? 2 : 1,
    payloadHash: digest(action), createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(), status: "pending",
  });
}

export function recordApprovalDecision(request, { approver, decision, payloadHash, now = new Date() }) {
  if (!request || request.status !== "pending") throw new Error("Approval request is not pending.");
  if (Date.parse(request.expiresAt) <= now.getTime()) throw new Error("Approval request has expired.");
  if (payloadHash !== request.payloadHash) throw new Error("Approval payload does not match the requested action.");
  if (typeof approver !== "string" || !approver.trim() || approver.length > 120) throw new Error("Approver identity is required.");
  if (approver === request.requestedBy) throw new Error("Requester cannot approve their own action.");
  if (!["approve", "reject"].includes(decision)) throw new Error("Decision must be approve or reject.");
  const decisions = Array.isArray(request.decisions) ? request.decisions : [];
  if (decisions.some(item => item.approver === approver)) throw new Error("An approver may decide only once.");
  const next = [...decisions, { approver, decision, decidedAt: now.toISOString() }];
  if (decision === "reject") return { ...request, decisions: next, status: "rejected" };
  const uniqueApprovers = new Set(next.filter(item => item.decision === "approve").map(item => item.approver));
  return { ...request, decisions: next, status: uniqueApprovers.size >= request.requiredApprovers ? "approved" : "pending" };
}

export function assertApprovalExecutable(request, { operation, target, parameters = {}, now = new Date() }) {
  if (!request || request.status !== "approved") throw new Error("A fully approved request is required.");
  if (Date.parse(request.expiresAt) <= now.getTime()) throw new Error("Approval request has expired.");
  const action = { operation, target: String(target || "").trim(), parameters, requestedBy: request.requestedBy };
  if (digest(action) !== request.payloadHash) throw new Error("Approved action payload has changed.");
  return { approved: true, approvalId: request.id, operation: request.operation, target: request.target, payloadHash: request.payloadHash };
}

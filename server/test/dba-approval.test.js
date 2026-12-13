import test from "node:test";
import assert from "node:assert/strict";
import { createApprovalRequest, recordApprovalDecision, assertApprovalExecutable } from "../src/dba-approval.js";

const now = new Date("2026-12-12T12:00:00.000Z");
test("unknown operations and unsafe expiry are rejected", () => {
 assert.throws(() => createApprovalRequest({ operation: "sql.execute", target: "db", requestedBy: "admin", now }), /not in the reviewed/);
 assert.throws(() => createApprovalRequest({ operation: "dba.migration.apply", target: "db", requestedBy: "admin", now, ttlMs: 86400001 }), /expiry/);
});
test("requester cannot approve and high-risk action needs two distinct approvers", () => {
 const req=createApprovalRequest({operation:"dba.migration.apply",target:"staging",parameters:{migration:"0003"},requestedBy:"alice",now});
 assert.throws(()=>recordApprovalDecision(req,{approver:"alice",decision:"approve",payloadHash:req.payloadHash,now}),/cannot approve/);
 const one=recordApprovalDecision(req,{approver:"bob",decision:"approve",payloadHash:req.payloadHash,now});
 assert.equal(one.status,"pending");
 const two=recordApprovalDecision(one,{approver:"carol",decision:"approve",payloadHash:req.payloadHash,now});
 assert.equal(two.status,"approved");
});
test("payload tampering, duplicate approver and expiry are rejected", () => {
 const req=createApprovalRequest({operation:"dba.record.repair",target:"staging",parameters:{recordId:"r1"},requestedBy:"alice",now});
 const one=recordApprovalDecision(req,{approver:"bob",decision:"approve",payloadHash:req.payloadHash,now});
 assert.throws(()=>recordApprovalDecision(one,{approver:"bob",decision:"approve",payloadHash:req.payloadHash,now}),/only once/);
 assert.throws(()=>recordApprovalDecision(req,{approver:"bob",decision:"approve",payloadHash:"tampered",now}),/does not match/);
 assert.throws(()=>recordApprovalDecision(req,{approver:"bob",decision:"approve",payloadHash:req.payloadHash,now:new Date(now.getTime()+16*60*1000)}),/expired/);
});
test("execution assertion binds approval to exact action", () => {
 const req=createApprovalRequest({operation:"dba.backup.restore_drill",target:"isolated-test-db",parameters:{backupId:"b-123"},requestedBy:"alice",now});
 let approved=recordApprovalDecision(req,{approver:"bob",decision:"approve",payloadHash:req.payloadHash,now});
 approved=recordApprovalDecision(approved,{approver:"carol",decision:"approve",payloadHash:req.payloadHash,now});
 assert.equal(assertApprovalExecutable(approved,{operation:req.operation,target:req.target,parameters:req.parameters,now}).approved,true);
 assert.throws(()=>assertApprovalExecutable(approved,{operation:req.operation,target:req.target,parameters:{backupId:"different"},now}),/changed/);
});

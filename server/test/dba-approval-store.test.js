import test from "node:test";
import assert from "node:assert/strict";
import { createDurableApproval, decideDurableApproval } from "../src/dba-approval-store.js";

test("durable approval creation persists a hash-bound allowlisted plan", async () => {
  let saved;
  const pool={async connect(){return{async query(sql,params){if(String(sql).includes("INSERT INTO dba_agent_approvals")){saved={id:params[0],action_type:params[1],action_plan:JSON.parse(params[2]),action_plan_sha256:params[3],requested_by:params[4],status:"pending",risk_level:params[5],expires_at:params[6],created_at:new Date()};return{rows:[saved]};}return{rows:[]};},release(){}}}};
  const result=await createDurableApproval(pool,{operation:"dba.migration.apply",target:"staging",parameters:{migration:"0003"},requestedBy:"00000000-0000-4000-8000-000000000001"});
  assert.equal(result.status,"pending");assert.equal(result.risk,"critical");assert.equal(result.plan.requiredApprovers,2);assert.equal(saved.action_plan_sha256.length,64);
});
test("durable approval rejects an unreviewed operation before database access", async () => {
  let connected=false;const pool={async connect(){connected=true;throw Error("unexpected");}};
  await assert.rejects(()=>createDurableApproval(pool,{operation:"sql.execute",target:"db",requestedBy:"alice"}),/not in the reviewed/);
  assert.equal(connected,false);
});
test("decision requires exact payload and prevents requester self-approval", async () => {
  const request={id:"approval-1",requested_by:"requester",action_plan_sha256:"a".repeat(64),status:"pending",expires_at:new Date(Date.now()+60000),risk_level:"low",action_plan:{requiredApprovers:1}};
  const calls=[];const client={async query(sql,params){calls.push(String(sql));if(String(sql).includes("SELECT * FROM dba_agent_approvals"))return{rowCount:1,rows:[request]};if(String(sql).includes("SELECT a.*"))return{rows:[{...request,decisions:[{approverId:"reviewer",decision:"approve"}]}]};if(String(sql).includes("SELECT count"))return{rows:[{approved:1}]};return{rows:[]};},release(){}};
  const pool={async connect(){return client;}};
  await assert.rejects(()=>decideDurableApproval(pool,{approvalId:"approval-1",approverId:"requester",decision:"approve",payloadHash:request.action_plan_sha256}),/cannot approve/);
  await assert.rejects(()=>decideDurableApproval(pool,{approvalId:"approval-1",approverId:"reviewer",decision:"approve",payloadHash:"b".repeat(64)}),/does not match/);
});

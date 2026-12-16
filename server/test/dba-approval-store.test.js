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
test("decision delegates atomic policy enforcement to guarded database function", async () => {
  const request={id:"approval-1",requested_by:"requester",action_plan_sha256:"a".repeat(64),status:"approved",expires_at:new Date(Date.now()+60000),risk_level:"low",action_plan:{requiredApprovers:1},decisions:[{approverId:"reviewer",decision:"approve"}]};
  const calls=[];
  const client={async query(sql,params){calls.push({sql:String(sql),params});if(String(sql).includes("SELECT public.wlms_record_dba_approval_decision"))return{rows:[{status:"approved"}]};if(String(sql).includes("SELECT a.*"))return{rowCount:1,rows:[request]};return{rows:[]};},release(){}};
  const pool={async connect(){return client;}};
  const result=await decideDurableApproval(pool,{approvalId:"approval-1",approverId:"reviewer",decision:"approve",payloadHash:request.action_plan_sha256});
  assert.equal(result.status,"approved");
  assert.ok(calls.some(call=>call.sql.includes("wlms_record_dba_approval_decision")));
  assert.ok(!calls.some(call=>call.sql.includes("UPDATE dba_agent_approvals")||call.sql.includes("INSERT INTO dba_agent_approval_decisions")));
});
test("expired approval decision is persisted as expired before returning an error", async () => {
  const client={async query(sql){if(String(sql).includes("SELECT public.wlms_record_dba_approval_decision"))return{rows:[{status:"expired"}]};if(String(sql).includes("SELECT a.*"))return{rowCount:1,rows:[{id:"a1",status:"expired",action_plan:{},decisions:[]}]};return{rows:[]};},release(){}};
  const pool={async connect(){return client;}};
  await assert.rejects(()=>decideDurableApproval(pool,{approvalId:"a1",approverId:"reviewer",decision:"approve",payloadHash:"a".repeat(64)}),/expired/);
});

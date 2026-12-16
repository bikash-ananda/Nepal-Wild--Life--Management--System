import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_REGISTRY } from "./agents.js";
import { createAgentTaskService } from "./agent-orchestration.js";

function fakePool() {
  const state=new Map();
  const client={
    query:async(sql,args=[])=>{
      if(sql.includes("SELECT role,site_ids,status FROM app_users"))return{rowCount:1,rows:[{role:"admin",site_ids:[],status:"active"}]};
      if(sql.includes("SELECT id FROM app_records WHERE entity='Site'"))return{rowCount:1,rows:[{id:args[0]}]};
      if(sql.includes("SELECT * FROM agent_tasks WHERE requester_type"))return{rowCount:0,rows:[]};
      if(sql.includes("INSERT INTO agent_tasks")){const row={id:args[0],correlation_id:args[1],requested_capability:args[2],assigned_agent_id:args[3],status:"queued",deadline:args[13],site_id:args[6],purpose:args[7],language:args[8]};state.set(row.id,row);return{rowCount:1,rows:[row]};}
      if(sql.includes("SELECT * FROM agent_tasks WHERE id=")){const row=state.get(args[0]);return{rowCount:row?1:0,rows:row?[row]:[]};}
      if(sql.includes("UPDATE agent_tasks")){const row=state.get(args[0]);row.status=args[1];row.result=args[2]?JSON.parse(args[2]):row.result;return{rowCount:1,rows:[row]};}
      if(sql.includes("SELECT event_type"))return{rowCount:0,rows:[]};
      return{rowCount:1,rows:[]};
    },
    release(){}
  };
  return {connect:async()=>client,query:client.query};
}
const deadline=()=>new Date(Date.now()+300000).toISOString();
const user={type:"user",id:"00000000-0000-4000-8000-000000000001"};
test("registry capability allowlist rejects unregistered agent capability",async()=>{
 const service=createAgentTaskService(fakePool());
 await assert.rejects(()=>service.createTask({assignedAgentId:"orchestrator",capability:"device:control",deadline:deadline(),idempotencyKey:"abcdefgh",payload:{}},user),/not registered or allowed/);
});
test("task creation requires server-authenticated requester identity",async()=>{
 const service=createAgentTaskService(fakePool());
 await assert.rejects(()=>service.createTask({assignedAgentId:"orchestrator",capability:"task_routing",deadline:deadline(),idempotencyKey:"abcdefgh"},{type:"user"}),/identity is required/);
});
test("wildlife recognition claims remain unverified after adapter execution",async()=>{
 const service=createAgentTaskService(fakePool(),{adapters:{"wildlife-recognition":async()=>({claims:[{value:"macaque",confidence:0.98,verification:"verified"}]})}});
 const task=await service.createTask({assignedAgentId:"wildlife-recognition",capability:"image_analysis",deadline:deadline(),idempotencyKey:"wildlife-1234",payload:{}},user);
 const result=await service.execute(task.id);
 assert.equal(result.status,"succeeded");
 assert.equal(result.result.claims[0].verification,"unverified");
});
test("all registered agents have unique IDs and explicit capabilities",()=>{
 const ids=AGENT_REGISTRY.map(x=>x.id);
 assert.equal(new Set(ids).size,ids.length);
 assert.ok(AGENT_REGISTRY.every(x=>Array.isArray(x.capabilities)&&x.capabilities.length));
});

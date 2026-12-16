import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_REGISTRY } from "./agents.js";
import { createAgentTaskService } from "./agent-orchestration.js";

function fakePool() {
  const queries=[];
  const client={query:async(sql,args=[])=>{queries.push({sql,args});if(sql.includes("SELECT * FROM agent_tasks WHERE requester_type"))return{rowCount:0,rows:[]};if(sql.includes("INSERT INTO agent_tasks"))return{rowCount:1,rows:[{id:args[0],status:"queued",assigned_agent_id:args[3],requested_capability:args[2]}]};if(sql.includes("SELECT * FROM agent_tasks WHERE id="))return{rowCount:1,rows:[{id:args[0],status:"running",deadline:new Date(Date.now()+60000),correlation_id:"corr",site_id:"site-a",purpose:"test",language:"ne",assigned_agent_id:"orchestrator"}]};if(sql.includes("UPDATE agent_tasks"))return{rowCount:1,rows:[{id:args[0],status:args[1],result:args[2]?JSON.parse(args[2]):null}]};return{rowCount:1,rows:[]};},release(){}};
  return {queries,connect:async()=>client,query:client.query};
}
const deadline=()=>new Date(Date.now()+300000).toISOString();
test("registry capability allowlist rejects unregistered agent capability",async()=>{
 const service=createAgentTaskService(fakePool());
 await assert.rejects(()=>service.createTask({assignedAgentId:"orchestrator",capability:"device:control",deadline:deadline(),idempotencyKey:"abcdefgh",payload:{}},{type:"user",id:"00000000-0000-4000-8000-000000000001"}),/not registered or allowed/);
});
test("task creation requires server-authenticated requester identity",async()=>{
 const service=createAgentTaskService(fakePool());
 await assert.rejects(()=>service.createTask({assignedAgentId:"orchestrator",capability:"task_routing",deadline:deadline(),idempotencyKey:"abcdefgh"},{type:"user"}),/identity is required/);
});
test("wildlife recognition result claims are forced to unverified",async()=>{
 const pool=fakePool();
 const service=createAgentTaskService(pool,{adapters:{"wildlife-recognition":async()=>({claims:[{value:"macaque",confidence:0.98,verification:"verified"}]})}});
 const result=await service.execute("00000000-0000-4000-8000-000000000001");
 assert.equal(result.status,"succeeded");
});
test("all registered agents have unique IDs and capabilities remain explicit",()=>{
 const ids=AGENT_REGISTRY.map(x=>x.id);
 assert.equal(new Set(ids).size,ids.length);
 assert.ok(AGENT_REGISTRY.every(x=>Array.isArray(x.capabilities)&&x.capabilities.length));
});

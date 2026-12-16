import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_REGISTRY } from "./agents.js";
import { createAgentTaskService } from "./agent-orchestration.js";

function fakePool({ role = "admin", siteIds = [] } = {}) {
  const state=new Map();
  const client={
    query:async(sql,args=[])=>{
      if(sql.includes("SELECT role,site_ids,status FROM app_users"))return{rowCount:1,rows:[{role,site_ids:siteIds,status:"active"}]};
      if(sql.includes("SELECT id,data->>'site_id' AS site_id FROM app_records"))return{rowCount:1,rows:[{site_id:"site-a"}]};
      if(sql.includes("SELECT id FROM app_records WHERE entity='Site'"))return{rowCount:1,rows:[{id:args[0]}]};
      if(sql.includes("SELECT * FROM agent_tasks WHERE requester_type"))return{rowCount:0,rows:[]};
      if(sql.includes("INSERT INTO agent_tasks")){const row={id:args[0],correlation_id:args[1],parent_task_id:args[2]||null,requested_capability:args[2]&&typeof args[2]==="string"?args[2]:"",assigned_agent_id:args[3],requester_id:args[5]||null,status:"queued",deadline:args[14]||args[13],site_id:args[6],purpose:args[7],language:args[8],input_refs:JSON.parse(args[9]||"[]"),permission_context:JSON.parse(args[10]||"[]")};if(args.length===14){row.parent_task_id=args[2];row.requested_capability=args[3];row.assigned_agent_id=args[4];row.input_refs=JSON.parse(args[9]||"[]");row.permission_context=JSON.parse(args[10]||"[]");}state.set(row.id,row);return{rowCount:1,rows:[row]};}
      if(sql.includes("SELECT id,site_id,status FROM agent_tasks")){const rows=[...state.values()].filter(x=>x.status==="waiting_human"&&JSON.stringify(x.input_refs||[]).includes(JSON.parse(args[0])[0].id));return{rowCount:rows.length,rows};}
      if(sql.includes("SELECT * FROM agent_tasks WHERE id=")){const row=state.get(args[0]);return{rowCount:row?1:0,rows:row?[row]:[]};}
      if(sql.includes("UPDATE agent_tasks SET status='succeeded'")){const row=state.get(args[0]);row.status="succeeded";row.result=JSON.parse(args[1]);return{rowCount:1,rows:[row]};}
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

test("client cannot assign a task to a site outside the server-derived account scope",async()=>{
 const service=createAgentTaskService(fakePool({role:"field_officer",siteIds:["site-a"]}));
 await assert.rejects(()=>service.createTask({assignedAgentId:"database-management",capability:"dba_intent_dispatch",siteId:"site-b",deadline:deadline(),idempotencyKey:"site-scope-123",payload:{message:"database health"}},user),/outside the task site scope|outside the authenticated user's assigned sites/);
});
test("DBA agent cannot delegate outside its server-authorized handoff allowlist",async()=>{
 const service=createAgentTaskService(fakePool());
 const parent=await service.createTask({assignedAgentId:"database-management",capability:"dba_intent_dispatch",deadline:deadline(),idempotencyKey:"dba-parent-123",payload:{message:"database health"}},user);
 await service.transition(parent.id,"assigned",{type:"executor",id:null});
 await service.transition(parent.id,"running",{type:"executor",id:null});
 await assert.rejects(()=>service.handoff(parent.id,{assignedAgentId:"wildlife-recognition",capability:"image_analysis",deadline:deadline(),idempotencyKey:"bad-handoff-123",payload:{}},{type:"agent",id:"database-management"}),/not authorized/);
});
test("human verification completes only the linked waiting task and records outbox metadata",async()=>{
 const service=createAgentTaskService(fakePool(),{adapters:{"wildlife-recognition":async()=>({requiresHumanReview:true,claims:[{value:"macaque",verification:"verified"}]})}});
 const task=await service.createTask({assignedAgentId:"wildlife-recognition",capability:"image_analysis",inputRefs:[{type:"verification_sample",id:"sample-123"}],deadline:deadline(),idempotencyKey:"review-task-123",payload:{}},user);
 const waiting=await service.execute(task.id);
 assert.equal(waiting.status,"waiting_human");
 const sync=await service.recordHumanReviewOutcome({sampleId:"sample-123",reviewerId:user.id,verifiedLabel:"Rhesus macaque",outbox:{configured:true,queued:2,eligible:2}});
 assert.equal(sync.updated,1);
 const completed=await service.getTask(task.id);
 assert.equal(completed.status,"succeeded");
 assert.equal(completed.result.verification,"human_verified");
 assert.equal(completed.result.notificationOutbox.queued,2);
});

test("multi-site users must choose one assigned site instead of creating a global task",async()=>{
 const service=createAgentTaskService(fakePool({role:"field_officer",siteIds:["site-a","site-b"]}));
 await assert.rejects(()=>service.createTask({assignedAgentId:"database-management",capability:"dba_intent_dispatch",deadline:deadline(),idempotencyKey:"multi-site-123",payload:{message:"database health"}},user),/Choose one of the authenticated user's assigned sites/);
});

test("DBA roadmap work is persisted as a child task executed by Project Director capability",async()=>{
 const service=createAgentTaskService(fakePool(),{adapters:{
  "database-management":async()=>({handoff:{assignedAgentId:"orchestrator",capability:"project_roadmap",payload:{},inputRefs:[]}}),
  orchestrator:async()=>({mode:"evidence_gated_advisory",summary:{verified:0}}),
 }});
 const parent=await service.createTask({assignedAgentId:"database-management",capability:"dba_intent_dispatch",deadline:deadline(),idempotencyKey:"dba-roadmap-123",payload:{message:"show project roadmap"}},user);
 const result=await service.execute(parent.id);
 assert.equal(result.status,"succeeded");
 assert.equal(result.result.delegatedStatus,"succeeded");
 assert.equal(result.result.handoff.agentId,"orchestrator");
});

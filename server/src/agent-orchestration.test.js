import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_REGISTRY } from "./agents.js";
import { createAgentTaskService } from "./agent-orchestration.js";

function fakePool({ role = "admin", siteIds = [], lineageDepth = 1, targetSeen = false } = {}) {
  const state=new Map();
  const client={
    query:async(sql,args=[])=>{
      if(sql.includes("SELECT role,site_ids,status FROM app_users"))return{rowCount:1,rows:[{role,site_ids:siteIds,status:"active"}]};
      if(sql.includes("SELECT id,data->>'site_id' AS site_id FROM app_records"))return{rowCount:1,rows:[{site_id:"site-a"}]};
      if(sql.includes("SELECT id FROM app_records WHERE entity='Site'"))return{rowCount:1,rows:[{id:args[0]}]};
      if(sql.includes("SELECT * FROM agent_tasks WHERE requester_type"))return{rowCount:0,rows:[]};
      if(sql.includes("WITH RECURSIVE task_lineage"))return{rowCount:1,rows:[{depth:lineageDepth,target_seen:targetSeen}]};
      if(sql.includes("INSERT INTO agent_tasks")){const handoff=args.length===14;const row={id:args[0],correlation_id:args[1],parent_task_id:handoff?args[2]:null,requested_capability:handoff?args[3]:args[2],assigned_agent_id:handoff?args[4]:args[3],requester_id:handoff?null:args[5],status:"queued",attempts:0,result:null,error_code:null,deadline:handoff?args[13]:args[14],site_id:handoff?args[5]:args[6],purpose:handoff?args[6]:args[7],language:handoff?args[7]:args[8],input_refs:JSON.parse(args[handoff?8:9]||"[]"),permission_context:JSON.parse(args[handoff?9:10]||"[]")};state.set(row.id,row);return{rowCount:1,rows:[row]};}
      if(sql.includes("FROM agent_tasks t")&&sql.includes("VerificationSample")){const sampleId=args[0];const rows=[...state.values()].filter(x=>x.status==="waiting_human"&&x.assigned_agent_id==="wildlife-recognition"&&x.requested_capability==="detection_review"&&JSON.stringify(x.input_refs||[]).includes(sampleId)&&JSON.stringify(x.input_refs||[]).includes("observation-123"));return{rowCount:rows.length,rows};}
      if(sql.includes("SELECT * FROM agent_tasks WHERE id=")){const row=state.get(args[0]);return{rowCount:row?1:0,rows:row?[row]:[]};}
      if(sql.includes("UPDATE agent_tasks SET status='succeeded'")){const row=state.get(args[0]);row.status="succeeded";row.result=JSON.parse(args[1]);return{rowCount:1,rows:[row]};}
      if(sql.includes("UPDATE agent_tasks")){const row=state.get(args[0]);row.status=args[1];if(args[1]==="running")row.attempts=(row.attempts||0)+1;row.result=args[1]==="queued"?null:(args[2]?JSON.parse(args[2]):row.result);row.error_code=args[3]||null;return{rowCount:1,rows:[row]};}
      if(sql.includes("SELECT id,correlation_id,parent_task_id")){assert.match(sql,/status,attempts,created_at/);assert.doesNotMatch(sql,/,attempt,/);return{rowCount:0,rows:[]};}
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
test("unavailable mesh and communications adapters are blocked, not marked successful",async()=>{
 const cases=[
  {agent:"mesh-network",capability:"mesh_status",status:"mesh_transport_not_integrated"},
  {agent:"communications",capability:"delivery_status",status:"provider_not_connected"},
  {agent:"software-engineering",capability:"bug_analysis",status:"provider_not_connected"},
  {agent:"security-audit",capability:"secure_code_review",status:"security_agent_unconfigured"},
  {agent:"wildlife-recognition",capability:"detection_review",status:"model_inference_not_configured"},
  {agent:"wildlife-recognition",capability:"detection_review",status:"inference_pending"},
  {agent:"wildlife-recognition",capability:"detection_review",status:"inference_job_not_found"},
  {agent:"wildlife-recognition",capability:"detection_review",status:"verification_sample_reference_required"},
 ];
 for(const item of cases){
  const service=createAgentTaskService(fakePool(),{adapters:{[item.agent]:async()=>({status:item.status,sent:false})}});
  const task=await service.createTask({assignedAgentId:item.agent,capability:item.capability,deadline:deadline(),idempotencyKey:`unavailable-${item.agent}`,payload:{}},user);
  const result=await service.execute(task.id);
  assert.equal(result.status,"blocked");
  assert.equal(result.error_code,item.status);
  assert.equal(result.result.status,item.status);
 }
});
test("unconfigured DBA observer and approval credentials are blocked with a clear status",async()=>{
 for(const item of [
  {capability:"database_health",code:"observer_unconfigured"},
  {capability:"dba_approval_request",code:"dba_control_unconfigured"},
 ]){
  const service=createAgentTaskService(fakePool(),{adapters:{"database-management":async()=>{throw Object.assign(new Error("Required DBA integration is not configured."),{code:item.code});}}});
  const task=await service.createTask({assignedAgentId:"database-management",capability:item.capability,deadline:deadline(),idempotencyKey:`dba-unconfigured-${item.capability}`,payload:{}},user);
  const result=await service.execute(task.id);
  assert.equal(result.status,"blocked");
  assert.equal(result.error_code,item.code);
  assert.equal(result.result.status,item.code);
 }
});
test("agent task monitoring validates filters and returns bounded results",async()=>{
 const service=createAgentTaskService(fakePool());
 assert.deepEqual(await service.listTasks({limit:25}),[]);
 await assert.rejects(()=>service.listTasks({agentId:"not-an-agent"}),/Unknown agent filter/);
 await assert.rejects(()=>service.listTasks({status:"not-a-status"}),/Unknown task status filter/);
});
test("agent tasks count executions and allow only bounded operator retries",async()=>{
 const service=createAgentTaskService(fakePool(),{adapters:{communications:async()=>({status:"provider_not_connected",sent:false})}});
 const task=await service.createTask({assignedAgentId:"communications",capability:"delivery_status",deadline:deadline(),idempotencyKey:"retry-agent-123",payload:{}},user);
 let result=await service.execute(task.id);
 assert.equal(result.status,"blocked");
 assert.equal(Number(result.attempts),1);
 let queued=await service.retryTask(task.id,user);
 assert.equal(queued.status,"queued");
 assert.equal(queued.result,null);
 result=await service.execute(task.id);
 assert.equal(Number(result.attempts),2);
 queued=await service.retryTask(task.id,user);
 assert.equal(queued.status,"queued");
 result=await service.execute(task.id);
 assert.equal(Number(result.attempts),3);
 await assert.rejects(()=>service.retryTask(task.id,user),/attempt limit/);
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
 const due=deadline();
 const parent=await service.createTask({assignedAgentId:"database-management",capability:"dba_intent_dispatch",deadline:due,idempotencyKey:"dba-parent-123",payload:{message:"database health"}},user);
 await service.transition(parent.id,"assigned",{type:"executor",id:null});
 await service.transition(parent.id,"running",{type:"executor",id:null});
 await assert.rejects(()=>service.handoff(parent.id,{assignedAgentId:"wildlife-recognition",capability:"image_analysis",deadline:due,idempotencyKey:"bad-handoff-123",payload:{}},{type:"agent",id:"database-management"}),/not authorized/);
});
test("human verification completes only the linked waiting task and records outbox metadata",async()=>{
 const service=createAgentTaskService(fakePool(),{adapters:{"wildlife-recognition":async()=>({requiresHumanReview:true,claims:[{value:"macaque",verification:"verified"}]})}});
 const task=await service.createTask({assignedAgentId:"wildlife-recognition",capability:"detection_review",inputRefs:[{type:"verification_sample",id:"sample-123"},{type:"observation",id:"observation-123"}],deadline:deadline(),idempotencyKey:"review-task-123",payload:{}},user);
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
  "database-management":async()=>({handoff:{assignedAgentId:"project-director",capability:"project_roadmap",payload:{},inputRefs:[]}}),
  "project-director":async()=>({mode:"evidence_gated_advisory",summary:{verified:0}}),
 }});
 const parent=await service.createTask({assignedAgentId:"database-management",capability:"dba_intent_dispatch",deadline:deadline(),idempotencyKey:"dba-roadmap-123",payload:{message:"show project roadmap"}},user);
 const result=await service.execute(parent.id);
 assert.equal(result.status,"succeeded");
 assert.equal(result.result.delegatedStatus,"succeeded");
 assert.equal(result.result.handoff.agentId,"project-director");
});

test("handoff cannot introduce a reference outside the parent's authorized reference set",async()=>{
 const service=createAgentTaskService(fakePool());
 const due=deadline();
 const parent=await service.createTask({assignedAgentId:"orchestrator",capability:"task_routing",inputRefs:[{type:"observation",id:"obs-authorized"}],deadline:due,idempotencyKey:"parent-ref-123",payload:{}},user);
 await service.transition(parent.id,"assigned",{type:"executor",id:null});
 await service.transition(parent.id,"running",{type:"executor",id:null});
 await assert.rejects(()=>service.handoff(parent.id,{assignedAgentId:"database-management",capability:"dba_intent_dispatch",inputRefs:[{type:"observation",id:"obs-other"}],deadline:due,idempotencyKey:"child-ref-123",payload:{}},{type:"agent",id:"orchestrator"}),/subset of the parent task/);
});
test("delegation rejects excessive depth and cycles",async()=>{
 const deep=createAgentTaskService(fakePool({lineageDepth:4}));
 const deepDue=deadline();
 const parent=await deep.createTask({assignedAgentId:"orchestrator",capability:"task_routing",deadline:deepDue,idempotencyKey:"deep-parent-123",payload:{}},user);
 await deep.transition(parent.id,"assigned",{type:"executor",id:null});
 await deep.transition(parent.id,"running",{type:"executor",id:null});
 await assert.rejects(()=>deep.handoff(parent.id,{assignedAgentId:"database-management",capability:"dba_intent_dispatch",deadline:deepDue,idempotencyKey:"deep-child-123",payload:{}},{type:"agent",id:"orchestrator"}),/Maximum agent delegation depth/);
 const cyclic=createAgentTaskService(fakePool({targetSeen:true}));
 const cycleDue=deadline();
 const cycleParent=await cyclic.createTask({assignedAgentId:"orchestrator",capability:"task_routing",deadline:cycleDue,idempotencyKey:"cycle-parent-123",payload:{}},user);
 await cyclic.transition(cycleParent.id,"assigned",{type:"executor",id:null});
 await cyclic.transition(cycleParent.id,"running",{type:"executor",id:null});
 await assert.rejects(()=>cyclic.handoff(cycleParent.id,{assignedAgentId:"database-management",capability:"dba_intent_dispatch",deadline:cycleDue,idempotencyKey:"cycle-child-123",payload:{}},{type:"agent",id:"orchestrator"}),/cycle detected/);
});
test("human review only completes detection-review tasks assigned to wildlife recognition",async()=>{
 const service=createAgentTaskService(fakePool());
 const refs=[{type:"verification_sample",id:"sample-123"},{type:"observation",id:"observation-123"}];
 const recognized=await service.createTask({assignedAgentId:"wildlife-recognition",capability:"detection_review",inputRefs:refs,deadline:deadline(),idempotencyKey:"recognized-review-123",payload:{}},user);
 const unrelated=await service.createTask({assignedAgentId:"database-management",capability:"dba_intent_dispatch",inputRefs:refs,deadline:deadline(),idempotencyKey:"unrelated-review-123",payload:{}},user);
 for(const task of [recognized,unrelated]){
  await service.transition(task.id,"assigned",{type:"executor",id:null});
  await service.transition(task.id,"running",{type:"executor",id:null});
  await service.transition(task.id,"waiting_human",{type:"executor",id:null});
 }
 const result=await service.recordHumanReviewOutcome({sampleId:"sample-123",reviewerId:user.id,verifiedLabel:"Rhesus macaque"});
 assert.equal(result.updated,1);
 assert.equal((await service.getTask(recognized.id)).status,"succeeded");
 assert.equal((await service.getTask(unrelated.id)).status,"waiting_human");
});

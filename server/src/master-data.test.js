import test from "node:test";
import assert from "node:assert/strict";
import { inspectMasterSpeciesCatalogue } from "./master-data.js";

function fakePool({ row = {}, failAt = "" } = {}) {
 const calls=[];
 const client={
  async query(sql) {
   calls.push(sql);
   if(failAt && sql===failAt) throw new Error("query failed");
   if(sql.includes("count(*)")) return {rows:[row]};
   return {rows:[]};
  },
  release(){calls.push("RELEASE");}
 };
 return {calls,pool:{async connect(){return client;}}};
}

test("catalogue governance returns aggregate-only counts in a read-only transaction",async()=>{
 const {calls,pool}=fakePool({row:{
  total_records:"12",missing_scientific_name:"2",missing_source:"3",
  missing_source_url:"4",not_human_verified:"5",taxonomic_groups:"6",
 }});
 const result=await inspectMasterSpeciesCatalogue(pool);
 assert.deepEqual(result.summary,{
  totalRecords:12,missingScientificName:2,missingSource:3,
  missingSourceUrl:4,notHumanVerified:5,taxonomicGroups:6,
 });
 assert.equal(result.mode,"read_only");
 assert.equal(result.recommendations.length,3);
 assert.ok(calls.includes("SET TRANSACTION READ ONLY"));
 assert.ok(calls.includes("COMMIT"));
 assert.equal(calls.at(-1),"RELEASE");
 assert.equal(JSON.stringify(result).includes("latitude"),false);
 assert.equal(JSON.stringify(result).includes("speciesId"),false);
});

test("catalogue governance does not invent findings for an empty catalogue",async()=>{
 const {pool}=fakePool();
 const result=await inspectMasterSpeciesCatalogue(pool);
 assert.equal(result.summary.totalRecords,0);
 assert.deepEqual(result.recommendations,[]);
});

test("catalogue governance rolls back on query failure and always releases connection",async()=>{
 const {calls,pool}=fakePool({failAt:"SET LOCAL statement_timeout='3s'"});
 await assert.rejects(()=>inspectMasterSpeciesCatalogue(pool),/query failed/);
 assert.ok(calls.includes("ROLLBACK"));
 assert.equal(calls.at(-1),"RELEASE");
});

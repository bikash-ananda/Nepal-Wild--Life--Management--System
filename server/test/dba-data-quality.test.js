import test from "node:test";
import assert from "node:assert/strict";
import { dataQualityRules, runDataQualityChecks } from "../src/dba-data-quality.js";
test("fixed catalogue covers species, GPS and duplicates", () => {
 const keys=dataQualityRules.map(x=>x.key);
 for(const key of ["wildlife_observation_missing_species","wildlife_observation_unresolved_species","coordinates_out_of_range","duplicate_observation_capture_id","duplicate_species_scientific_name"]) assert.ok(keys.includes(key));
 assert.ok(dataQualityRules.every(x=>x.sql.trimStart().toUpperCase().startsWith("SELECT")));
});
test("scan is read-only, bounded and releases connection",async()=>{
 const statements=[];let released=false;
 const client={async query(sql){statements.push(sql.trim());if(["BEGIN","SET TRANSACTION READ ONLY","COMMIT"].includes(sql.trim())||sql.startsWith("SET LOCAL"))return{rows:[]};return{rows:[{id:"a"},{id:"b"}]};},release(){released=true;}};
 const result=await runDataQualityChecks({async connect(){return client;}});
 assert.equal(result.rulesEvaluated,dataQualityRules.length);assert.equal(result.findings.length,dataQualityRules.length);
 assert.ok(statements.includes("SET TRANSACTION READ ONLY"));assert.ok(statements.includes("COMMIT"));assert.equal(released,true);
});
test("scan rolls back on query failure",async()=>{
 const statements=[];const client={async query(sql){statements.push(sql.trim());if(/FROM app_records/.test(sql))throw Error("permission denied");return{rows:[]};},release(){}};
 await assert.rejects(()=>runDataQualityChecks({async connect(){return client;}}),/permission denied/);assert.ok(statements.includes("ROLLBACK"));
});
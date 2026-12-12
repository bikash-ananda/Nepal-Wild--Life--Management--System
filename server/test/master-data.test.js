import test from "node:test";
import assert from "node:assert/strict";
import { searchMasterSpecies } from "../src/master-data.js";

test("master species search is parameterized, read-only and bounded",async()=>{
 const calls=[];let released=false;
 const client={async query(sql,params){calls.push({sql:String(sql),params});if(String(sql).includes("FROM app_records"))return{rows:[{id:"sp-1",scientific_name:"Macaca mulatta",common_name_en:"Rhesus macaque",common_name_np:"रिसस बाँदर",taxonomic_group:"primates",conservation_status:"",source:"DNPWC",source_url:"https://example.org",review_status:"verified"}]};return{rows:[]};},release(){released=true;}};
 const result=await searchMasterSpecies({async connect(){return client;}},"मकाक",{limit:99});
 assert.equal(result.count,1);assert.equal(result.results[0].scientificName,"Macaca mulatta");assert.equal(result.results[0].commonName.np,"रिसस बाँदर");
 const search=calls.find(x=>x.sql.includes("FROM app_records"));
 assert.equal(search.params[0],"%मकाक%");assert.equal(search.params[2],25);
 assert.ok(calls.some(x=>x.sql==="SET TRANSACTION READ ONLY"));assert.ok(calls.some(x=>x.sql==="COMMIT"));assert.equal(released,true);
});
test("invalid search is rejected before acquiring a connection",async()=>{
 let connected=false;await assert.rejects(()=>searchMasterSpecies({async connect(){connected=true;return{}}}," "),/search term/);assert.equal(connected,false);
});
test("query text is never interpolated into SQL",async()=>{
 const calls=[];const client={async query(sql,params){calls.push({sql:String(sql),params});return{rows:[]};},release(){}};
 await searchMasterSpecies({async connect(){return client;}},"x' OR true --");
 const search=calls.find(x=>x.sql.includes("FROM app_records"));
 assert.ok(!search.sql.includes("x' OR true"));assert.equal(search.params[0],"%x' OR true --%");
});

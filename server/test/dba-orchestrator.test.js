import test from "node:test";
import assert from "node:assert/strict";
import { classifyDbaIntent, dispatchDbaIntent } from "../src/dba-orchestrator.js";
test("classifies supported Nepali and English intents",()=>{assert.equal(classifyDbaIntent("डेटाबेस स्वास्थ्य जाँच").intent,"health");assert.equal(classifyDbaIntent("run data quality scan").intent,"data_quality");assert.equal(classifyDbaIntent("show project roadmap").intent,"roadmap");});
test("ambiguous and arbitrary SQL requests never dispatch",async()=>{let called=false;const result=await dispatchDbaIntent("DROP TABLE app_records",{health:async()=>{called=true;}});assert.equal(result.status,"needs_clarification");assert.equal(called,false);});
test("dispatch invokes only the selected allowlisted handler",async()=>{let calls=0;const result=await dispatchDbaIntent("डेटा गुणस्तर जाँच",{data_quality:async()=>{calls++;return{findings:2};}},"ne");assert.equal(calls,1);assert.equal(result.intent,"data_quality");assert.equal(result.result.findings,2);});
test("unsupported engine is reported without fallback",async()=>{const result=await dispatchDbaIntent("database health",{ },"en");assert.equal(result.status,"unavailable");});

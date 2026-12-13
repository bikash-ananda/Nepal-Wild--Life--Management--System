const intents = Object.freeze([
 { id:"data_lifecycle", patterns:[/data lifecycle/i,/storage usage/i,/retention/i,/orphan media/i,/अनावश्यक डेटा/i,/डेटा भण्डारण/i,/भण्डारण नीति/i,/पुराना डेटा/i], engine:"data_lifecycle" },
 { id:"data_quality", patterns:[/data quality/i,/quality check/i,/डेटा गुणस्तर/i,/डाटा गुणस्तर/i,/रेकर्ड जाँच/i], engine:"data_quality" },
 { id:"health", patterns:[/database health/i,/health check/i,/diagnostic/i,/database status/i,/डेटाबेस स्वास्थ्य/i,/डेटाबेस अवस्था/i,/सर्भर अवस्था/i], engine:"health" },
 { id:"master_data", patterns:[/master data/i,/master species/i,/species search/i,/taxonomy search/i,/catalogue status/i,/species catalogue/i,/taxonomy overview/i,/प्रजाति सूची/i,/प्रजाति खोज/i,/मास्टर डाटा/i], engine:"master_data" },
 { id:"roadmap", patterns:[/roadmap/i,/project plan/i,/next milestone/i,/परियोजना रोडम्याप/i,/अर्को चरण/i,/योजना देखाऊ/i], engine:"roadmap" },
]);
export function classifyDbaIntent(message) {
 if (typeof message !== "string" || !message.trim() || message.length > 1000) return { intent:"clarify", reason:"invalid_or_empty" };
 const matches=intents.filter(item=>item.patterns.some(pattern=>pattern.test(message)));
 if(matches.length!==1) return { intent:"clarify", reason:matches.length?"ambiguous":"unsupported", supported:["health","data_quality","data_lifecycle","master_data","roadmap"] };
 return { intent:matches[0].id, engine:matches[0].engine };
}
export async function dispatchDbaIntent(message, handlers, language="ne") {
 const selected=classifyDbaIntent(message);
 if(selected.intent==="clarify") return {
  status:"needs_clarification",intent:"clarify",supported:selected.supported,
  message:language==="en"?"I can check database health, run a read-only data-quality scan, search the Master Species catalogue, or show the project roadmap. Please specify one.":"म डेटाबेस स्वास्थ्य जाँच, पढ्ने-मात्र डेटा गुणस्तर परीक्षण, Master Species सूची खोज, वा परियोजना रोडम्याप देखाउन सक्छु। कृपया एउटा काम स्पष्ट गर्नुहोस्।",
 };
 const handler=handlers?.[selected.engine];
 if(typeof handler!=="function") return {status:"unavailable",intent:selected.intent,message:language==="en"?"That engine is not configured.":"यो इन्जिन अहिले कन्फिगर गरिएको छैन।"};
 const result=await handler(message);
 return {status:"completed",intent:selected.intent,engine:selected.engine,mode:"allowlisted_read_only",result,message:language==="en"?"Completed using the approved, bounded engine.":"स्वीकृत र सीमित इन्जिन प्रयोग गरेर कार्य सम्पन्न भयो।"};
}

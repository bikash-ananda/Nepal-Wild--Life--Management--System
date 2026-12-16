/**
 * Read-only connector to the WLMS Master Species catalogue.
 * The current source of truth is the Species entity in app_records; this adapter
 * deliberately returns taxonomy/provenance only, never sensitive report locations.
 */
const SEARCH_SQL = `
 SELECT id,
   COALESCE(NULLIF(data->>'scientific_name',''), NULLIF(data->>'scientificName','')) AS scientific_name,
   COALESCE(NULLIF(data->>'common_name',''), NULLIF(data->>'name',''), NULLIF(data->'commonName'->>'en','')) AS common_name_en,
   COALESCE(NULLIF(data->'commonName'->>'np',''), NULLIF(data->>'local_name_np',''), NULLIF(data->>'nepali_name','')) AS common_name_np,
   COALESCE(data->>'taxonomic_group', data->>'group', '') AS taxonomic_group,
   COALESCE(data->>'conservation_status', data->>'iucn_status', '') AS conservation_status,
   COALESCE(data->>'source', data->>'source_name', '') AS source,
   COALESCE(data->>'source_url', data->>'reference_url', '') AS source_url,
   COALESCE(data->>'review_status', data->>'status', 'unreviewed') AS review_status
 FROM app_records
 WHERE entity = 'Species'
   AND (
     COALESCE(data->>'scientific_name', data->>'scientificName', '') ILIKE $1
     OR COALESCE(data->>'common_name', data->>'name', data->'commonName'->>'en', '') ILIKE $1
     OR COALESCE(data->'commonName'->>'np', data->>'local_name_np', data->>'nepali_name', '') ILIKE $1
     OR COALESCE(data->>'synonyms','') ILIKE $1
   )
 ORDER BY
   CASE WHEN lower(COALESCE(data->>'scientific_name', data->>'scientificName','')) = lower($2) THEN 0 ELSE 1 END,
   lower(COALESCE(data->>'scientific_name', data->>'scientificName','')),
   id
 LIMIT $3
`;
function mapSpecies(row) {
 return {
  id:String(row.id),
  scientificName:row.scientific_name || "",
  commonName:{en:row.common_name_en || "",np:row.common_name_np || ""},
  taxonomicGroup:row.taxonomic_group || "",
  conservationStatus:row.conservation_status || "",
  provenance:{source:row.source || "",sourceUrl:row.source_url || ""},
  reviewStatus:row.review_status || "unreviewed",
 };
}
export async function searchMasterSpecies(pool, query, {limit=20}={}) {
 if(typeof query!=="string" || !query.trim() || query.trim().length>120) {
  throw Object.assign(new Error("A species search term of 1–120 characters is required."),{statusCode:400});
 }
 const safeLimit=Math.max(1,Math.min(25,Number.isInteger(limit)?limit:20));
 const client=await pool.connect();let tx=false;
 try {
  await client.query("BEGIN");tx=true;
  await client.query("SET TRANSACTION READ ONLY");
  await client.query("SET LOCAL statement_timeout='3s'");
  await client.query("SET LOCAL lock_timeout='1s'");
  const term=query.trim();
  const result=await client.query(SEARCH_SQL,[`%${term}%`,term,safeLimit]);
  await client.query("COMMIT");tx=false;
  return {source:"wlms_species_master",mode:"read_only",query:term,count:result.rows.length,results:result.rows.map(mapSpecies),limitations:["Only the current WLMS Species entity is connected; external government master registries are not yet synchronized.","Conservation status is shown only when present in the source record and is not assumed current.","Unreviewed or ambiguous matches require a human reviewer."]};
 } catch(error){if(tx){try{await client.query("ROLLBACK")}catch{}}throw error;}
 finally{client.release();}
}


const CATALOGUE_SUMMARY_SQL = `
 SELECT
   count(*)::bigint AS total_records,
   count(*) FILTER (WHERE NULLIF(btrim(COALESCE(data->>'scientific_name', data->>'scientificName', '')), '') IS NULL)::bigint AS missing_scientific_name,
   count(*) FILTER (WHERE NULLIF(btrim(COALESCE(data->>'source', data->>'source_name', '')), '') IS NULL)::bigint AS missing_source,
   count(*) FILTER (WHERE NULLIF(btrim(COALESCE(data->>'source_url', data->>'reference_url', '')), '') IS NULL)::bigint AS missing_source_url,
   count(*) FILTER (WHERE lower(COALESCE(data->>'review_status', data->>'status', 'unreviewed')) NOT IN ('verified', 'approved'))::bigint AS not_human_verified,
   count(DISTINCT NULLIF(btrim(COALESCE(data->>'taxonomic_group', data->>'group', '')), ''))::bigint AS taxonomic_groups
 FROM app_records
 WHERE entity = 'Species'
`;

function asCount(value) {
 const parsed=Number(value);
 return Number.isSafeInteger(parsed)&&parsed>=0?parsed:0;
}

/**
 * Aggregate-only, read-only catalogue governance overview.
 * Never returns species IDs, coordinates, media, credentials, or full records.
 */
export async function inspectMasterSpeciesCatalogue(pool) {
 const client=await pool.connect();let tx=false;
 try {
  await client.query("BEGIN");tx=true;
  await client.query("SET TRANSACTION READ ONLY");
  await client.query("SET LOCAL statement_timeout='3s'");
  await client.query("SET LOCAL lock_timeout='1s'");
  const result=await client.query(CATALOGUE_SUMMARY_SQL);
  const row=result.rows[0]||{};
  await client.query("COMMIT");tx=false;
  const summary={
   totalRecords:asCount(row.total_records),
   missingScientificName:asCount(row.missing_scientific_name),
   missingSource:asCount(row.missing_source),
   missingSourceUrl:asCount(row.missing_source_url),
   notHumanVerified:asCount(row.not_human_verified),
   taxonomicGroups:asCount(row.taxonomic_groups),
  };
  return {
   source:"wlms_species_master",engine:"master_data_governance",mode:"read_only",
   summary,
   recommendations:[
    ...(summary.missingScientificName?[{priority:"high",code:"scientific_name_missing",count:summary.missingScientificName,action:"Check authoritative taxonomy before proposing a correction."}]:[]),
    ...(summary.missingSource||summary.missingSourceUrl?[{priority:"medium",code:"provenance_incomplete",count:Math.max(summary.missingSource,summary.missingSourceUrl),action:"Attach source name, source URL, licence and retrieval date before external publication."}]:[]),
    ...(summary.notHumanVerified?[{priority:"high",code:"human_review_pending",count:summary.notHumanVerified,action:"Route records to an authorized taxonomy reviewer; do not publish as verified."}]:[]),
   ],
   limitations:[
    "This inspects only the current WLMS Species entity; no external government or global registry is synchronized.",
    "Counts are aggregate-only and are not persisted.",
    "The current schema does not yet guarantee licence and retrieval-date fields; these require a reviewed data-contract migration.",
    "No records are changed, merged, deleted, or published."
   ]
  };
 }catch(error){if(tx){try{await client.query("ROLLBACK")}catch{}}throw error;}
 finally{client.release();}
}

import { readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "./db.js";
import { geometryBounds } from "./location-data.js";

const [inputPath, source, version] = process.argv.slice(2);
if (!inputPath || !source || !version) {
  throw new Error("Usage: node src/import-ward-boundaries.js <ward-boundaries.geojson> <source-name> <version>");
}

const absolutePath = path.resolve(process.cwd(), inputPath);
const collection = JSON.parse(await readFile(absolutePath, "utf8"));
if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features)) {
  throw new Error("Input must be a GeoJSON FeatureCollection in WGS84 longitude/latitude (EPSG:4326).");
}
const features = collection.features.map((feature) => {
  const rawCode = feature?.properties?.ward_code ?? feature?.properties?.WARD_CODE ?? feature?.properties?.wardCode;
  const code = String(rawCode ?? "").trim().padStart(7, "0");
  const geometry = feature?.geometry;
  const bbox = geometryBounds(geometry);
  if (!/^\d{7}$/.test(code) || !bbox || !["Polygon", "MultiPolygon"].includes(geometry?.type)
    || bbox[0] < 79 || bbox[1] < 25 || bbox[2] > 89 || bbox[3] > 32) {
    throw new Error("Every feature needs a seven-digit ward_code and Polygon or MultiPolygon geometry.");
  }
  return { code, geometry, bbox };
});
const codes = new Set(features.map((feature) => feature.code));
if (codes.size !== features.length) throw new Error("The GeoJSON contains duplicate ward_code values.");
if (features.length !== 6743) {
  throw new Error(`Expected exactly 6,743 ward polygons; received ${features.length}. No data was changed.`);
}

const client = await pool.connect();
try {
  await client.query("BEGIN");
  const master = await client.query("SELECT code FROM wlms_wards ORDER BY code");
  const masterCodes = new Set(master.rows.map((row) => row.code));
  const missing = [...masterCodes].filter((code) => !codes.has(code));
  const unknown = [...codes].filter((code) => !masterCodes.has(code));
  if (missing.length || unknown.length) {
    throw new Error(`Ward code crosswalk mismatch: missing=${missing.length}, unknown=${unknown.length}. No data was changed.`);
  }
  for (let offset = 0; offset < features.length; offset += 100) {
    const batch = features.slice(offset, offset + 100);
    await client.query(
      `UPDATE wlms_wards AS w SET geometry_geojson = item.geometry,
         bbox = ARRAY[
           (item.bbox->>0)::double precision,(item.bbox->>1)::double precision,
           (item.bbox->>2)::double precision,(item.bbox->>3)::double precision
         ],
         boundary_source = $2,boundary_version = $3,boundary_updated_at = now()
       FROM jsonb_to_recordset($1::jsonb) AS item(code text,geometry jsonb,bbox jsonb)
       WHERE w.code = item.code`,
      [JSON.stringify(batch.map((item) => ({ code:item.code,geometry:item.geometry,bbox:item.bbox }))), source, version]
    );
  }
  await client.query("COMMIT");
  process.stdout.write(`Imported and matched all ${features.length} Nepal ward boundaries from ${source} (${version}).\n`);
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}

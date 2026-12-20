import { geometryBounds, pointInGeometry } from "./location-data.js";

const adminRoles = new Set(["admin", "super_admin", "researcher"]);

function fail(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function validCoordinates(latitudeValue, longitudeValue) {
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw fail(400, "Valid latitude and longitude are required.");
  }
  return { latitude, longitude };
}

async function findWard(pool, longitude, latitude) {
  const candidates = await pool.query(
    `SELECT w.code,w.local_level_code,w.ward_number,w.geometry_geojson,w.bbox,w.boundary_source,w.boundary_version,
            l.province_code,l.district_code,p.name_en AS province_en,p.name_ne AS province_ne,
            d.name_en AS district_en,d.name_ne AS district_ne,
            l.name_en AS local_level_en,l.name_ne AS local_level_ne
       FROM wlms_wards w
       JOIN wlms_local_levels l ON l.code=w.local_level_code
       JOIN wlms_provinces p ON p.code=l.province_code
       JOIN wlms_districts d ON d.code=l.district_code
      WHERE w.geometry_geojson IS NOT NULL
        AND $1 BETWEEN (w.bbox)[1] AND (w.bbox)[3]
        AND $2 BETWEEN (w.bbox)[2] AND (w.bbox)[4]`,
    [longitude, latitude]
  );
  const matches = candidates.rows.filter((row) => pointInGeometry(longitude, latitude, row.geometry_geojson));
  if (matches.length !== 1) {
    return {
      status: matches.length > 1 ? "ambiguous" : candidates.rowCount ? "outside_boundary" : "boundary_missing",
      match: null,
    };
  }
  const row = matches[0];
  return {
    status: "matched",
    match: {
      province_code: row.province_code, province: row.province_ne,
      district_code: row.district_code, district: row.district_ne,
      municipality_code: row.local_level_code, municipality: row.local_level_ne,
      ward_code: row.code, ward: String(row.ward_number),
      boundary_source: row.boundary_source, boundary_version: row.boundary_version,
      names: {
        province_en: row.province_en, province_ne: row.province_ne,
        district_en: row.district_en, district_ne: row.district_ne,
        municipality_en: row.local_level_en, municipality_ne: row.local_level_ne,
      },
    },
  };
}

export async function resolveLocation(pool, payload, { source = "gps", kind = "field_location", label = "" } = {}) {
  const coords = validCoordinates(payload.latitude, payload.longitude);
  const accuracy = payload.accuracy_m == null ? null : Number(payload.accuracy_m);
  if (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000)) {
    throw fail(400, "Location accuracy must be between 0 and 100000 meters.");
  }
  const result = await findWard(pool, coords.longitude, coords.latitude);
  const match = result.match;
  if (hasAdminCodes && !matched) {
    if ((districtCode && !provinceCode) || (municipalityCode && !districtCode) || (wardCode && !municipalityCode)
      || (provinceCode && !/^[1-7]$/.test(provinceCode))
      || (districtCode && !/^\d{3}$/.test(districtCode))
      || (municipalityCode && !/^\d{5}$/.test(municipalityCode))
      || (wardCode && !/^\d{7}$/.test(wardCode))) {
      throw fail(400, "Administrative codes must include their complete parent hierarchy and valid code formats.");
    }
    const hierarchy = await pool.query(
      `SELECT 1 FROM wlms_local_levels l
        JOIN wlms_districts d ON d.code=l.district_code
        WHERE ($1='' OR d.province_code=$1)
          AND ($2='' OR l.district_code=$2)
          AND ($3='' OR l.code=$3)
          AND ($4='' OR EXISTS (SELECT 1 FROM wlms_wards w WHERE w.code=$4 AND w.local_level_code=l.code))
        LIMIT 1`,
      [provinceCode,districtCode,municipalityCode,wardCode]
    );
    if (!hierarchy.rowCount) throw fail(400, "Selected administrative location codes do not match the master hierarchy.");
  }
  const inserted = await pool.query(
    `INSERT INTO wlms_locations
      (location_kind,label,latitude,longitude,accuracy_m,source,province_code,district_code,local_level_code,ward_code,ward_match_status,boundary_source)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
       CASE WHEN $10::text IS NULL THEN '' ELSE COALESCE((SELECT boundary_source FROM wlms_wards WHERE code=$10),'') END)
     RETURNING id`,
    [kind, String(label || "").slice(0, 250), coords.latitude, coords.longitude, accuracy, source,
      match?.province_code || null, match?.district_code || null, match?.municipality_code || null,
      match?.ward_code || null, match ? "matched" : result.status]
  );
  return { location_id: inserted.rows[0].id, ...coords, accuracy_m: accuracy, ward_match_status: result.status, ...match };
}

export async function linkRecordLocation(pool, entity, payload, currentLocationId = null) {
  if (payload.location_id) {
    const existing = await pool.query("SELECT id FROM wlms_locations WHERE id=$1", [payload.location_id]);
    if (!existing.rowCount) throw fail(400, "The selected location_id does not exist.");
    return existing.rows[0].id;
  }
  const hasCoordinates = payload.latitude !== undefined && payload.latitude !== null && payload.latitude !== ""
    && payload.longitude !== undefined && payload.longitude !== null && payload.longitude !== "";
  const hasAdminCodes = Boolean(payload.province_code || payload.district_code || payload.municipality_code || payload.ward_code);
  if (currentLocationId && !hasCoordinates && !hasAdminCodes && !payload.site_id) return currentLocationId;

  if (payload.site_id && entity !== "Site") {
    const site = await pool.query(
      "SELECT id,location_id FROM app_records WHERE entity='Site' AND (id=$1 OR data->>'id'=$1) LIMIT 1",
      [String(payload.site_id)]
    );
    if (site.rows[0]?.location_id) return site.rows[0].location_id;
    if (site.rows[0] && (hasCoordinates || hasAdminCodes)) {
      const siteLocationId = await linkRecordLocation(pool, "Site", {
        ...payload, site_id: undefined, location_id: undefined,
      });
      if (siteLocationId) {
        await pool.query("UPDATE app_records SET location_id=$2 WHERE entity='Site' AND id=$1 AND location_id IS NULL",
          [site.rows[0].id, siteLocationId]);
        return siteLocationId;
      }
    }
  }
  if (!hasCoordinates && !hasAdminCodes) return currentLocationId || null;

  let matched = null;
  let status = hasAdminCodes ? "manual" : "unmatched";
  let latitude = null;
  let longitude = null;
  if (hasCoordinates) {
    const coords = validCoordinates(payload.latitude, payload.longitude);
    latitude = coords.latitude;
    longitude = coords.longitude;
    const spatial = await findWard(pool, longitude, latitude);
    if (spatial.match) {
      matched = spatial.match;
      status = "matched";
    } else if (hasAdminCodes) {
      status = "manual";
    } else {
      status = spatial.status;
    }
  }
  const provinceCode = matched?.province_code || (hasAdminCodes ? String(payload.province_code || "") : "");
  const districtCode = matched?.district_code || (hasAdminCodes ? String(payload.district_code || "") : "");
  const municipalityCode = matched?.municipality_code || (hasAdminCodes ? String(payload.municipality_code || "") : "");
  const wardCode = matched?.ward_code || (hasAdminCodes ? String(payload.ward_code || "") : "");
  if (hasAdminCodes && !matched) {
    if ((districtCode && !provinceCode) || (municipalityCode && !districtCode) || (wardCode && !municipalityCode)
      || (provinceCode && !/^[1-7]$/.test(provinceCode))
      || (districtCode && !/^[0-9]{3}$/.test(districtCode))
      || (municipalityCode && !/^[0-9]{5}$/.test(municipalityCode))
      || (wardCode && !/^[0-9]{7}$/.test(wardCode))) {
      throw fail(400, "Administrative codes must include their complete parent hierarchy and valid code formats.");
    }
    const hierarchy = await pool.query(
      `SELECT 1 FROM wlms_local_levels l
        JOIN wlms_districts d ON d.code=l.district_code
        WHERE ($1='' OR d.province_code=$1)
          AND ($2='' OR l.district_code=$2)
          AND ($3='' OR l.code=$3)
          AND ($4='' OR EXISTS (SELECT 1 FROM wlms_wards w WHERE w.code=$4 AND w.local_level_code=l.code))
        LIMIT 1`,
      [provinceCode,districtCode,municipalityCode,wardCode]
    );
    if (!hierarchy.rowCount) throw fail(400, "Selected administrative location codes do not match the master hierarchy.");
  }

  if (hasCoordinates) {
    const prior = await pool.query(
      `SELECT id,province_code,district_code,local_level_code,ward_code
         FROM wlms_locations WHERE latitude=$1 AND longitude=$2
         ORDER BY created_at ASC LIMIT 1`,
      [latitude, longitude]
    );
    if (prior.rowCount) {
      const existing = prior.rows[0];
      const conflicts = (existing.province_code && provinceCode && existing.province_code !== provinceCode)
        || (existing.district_code && districtCode && existing.district_code !== districtCode)
        || (existing.local_level_code && municipalityCode && existing.local_level_code !== municipalityCode)
        || (existing.ward_code && wardCode && existing.ward_code !== wardCode);
      if (!conflicts) {
        await pool.query(
          `UPDATE wlms_locations SET
             province_code=COALESCE(province_code,NULLIF($2,'')),
             district_code=COALESCE(district_code,NULLIF($3,'')),
             local_level_code=COALESCE(local_level_code,NULLIF($4,'')),
             ward_code=COALESCE(ward_code,NULLIF($5,'')),
             ward_match_status=CASE WHEN $6='matched' THEN 'matched' ELSE ward_match_status END,
             boundary_source=CASE WHEN $7<>'' THEN $7 ELSE boundary_source END,
             boundary_version=CASE WHEN $8<>'' THEN $8 ELSE boundary_version END,
             updated_at=now()
           WHERE id=$1`,
          [existing.id,provinceCode,districtCode,municipalityCode,wardCode,status,matched?.boundary_source || '',matched?.boundary_version || '']
        );
        return existing.id;
      }
    }
  }

  const inserted = await pool.query(
    `INSERT INTO wlms_locations
      (location_kind,label,latitude,longitude,accuracy_m,source,province_code,district_code,local_level_code,ward_code,ward_match_status,boundary_source,boundary_version)
     VALUES($1,$2,$3,$4,$5,$6,NULLIF($7,''),NULLIF($8,''),NULLIF($9,''),NULLIF($10,''),$11,$12,$13)
     RETURNING id`,
    [entity === "Site" ? "site" : entity.toLowerCase(), String(payload.location_name || payload.name || payload.site_name || "").slice(0,250),
      latitude, longitude,
      payload.location_accuracy_m == null || payload.location_accuracy_m === "" ? null : Number(payload.location_accuracy_m),
      String(payload.location_source || (hasCoordinates ? "gps" : "manual")), provinceCode, districtCode,
      municipalityCode, wardCode, status, matched?.boundary_source || '', matched?.boundary_version || '']
  );
  return inserted.rows[0].id;
}

export async function backfillRecordLocationIds(pool) {
  const result = await pool.query(
    `SELECT entity,id,data,location_id FROM app_records
      WHERE location_id IS NULL
        AND (entity='Site' OR NULLIF(data->>'site_id','') IS NOT NULL
             OR (NULLIF(data->>'latitude','') IS NOT NULL AND NULLIF(data->>'longitude','') IS NOT NULL)
             OR NULLIF(data->>'ward_code','') IS NOT NULL)
      ORDER BY CASE WHEN entity='Site' THEN 0 ELSE 1 END, created_at ASC`
  );
  let linked = 0;
  for (const row of result.rows) {
    try {
      const locationId = await linkRecordLocation(pool, row.entity, row.data || {});
      if (!locationId) continue;
      await pool.query("UPDATE app_records SET location_id=$3 WHERE entity=$1 AND id=$2 AND location_id IS NULL",
        [row.entity, row.id, locationId]);
      linked += 1;
    } catch (error) {
      console.warn("Legacy location link skipped", row.entity, row.id, error.message);
    }
  }
  return linked;
}

export async function backfillAlertSubscriptionLocationIds(pool) {
  const result = await pool.query(
    `SELECT id,name,farm_latitude AS latitude,farm_longitude AS longitude,
            location_accuracy_m,location_source,province_code,district_code,
            municipality_code,ward_code,ward
       FROM alert_subscriptions WHERE location_id IS NULL ORDER BY created_at ASC`
  );
  let linked = 0;
  for (const row of result.rows) {
    try {
      const locationId = await linkRecordLocation(pool, "Farm", row);
      if (!locationId) continue;
      await pool.query("UPDATE alert_subscriptions SET location_id=$2 WHERE id=$1 AND location_id IS NULL",
        [row.id, locationId]);
      linked += 1;
    } catch (error) {
      console.warn("Legacy farm location link skipped", row.id, error.message);
    }
  }
  return linked;
}

export function registerLocationRoutes(app, pool, requireAuth, checkOrigin) {
  app.get("/api/locations/provinces", async () => {
    const result = await pool.query("SELECT code,name_en,name_ne FROM wlms_provinces ORDER BY code");
    return { provinces: result.rows };
  });
  app.get("/api/locations/districts", async (request) => {
    const province = String(request.query?.province_code || "");
    const result = await pool.query(
      "SELECT code,province_code,name_en,name_ne FROM wlms_districts WHERE ($1='' OR province_code=$1) ORDER BY code",
      [province]
    );
    return { districts: result.rows };
  });
  app.get("/api/locations/local-levels", async (request) => {
    const district = String(request.query?.district_code || "");
    const result = await pool.query(
      "SELECT code,province_code,district_code,name_en,name_ne,type_en,type_ne,ward_count FROM wlms_local_levels WHERE ($1='' OR district_code=$1) ORDER BY code",
      [district]
    );
    return { local_levels: result.rows };
  });
  app.get("/api/locations/wards", async (request) => {
    const localLevel = String(request.query?.municipality_code || "");
    if (!/^\d{5}$/.test(localLevel)) throw fail(400, "A five-digit municipality_code is required.");
    const result = await pool.query(
      "SELECT code,local_level_code,ward_number,geometry_geojson IS NOT NULL AS has_boundary FROM wlms_wards WHERE local_level_code=$1 ORDER BY ward_number",
      [localLevel]
    );
    return { wards: result.rows };
  });
  app.post("/api/locations/resolve", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
    const body = request.body || {};
    const coords = validCoordinates(body.latitude, body.longitude);
    const result = await findWard(pool, coords.longitude, coords.latitude);
    return { ...coords, ward_match_status: result.status, match: result.match };
  });
  app.get("/api/locations/:id", { preHandler: requireAuth }, async (request, reply) => {
    if (!adminRoles.has(request.user?.role)) return reply.code(403).send({ error: "Administrator or researcher access is required for precise location details." });
    const result = await pool.query("SELECT * FROM wlms_locations WHERE id=$1", [request.params.id]);
    return result.rowCount ? result.rows[0] : reply.code(404).send({ error: "Location not found." });
  });
  app.post("/api/admin/locations/wards/geometry-batch", { preHandler: requireAuth }, async (request, reply) => {
    if (!adminRoles.has(request.user?.role)) return reply.code(403).send({ error: "Administrator or researcher access is required." });
    if (!checkOrigin(request, reply)) return;
    const body = request.body || {};
    const features = body.features;
    const source = String(body.source || "").trim().slice(0, 250);
    const version = String(body.version || "").trim().slice(0, 100);
    if (!source || !version || !Array.isArray(features) || !features.length || features.length > 250) {
      return reply.code(400).send({ error: "Provide source, version and 1–250 GeoJSON ward features per batch." });
    }
    const prepared = features.map((feature) => {
      const code = String(feature?.properties?.ward_code || feature?.properties?.WARD_CODE || feature?.properties?.wardCode || "").trim();
      const geometry = feature?.geometry;
      const bbox = geometryBounds(geometry);
      if (!/^\d{7}$/.test(code) || !bbox || !["Polygon", "MultiPolygon"].includes(geometry?.type)
        || bbox[0] < 79 || bbox[1] < 25 || bbox[2] > 89 || bbox[3] > 32) {
        throw fail(400, "Each feature needs a valid seven-digit ward_code and Polygon or MultiPolygon geometry.");
      }
      return { code, geometry, bbox };
    });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const item of prepared) {
        const updated = await client.query(
          `UPDATE wlms_wards SET geometry_geojson=$2::jsonb,bbox=$3::double precision[],
             boundary_source=$4,boundary_version=$5,boundary_updated_at=now()
           WHERE code=$1`,
          [item.code, JSON.stringify(item.geometry), item.bbox, source, version]
        );
        if (!updated.rowCount) throw fail(400, `Ward code ${item.code} does not exist in the canonical master dataset.`);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await pool.query(
      "INSERT INTO audit_events(actor_id,action,entity,metadata) VALUES($1,$2,$3,$4::jsonb)",
      [request.user.id, "location.ward_geometry.import_batch", "WardBoundary",
        JSON.stringify({ source, version, imported_features: prepared.length })]
    );
    return { imported: prepared.length, source, version };
  });
  app.get("/api/admin/locations/validation", { preHandler: requireAuth }, async (request, reply) => {
    if (!adminRoles.has(request.user?.role)) return reply.code(403).send({ error: "Administrator or researcher access is required." });
    const [master, records, farms, hierarchy] = await Promise.all([
      pool.query(`SELECT
        (SELECT count(*)::int FROM wlms_provinces) AS provinces,
        (SELECT count(*)::int FROM wlms_districts) AS districts,
        (SELECT count(*)::int FROM wlms_local_levels) AS local_levels,
        (SELECT count(*)::int FROM wlms_wards) AS wards,
        (SELECT count(*)::int FROM wlms_wards WHERE geometry_geojson IS NOT NULL) AS wards_with_geometry`),
      pool.query(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE location_id IS NOT NULL)::int AS linked,
        count(*) FILTER (WHERE location_id IS NULL AND NULLIF(data->>'latitude','') IS NOT NULL
          AND NULLIF(data->>'longitude','') IS NOT NULL)::int AS gps_records_missing_location
        FROM app_records`),
      pool.query(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE location_id IS NOT NULL)::int AS linked
        FROM alert_subscriptions`),
      pool.query(`SELECT count(*)::int AS invalid_local_hierarchies
        FROM wlms_local_levels l JOIN wlms_districts d ON d.code=l.district_code
        WHERE l.province_code<>d.province_code OR left(l.code,1)<>l.province_code OR left(l.code,3)<>l.district_code`),
    ]);
    return { master: master.rows[0], records: records.rows[0], farms: farms.rows[0], hierarchy: hierarchy.rows[0] };
  });
  app.get("/api/admin/locations/geometry-status", { preHandler: requireAuth }, async (request, reply) => {
    if (!adminRoles.has(request.user?.role)) return reply.code(403).send({ error: "Administrator or researcher access is required." });
    const result = await pool.query(
      "SELECT count(*)::int AS total_wards,count(*) FILTER (WHERE geometry_geojson IS NOT NULL)::int AS wards_with_geometry,count(DISTINCT boundary_source) FILTER (WHERE geometry_geojson IS NOT NULL)::int AS sources FROM wlms_wards"
    );
    return result.rows[0];
  });
}

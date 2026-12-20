import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const masterPath = fileURLToPath(new URL("../../src/data/nepalAdministrativeLocations.master.json", import.meta.url));

export async function seedAdministrativeMaster(pool) {
  const raw = JSON.parse(await readFile(masterPath, "utf8"));
  const counts = {
    provinces: raw.provinces?.length || 0,
    districts: raw.districts?.length || 0,
    localLevels: raw.localLevels?.length || 0,
    wards: (raw.localLevels || []).reduce((sum, item) => sum + (item.wards?.length || 0), 0),
  };
  if (counts.provinces !== 7 || counts.districts !== 77 || counts.localLevels !== 753 || counts.wards !== 6743) {
    throw new Error("Nepal administrative master dataset failed its 7/77/753/6743 integrity check.");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const item of raw.provinces) {
      await client.query(
        `INSERT INTO wlms_provinces(code,name_en,name_ne) VALUES($1,$2,$3)
         ON CONFLICT(code) DO UPDATE SET name_en=EXCLUDED.name_en,name_ne=EXCLUDED.name_ne,updated_at=now()`,
        [item.code, item.nameEn || "", item.nameNe]
      );
    }
    for (const item of raw.districts) {
      await client.query(
        `INSERT INTO wlms_districts(code,province_code,name_en,name_ne) VALUES($1,$2,$3,$4)
         ON CONFLICT(code) DO UPDATE SET province_code=EXCLUDED.province_code,name_en=EXCLUDED.name_en,name_ne=EXCLUDED.name_ne,updated_at=now()`,
        [item.code, item.provinceCode, item.nameEn || "", item.nameNe]
      );
    }
    for (const item of raw.localLevels) {
      await client.query(
        `INSERT INTO wlms_local_levels(code,province_code,district_code,name_en,name_ne,type_en,type_ne,ward_count)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT(code) DO UPDATE SET province_code=EXCLUDED.province_code,district_code=EXCLUDED.district_code,
          name_en=EXCLUDED.name_en,name_ne=EXCLUDED.name_ne,type_en=EXCLUDED.type_en,type_ne=EXCLUDED.type_ne,
          ward_count=EXCLUDED.ward_count,updated_at=now()`,
        [item.code, item.provinceCode, item.districtCode, item.nameEn || "", item.nameNe, item.typeEn || "", item.typeNe || "", item.wardCount]
      );
      for (const ward of item.wards || []) {
        await client.query(
          `INSERT INTO wlms_wards(code,local_level_code,ward_number) VALUES($1,$2,$3)
           ON CONFLICT(code) DO UPDATE SET local_level_code=EXCLUDED.local_level_code,ward_number=EXCLUDED.ward_number`,
          [ward.code, item.code, ward.number]
        );
      }
    }
    await client.query("COMMIT");
    return counts;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function pointOnSegment(point, a, b, epsilon = 1e-10) {
  const cross = (point[1] - a[1]) * (b[0] - a[0]) - (point[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(cross) > epsilon) return false;
  const dot = (point[0] - a[0]) * (b[0] - a[0]) + (point[1] - a[1]) * (b[1] - a[1]);
  if (dot < -epsilon) return false;
  const length = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  return dot <= length + epsilon;
}

function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j];
    const b = ring[i];
    if (pointOnSegment(point, a, b)) return true;
    const intersects = ((b[1] > point[1]) !== (a[1] > point[1]))
      && (point[0] < ((a[0] - b[0]) * (point[1] - b[1])) / (a[1] - b[1]) + b[0]);
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygon(point, rings) {
  if (!Array.isArray(rings) || !rings.length || !pointInRing(point, rings[0])) return false;
  return !rings.slice(1).some((hole) => pointInRing(point, hole));
}

export function pointInGeometry(longitude, latitude, geometry) {
  if (!geometry || !Array.isArray(geometry.coordinates)) return false;
  const point = [Number(longitude), Number(latitude)];
  if (geometry.type === "Polygon") return pointInPolygon(point, geometry.coordinates);
  if (geometry.type === "MultiPolygon") return geometry.coordinates.some((polygon) => pointInPolygon(point, polygon));
  return false;
}

export function geometryBounds(geometry) {
  const points = [];
  const visit = (value) => {
    if (Array.isArray(value) && value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      points.push(value);
    } else if (Array.isArray(value)) value.forEach(visit);
  };
  visit(geometry?.coordinates);
  if (!points.length) return null;
  return [
    Math.min(...points.map((point) => point[0])),
    Math.min(...points.map((point) => point[1])),
    Math.max(...points.map((point) => point[0])),
    Math.max(...points.map((point) => point[1])),
  ];
}

export function isPointInBounds(longitude, latitude, bbox) {
  return Array.isArray(bbox) && bbox.length === 4
    && longitude >= bbox[0] && latitude >= bbox[1] && longitude <= bbox[2] && latitude <= bbox[3];
}

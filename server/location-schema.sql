CREATE TABLE IF NOT EXISTS wlms_provinces (
  code text PRIMARY KEY CHECK (code ~ '^[1-7]$'),
  name_en text NOT NULL DEFAULT '',
  name_ne text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wlms_districts (
  code text PRIMARY KEY CHECK (code ~ '^[1-7][0-9]{2}$'),
  province_code text NOT NULL REFERENCES wlms_provinces(code),
  name_en text NOT NULL DEFAULT '',
  name_ne text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wlms_districts_province_idx ON wlms_districts(province_code, code);
CREATE TABLE IF NOT EXISTS wlms_local_levels (
  code text PRIMARY KEY CHECK (code ~ '^[1-7][0-9]{4}$'),
  province_code text NOT NULL REFERENCES wlms_provinces(code),
  district_code text NOT NULL REFERENCES wlms_districts(code),
  name_en text NOT NULL DEFAULT '',
  name_ne text NOT NULL,
  type_en text NOT NULL DEFAULT '',
  type_ne text NOT NULL DEFAULT '',
  ward_count integer NOT NULL CHECK (ward_count > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (left(code, 1) = province_code),
  CHECK (left(code, 3) = district_code)
);
CREATE INDEX IF NOT EXISTS wlms_local_levels_district_idx ON wlms_local_levels(district_code, code);
CREATE TABLE IF NOT EXISTS wlms_wards (
  code text PRIMARY KEY CHECK (code ~ '^[1-7][0-9]{6}$'),
  local_level_code text NOT NULL REFERENCES wlms_local_levels(code),
  ward_number smallint NOT NULL CHECK (ward_number BETWEEN 1 AND 99),
  geometry_geojson jsonb,
  bbox double precision[],
  boundary_source text NOT NULL DEFAULT '',
  boundary_version text NOT NULL DEFAULT '',
  boundary_updated_at timestamptz,
  CHECK (left(code, 5) = local_level_code),
  CHECK (right(code, 2) = lpad(ward_number::text, 2, '0')),
  CHECK (bbox IS NULL OR cardinality(bbox) = 4)
);
CREATE INDEX IF NOT EXISTS wlms_wards_local_idx ON wlms_wards(local_level_code, ward_number);
CREATE INDEX IF NOT EXISTS wlms_wards_bbox_gin_idx ON wlms_wards USING gin(bbox);

CREATE TABLE IF NOT EXISTS wlms_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_kind text NOT NULL DEFAULT 'field_location',
  label text NOT NULL DEFAULT '',
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  source text NOT NULL DEFAULT 'manual',
  province_code text REFERENCES wlms_provinces(code),
  district_code text REFERENCES wlms_districts(code),
  local_level_code text REFERENCES wlms_local_levels(code),
  ward_code text REFERENCES wlms_wards(code),
  ward_match_status text NOT NULL DEFAULT 'unmatched'
    CHECK (ward_match_status IN ('matched', 'unmatched', 'boundary_missing', 'outside_boundary', 'ambiguous', 'manual')),
  boundary_source text NOT NULL DEFAULT '',
  boundary_version text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  CHECK (accuracy_m IS NULL OR accuracy_m BETWEEN 0 AND 100000),
  CHECK (ward_code IS NULL OR local_level_code IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS wlms_locations_admin_idx
  ON wlms_locations(province_code, district_code, local_level_code, ward_code);
CREATE INDEX IF NOT EXISTS wlms_locations_coords_idx ON wlms_locations(latitude, longitude);
ALTER TABLE app_records ADD COLUMN IF NOT EXISTS location_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'app_records_location_id_fkey'
  ) THEN
    ALTER TABLE app_records ADD CONSTRAINT app_records_location_id_fkey
      FOREIGN KEY (location_id) REFERENCES wlms_locations(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS app_records_location_idx ON app_records(location_id);
CREATE INDEX IF NOT EXISTS app_records_entity_location_idx ON app_records(entity, location_id);

ALTER TABLE alert_subscriptions ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES wlms_locations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS alert_subscriptions_location_idx ON alert_subscriptions(location_id);

ALTER TABLE wlms_locations ADD COLUMN IF NOT EXISTS boundary_version text NOT NULL DEFAULT '';

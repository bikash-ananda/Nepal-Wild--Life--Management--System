# WLMS Location Master and GIS

## Canonical administrative master

The API maintains normalized PostgreSQL tables:

- `wlms_provinces` — 7 provinces
- `wlms_districts` — 77 districts
- `wlms_local_levels` — 753 local levels
- `wlms_wards` — 6,743 wards

The rows are seeded idempotently from `server/data/nepalAdministrativeLocations.master.json` (kept byte-for-byte aligned with the frontend selector dataset at `src/data/nepalAdministrativeLocations.master.json`). Official codes are retained as strings to preserve leading zeroes. Names and hierarchy are never inferred from GPS coordinates.

## Shared physical location identity

`wlms_locations.id` is the canonical UUID for a physical site or a field observation location. `app_records.location_id` references it. Site records (including farms and camera-trap sites) establish a location; Camera/CCTV records and site-linked CameraEvent, DetectionEvent, HwcCase, Incident, Patrol and WildlifeObservation records reuse the Site location ID. A record without a Site may receive its own location ID from coordinates or selected administrative codes.

The original JSONB fields (latitude, longitude, accuracy, location name, administrative codes and source) remain in place for compatibility and provenance. The normalized location reference is additive; no old record or media asset is deleted.

## GIS boundary data

GPS ward assignment is a true point-in-polygon operation against imported GeoJSON Polygon/MultiPolygon boundaries in WGS84 (EPSG:4326). The service returns one of:

- `matched`: exactly one ward polygon contains/covers the point
- `ambiguous`: more than one polygon covers the point, commonly a shared boundary
- `outside_boundary`: polygons exist in the candidate area but none contains the point
- `boundary_missing`: no ward polygons have been imported for the candidate area

A reverse-geocoder label is not treated as a GIS match. Manual administrative selection is retained with `ward_match_status=manual`.

The importer requires exactly 6,743 unique ward codes matching the master table before it changes any geometry. It runs in one transaction and rolls back the entire import if any code is missing, duplicated or unknown.

### Import

Obtain the ward polygon dataset from the Survey Department / National Geoportal or another documented source whose ward codes can be crosswalked to the canonical seven-digit codes. Confirm its license, coordinate reference system, release date and source attribution before importing.

Place the extracted GeoJSON FeatureCollection on the API host or in the API container, then run:

```bash
cd /opt/wlms/server
node src/import-ward-boundaries.js /path/to/nepal-wards.geojson "Survey Department of Nepal / National Geoportal" "release-date-or-version"
```

The importer accepts feature properties named `ward_code`, `WARD_CODE` or `wardCode`. Geometry must be Polygon or MultiPolygon in WGS84 longitude/latitude order.

The API also exposes an authenticated batch import route for 1–250 features per request:
`POST /api/admin/locations/wards/geometry-batch`.

Check import coverage with:
`GET /api/admin/locations/geometry-status`.

## API

- `GET /api/locations/metadata` (master version and GIS coverage)
- `GET /api/locations/provinces`
- `GET /api/locations/districts?province_code=4`
- `GET /api/locations/local-levels?district_code=405`
- `GET /api/locations/wards?municipality_code=40504`
- `POST /api/locations/resolve` with `{ "latitude": 28.2, "longitude": 83.9 }`
- `GET /api/locations/:id` (authenticated)
- `GET /api/admin/locations/geometry-status` (admin/researcher)
- `POST /api/admin/locations/wards/geometry-batch` (admin/researcher)

## Migration and validation

The one-shot database migration creates the normalized tables and nullable `app_records.location_id` foreign key before the API starts. It seeds the canonical master and backfills existing Site records first, then links site-associated records to the Site location. Records with their own coordinates or administrative codes receive a location record. Invalid legacy rows are skipped and logged; their original JSONB data is left untouched and can be corrected later.

No destructive conversion or deletion is performed. Before production rollout, verify the migration against a current database dump and confirm row counts, location link counts, foreign-key integrity and geometry coverage. A successful schema migration alone does not mean ward polygons have been imported.

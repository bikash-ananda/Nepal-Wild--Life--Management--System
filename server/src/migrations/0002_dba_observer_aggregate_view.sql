-- Expose only aggregate coordinate-quality metrics to the DBA observer.
-- The view executes with its owner privileges; the observer cannot read app_records.
CREATE OR REPLACE VIEW public.dba_agent_coordinate_quality
WITH (security_barrier = true)
AS
WITH coordinates AS (
  SELECT
    entity,
    NULLIF(btrim(data->>'latitude'), '') AS latitude_text,
    NULLIF(btrim(data->>'longitude'), '') AS longitude_text
  FROM public.app_records
  WHERE data ? 'latitude' OR data ? 'longitude'
)
SELECT
  entity,
  count(*)::bigint AS coordinate_records,
  count(*) FILTER (
    WHERE (latitude_text IS NULL) <> (longitude_text IS NULL)
       OR CASE
            WHEN latitude_text ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN latitude_text::numeric NOT BETWEEN -90 AND 90
            ELSE latitude_text IS NOT NULL
          END
       OR CASE
            WHEN longitude_text ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN longitude_text::numeric NOT BETWEEN -180 AND 180
            ELSE longitude_text IS NOT NULL
          END
  )::bigint AS invalid_coordinate_records
FROM coordinates
GROUP BY entity;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wlms_dba_observer_ro') THEN
    EXECUTE 'CREATE ROLE wlms_dba_observer_ro NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS';
  END IF;
END
$$;

ALTER ROLE wlms_dba_observer_ro
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA public TO wlms_dba_observer_ro;
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO wlms_dba_observer_ro', current_database());
END
$$;

REVOKE ALL ON TABLE public.dba_agent_coordinate_quality FROM PUBLIC;
GRANT SELECT ON TABLE public.dba_agent_coordinate_quality TO wlms_dba_observer_ro;
REVOKE ALL ON TABLE public.app_records FROM wlms_dba_observer_ro;

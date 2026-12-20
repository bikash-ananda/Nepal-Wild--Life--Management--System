-- Run as the existing PostgreSQL owner after server/schema.sql has migrated.
-- Supply SPECIESNET_DB_PASSWORD in the process environment; never commit it.
\set ON_ERROR_STOP on
\getenv speciesnet_worker_password SPECIESNET_DB_PASSWORD

SELECT format(
  'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',
  'wlms_speciesnet_worker', :'speciesnet_worker_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wlms_speciesnet_worker')
\gexec

SELECT format(
  'ALTER ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',
  'wlms_speciesnet_worker', :'speciesnet_worker_password'
)
\gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), 'wlms_speciesnet_worker')
\gexec

GRANT USAGE ON SCHEMA public TO wlms_speciesnet_worker;
GRANT SELECT (id, storage_key) ON public.media_assets TO wlms_speciesnet_worker;
GRANT SELECT (
  id, capture_id, observation_id, verification_sample_id, media_asset_id,
  status, result, model_version, attempt_count, available_at,
  locked_until, last_error_code, created_at, updated_at
) ON public.wildlife_ai_jobs TO wlms_speciesnet_worker;
GRANT INSERT (
  capture_id, observation_id, verification_sample_id, media_asset_id
) ON public.wildlife_ai_jobs TO wlms_speciesnet_worker;
GRANT UPDATE (
  status, result, model_version, attempt_count, available_at,
  locked_until, last_error_code, updated_at
) ON public.wildlife_ai_jobs TO wlms_speciesnet_worker;
GRANT EXECUTE ON FUNCTION public.wlms_reconcile_speciesnet_jobs(integer, boolean)
  TO wlms_speciesnet_worker;

-- Deliberately no privileges on app_records, app_users, audit records,
-- notification tables, camera credentials, or human-review records.

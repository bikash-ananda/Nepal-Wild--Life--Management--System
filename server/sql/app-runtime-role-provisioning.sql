-- Run as the database owner after server/schema.sql has been applied.
-- This provisions a NOLOGIN privilege group only. Create the runtime LOGIN
-- separately with a generated secret kept out of source control.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wlms_app_runtime_rw') THEN
    CREATE ROLE wlms_app_runtime_rw NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

ALTER ROLE wlms_app_runtime_rw NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

SELECT format('GRANT CONNECT ON DATABASE %I TO wlms_app_runtime_rw', current_database())
\gexec
GRANT USAGE ON SCHEMA public TO wlms_app_runtime_rw;

-- Reconcile this group to the explicit allowlist below on every run.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM wlms_app_runtime_rw;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM wlms_app_runtime_rw;

GRANT SELECT, INSERT, UPDATE ON TABLE public.app_users TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.app_records TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, DELETE ON TABLE public.media_assets TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.camera_connections TO wlms_app_runtime_rw;
GRANT SELECT, INSERT ON TABLE public.camera_publish_credentials TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.camera_event_webhook_credentials TO wlms_app_runtime_rw;
GRANT SELECT, INSERT ON TABLE public.dolynk_camera_profiles TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, DELETE ON TABLE public.dolynk_ignored_devices TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, DELETE ON TABLE public.camera_owners TO wlms_app_runtime_rw;
GRANT SELECT, INSERT ON TABLE public.audit_events TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.public_notices TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.password_reset_tokens TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.email_verification_tokens TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, DELETE ON TABLE public.push_subscriptions TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.notification_deliveries TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, DELETE ON TABLE public.camera_control_tunnels TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.alert_subscriptions TO wlms_app_runtime_rw;
GRANT SELECT, UPDATE ON TABLE public.whatsapp_agent_settings TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.engineering_tasks TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.agent_tasks TO wlms_app_runtime_rw;
GRANT SELECT, INSERT ON TABLE public.agent_task_events TO wlms_app_runtime_rw;
GRANT INSERT ON TABLE public.agent_task_handoffs TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.wildlife_ai_jobs TO wlms_app_runtime_rw;
GRANT INSERT ON TABLE public.wildlife_ai_reviews TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.app_call_sessions TO wlms_app_runtime_rw;
GRANT SELECT ON TABLE public.wlms_provinces, public.wlms_districts, public.wlms_local_levels TO wlms_app_runtime_rw;
GRANT SELECT, UPDATE ON TABLE public.wlms_wards TO wlms_app_runtime_rw;
GRANT SELECT, INSERT, UPDATE ON TABLE public.wlms_locations TO wlms_app_runtime_rw;

-- Only the two agent event tables use generated integer IDs in API requests.
GRANT USAGE ON SEQUENCE public.agent_task_events_id_seq, public.agent_task_handoffs_id_seq
  TO wlms_app_runtime_rw;

-- Example only; execute separately using an out-of-band generated password:
-- CREATE ROLE wlms_app_runtime_login LOGIN INHERIT PASSWORD '<generated-secret>'
--   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- GRANT wlms_app_runtime_rw TO wlms_app_runtime_login;

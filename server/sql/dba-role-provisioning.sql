-- Run manually as the database owner after the additive schema is applied.
-- This provisions NOLOGIN privilege groups only; create separate LOGIN users
-- with generated secrets out-of-band, then GRANT the relevant group to each login.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='wlms_dba_observer_ro') THEN
    CREATE ROLE wlms_dba_observer_ro NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='wlms_dba_control_rw') THEN
    CREATE ROLE wlms_dba_control_rw NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;
ALTER ROLE wlms_dba_observer_ro NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE wlms_dba_control_rw NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
DO $$ BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO wlms_dba_observer_ro', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO wlms_dba_control_rw', current_database());
END $$;
GRANT USAGE ON SCHEMA public TO wlms_dba_observer_ro, wlms_dba_control_rw;
REVOKE ALL ON TABLE public.app_records FROM wlms_dba_observer_ro;
REVOKE ALL ON TABLE public.media_assets FROM wlms_dba_observer_ro;
REVOKE ALL ON TABLE public.audit_events FROM wlms_dba_observer_ro;
REVOKE ALL ON TABLE public.dba_agent_coordinate_quality FROM PUBLIC;
GRANT SELECT ON TABLE public.dba_agent_coordinate_quality TO wlms_dba_observer_ro;

REVOKE ALL ON TABLE public.dba_agent_approvals, public.dba_agent_approval_decisions, public.dba_agent_audit FROM PUBLIC;
REVOKE ALL ON TABLE public.dba_agent_approvals, public.dba_agent_approval_decisions, public.dba_agent_audit FROM wlms_dba_control_rw;
GRANT SELECT ON TABLE public.dba_agent_approvals, public.dba_agent_approval_decisions TO wlms_dba_control_rw;
-- New requests can only be inserted as pending (status/review fields use schema defaults).
GRANT INSERT (id, action_type, action_plan, action_plan_sha256, requested_by, risk_level, expires_at)
  ON TABLE public.dba_agent_approvals TO wlms_dba_control_rw;
-- Decisions and state transitions are handled atomically by the guarded function.
GRANT EXECUTE ON FUNCTION public.wlms_record_dba_approval_decision(uuid,uuid,text,text) TO wlms_dba_control_rw;

-- Example (run separately with a securely generated password, not a checked-in secret):
-- CREATE ROLE wlms_dba_observer_login LOGIN INHERIT PASSWORD '<generated-secret>';
-- GRANT wlms_dba_observer_ro TO wlms_dba_observer_login;
-- CREATE ROLE wlms_dba_control_login LOGIN INHERIT PASSWORD '<generated-secret>';
-- GRANT wlms_dba_control_rw TO wlms_dba_control_login;

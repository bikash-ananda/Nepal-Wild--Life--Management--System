-- Durable, append-only approval decisions. High-risk approvals require two distinct humans.
CREATE TABLE IF NOT EXISTS dba_agent_approval_decisions (
  id bigserial PRIMARY KEY,
  approval_id uuid NOT NULL REFERENCES dba_agent_approvals(id) ON DELETE RESTRICT,
  approver_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('approve', 'reject')),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (approval_id, approver_id)
);
CREATE INDEX IF NOT EXISTS dba_agent_approval_decisions_approval_idx
  ON dba_agent_approval_decisions (approval_id, created_at);

-- The API never receives broad DBA-control table access. A dedicated login inherits
-- only this narrow group; the migrator provisions its password out-of-band.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wlms_dba_control_rw') THEN
    EXECUTE 'CREATE ROLE wlms_dba_control_rw NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS';
  END IF;
END
$$;
ALTER ROLE wlms_dba_control_rw NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO wlms_dba_control_rw', current_database()); END $$;
GRANT USAGE ON SCHEMA public TO wlms_dba_control_rw;
REVOKE ALL ON TABLE dba_agent_approvals, dba_agent_approval_decisions FROM PUBLIC;
GRANT SELECT ON TABLE dba_agent_approvals TO wlms_dba_control_rw;
GRANT INSERT (id, action_type, action_plan, action_plan_sha256, requested_by, status, risk_level, expires_at) ON TABLE dba_agent_approvals TO wlms_dba_control_rw;
GRANT UPDATE (status, reviewed_by, reviewed_at) ON TABLE dba_agent_approvals TO wlms_dba_control_rw;
GRANT SELECT ON TABLE dba_agent_approval_decisions TO wlms_dba_control_rw;
GRANT INSERT (approval_id, approver_id, decision, payload_sha256) ON TABLE dba_agent_approval_decisions TO wlms_dba_control_rw;
GRANT USAGE, SELECT ON SEQUENCE dba_agent_approval_decisions_id_seq TO wlms_dba_control_rw;

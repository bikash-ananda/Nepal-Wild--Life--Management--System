-- Additive operational metadata only. No application records or permissions are changed.
CREATE TABLE IF NOT EXISTS dba_agent_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_type text NOT NULL CHECK (run_type IN ('scheduled_health', 'diagnostic', 'data_quality', 'capacity_review', 'manual')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled')),
  requested_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  started_at timestamptz,
  finished_at timestamptz,
  summary text NOT NULL DEFAULT '',
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at)
);
CREATE INDEX IF NOT EXISTS dba_agent_runs_status_created_idx
  ON dba_agent_runs (status, created_at DESC);

CREATE TABLE IF NOT EXISTS dba_agent_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES dba_agent_runs(id) ON DELETE RESTRICT,
  finding_key text NOT NULL,
  category text NOT NULL CHECK (category IN ('availability', 'performance', 'capacity', 'data_quality', 'security', 'backup', 'configuration')),
  severity text NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'in_review', 'resolved', 'false_positive')),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  recommendation text NOT NULL DEFAULT '',
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  UNIQUE (run_id, finding_key)
);
CREATE INDEX IF NOT EXISTS dba_agent_findings_status_severity_idx
  ON dba_agent_findings (status, severity, detected_at DESC);

CREATE TABLE IF NOT EXISTS dba_agent_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type text NOT NULL,
  action_plan jsonb NOT NULL,
  action_plan_sha256 text NOT NULL CHECK (action_plan_sha256 ~ '^[a-f0-9]{64}$'),
  requested_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'executed', 'failed', 'cancelled')),
  risk_level text NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  expires_at timestamptz NOT NULL,
  reviewed_at timestamptz,
  executed_at timestamptz,
  execution_result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reviewed_by IS NULL OR reviewed_at IS NOT NULL),
  CHECK (status <> 'approved' OR reviewed_by IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS dba_agent_approvals_pending_idx
  ON dba_agent_approvals (expires_at, created_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS dba_agent_audit (
  id bigserial PRIMARY KEY,
  run_id uuid REFERENCES dba_agent_runs(id) ON DELETE SET NULL,
  approval_id uuid REFERENCES dba_agent_approvals(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('system', 'agent', 'user', 'executor')),
  actor_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dba_agent_audit_created_idx
  ON dba_agent_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS dba_agent_audit_run_idx
  ON dba_agent_audit (run_id, created_at DESC);

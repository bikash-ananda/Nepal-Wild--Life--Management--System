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

-- Signed, short-lived snapshots let offline clients verify key status and freshness.
CREATE TABLE IF NOT EXISTS wlms_response_team_revocation_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL,
  snapshot_version integer NOT NULL CHECK (snapshot_version > 0),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  entries jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array'),
  signature bytea NOT NULL CHECK (octet_length(signature) = 64),
  issuer_fingerprint text NOT NULL CHECK (issuer_fingerprint ~ '^[a-f0-9]{64}$'),
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > issued_at),
  CHECK (expires_at <= issued_at + interval '24 hours'),
  UNIQUE (team_id, snapshot_version)
);
CREATE INDEX IF NOT EXISTS wlms_response_team_revocation_latest_idx
  ON wlms_response_team_revocation_snapshots (team_id, snapshot_version DESC);
CREATE INDEX IF NOT EXISTS wlms_response_team_revocation_expiry_idx
  ON wlms_response_team_revocation_snapshots (team_id, expires_at DESC);

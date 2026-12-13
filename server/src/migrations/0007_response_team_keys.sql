-- Response-team public-key registry. Private recipient keys remain on responder devices.
-- team_id reuses the existing Site identity in app_records; no parallel team directory.
CREATE TABLE IF NOT EXISTS wlms_response_team_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL,
  key_version integer NOT NULL CHECK (key_version > 0),
  hpke_public_key_spki bytea NOT NULL,
  hpke_fingerprint text NOT NULL CHECK (hpke_fingerprint ~ '^[a-f0-9]{64}$'),
  signing_public_key_spki bytea NOT NULL,
  signing_fingerprint text NOT NULL CHECK (signing_fingerprint ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'rotated', 'revoked')),
  created_by uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  UNIQUE (team_id, key_version),
  CHECK ((status = 'revoked' AND revoked_at IS NOT NULL) OR (status <> 'revoked' AND revoked_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS wlms_response_team_one_active_key_idx
  ON wlms_response_team_keys (team_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS wlms_response_team_key_history_idx
  ON wlms_response_team_keys (team_id, key_version DESC);

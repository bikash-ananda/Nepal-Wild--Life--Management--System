-- Revocable native device identities and single-use enrollment challenges.
-- Device ownership is bound to the existing WLMS account; teams/roles are always
-- resolved from server-side account data and are never accepted from the client.

CREATE TABLE IF NOT EXISTS wlms_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  public_key_spki bytea NOT NULL,
  key_fingerprint text NOT NULL CHECK (key_fingerprint ~ '^[a-f0-9]{64}$'),
  platform text NOT NULL CHECK (platform IN ('android', 'ios', 'other')),
  device_label text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  key_version integer NOT NULL DEFAULT 1 CHECK (key_version > 0),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'active' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS NOT NULL)),
  UNIQUE (user_id, key_fingerprint)
);
CREATE INDEX IF NOT EXISTS wlms_devices_user_status_idx
  ON wlms_devices (user_id, status, enrolled_at DESC);
CREATE INDEX IF NOT EXISTS wlms_devices_fingerprint_idx
  ON wlms_devices (key_fingerprint);

CREATE TABLE IF NOT EXISTS wlms_device_enrollment_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  key_fingerprint text NOT NULL CHECK (key_fingerprint ~ '^[a-f0-9]{64}$'),
  nonce_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wlms_device_challenges_pending_idx
  ON wlms_device_enrollment_challenges (user_id, expires_at)
  WHERE consumed_at IS NULL;

-- The app runtime may manage device records/challenges but cannot alter migration
-- history or DBA control tables. Existing runtime-role provisioning grants CRUD
-- to application tables and revokes DBA-only objects.

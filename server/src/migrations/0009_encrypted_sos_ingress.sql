-- Durable encrypted SOS ingress and human response acknowledgements.
-- The API stores ciphertext and authenticated routing metadata only; no SOS plaintext.
CREATE TABLE IF NOT EXISTS wlms_sos_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  device_id uuid NOT NULL REFERENCES wlms_devices(id) ON DELETE RESTRICT,
  team_id text NOT NULL,
  response_team_key_id uuid NOT NULL REFERENCES wlms_response_team_keys(id) ON DELETE RESTRICT,
  key_version integer NOT NULL CHECK (key_version > 0),
  protocol text NOT NULL CHECK (protocol = 'wlms-sos-envelope-v1'),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) BETWEEN 1 AND 16384),
  ciphertext_sha256 text NOT NULL CHECK (ciphertext_sha256 ~ '^[a-f0-9]{64}$'),
  sender_signature bytea NOT NULL CHECK (octet_length(sender_signature) = 64),
  occurred_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'server_accepted'
    CHECK (status IN ('server_accepted','human_acknowledged','expired')),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > occurred_at),
  CHECK (expires_at <= occurred_at + interval '24 hours')
);
CREATE INDEX IF NOT EXISTS wlms_sos_team_status_idx
  ON wlms_sos_events (team_id, status, accepted_at DESC);
CREATE INDEX IF NOT EXISTS wlms_sos_expiry_idx
  ON wlms_sos_events (expires_at) WHERE status <> 'expired';

CREATE TABLE IF NOT EXISTS wlms_sos_response_acknowledgements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES wlms_sos_events(event_id) ON DELETE RESTRICT,
  responder_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  response_status text NOT NULL CHECK (response_status IN ('received','responding','resolved')),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, responder_id)
);
CREATE INDEX IF NOT EXISTS wlms_sos_ack_event_idx
  ON wlms_sos_response_acknowledgements (event_id, created_at DESC);

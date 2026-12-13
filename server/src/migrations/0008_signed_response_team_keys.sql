-- Require offline-root issuer signatures for response-team key bundles.
-- Any unsigned provisional keys from the previous increment are disabled.
ALTER TABLE wlms_response_team_keys
  ADD COLUMN IF NOT EXISTS issuer_signature bytea,
  ADD COLUMN IF NOT EXISTS issuer_fingerprint text,
  ADD COLUMN IF NOT EXISTS issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

ALTER TABLE wlms_response_team_keys
  ADD CONSTRAINT wlms_response_team_issuer_signature_length_chk
    CHECK (issuer_signature IS NULL OR octet_length(issuer_signature) = 64),
  ADD CONSTRAINT wlms_response_team_issuer_fingerprint_chk
    CHECK (issuer_fingerprint IS NULL OR issuer_fingerprint ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT wlms_response_team_key_validity_chk
    CHECK (issued_at IS NULL OR expires_at IS NULL OR expires_at > issued_at);

UPDATE wlms_response_team_keys
SET status='revoked', revoked_at=COALESCE(revoked_at, now())
WHERE issuer_signature IS NULL AND status='active';

CREATE INDEX IF NOT EXISTS wlms_response_team_key_expiry_idx
  ON wlms_response_team_keys (team_id, expires_at);

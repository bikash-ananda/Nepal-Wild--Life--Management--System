-- Emergency communication foundation: consent, contacts, event outbox and delivery evidence.
-- This migration creates storage only. It does not enable external delivery or send messages.

CREATE TABLE IF NOT EXISTS emergency_communication_profiles (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  policy_version text NOT NULL,
  terms_accepted_at timestamptz NOT NULL,
  privacy_acknowledged_at timestamptz NOT NULL,
  emergency_policy_acknowledged_at timestamptz NOT NULL,
  preferred_language text NOT NULL DEFAULT 'ne' CHECK (preferred_language IN ('ne', 'en')),
  quiet_hours_enabled boolean NOT NULL DEFAULT false,
  quiet_hours_start time,
  quiet_hours_end time,
  accessibility_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  onboarding_completed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (quiet_hours_enabled = false AND quiet_hours_start IS NULL AND quiet_hours_end IS NULL)
    OR (quiet_hours_enabled = true AND quiet_hours_start IS NOT NULL AND quiet_hours_end IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS emergency_communication_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('in_app', 'push', 'audible', 'sms', 'whatsapp_message', 'voice_call')),
  consented boolean NOT NULL DEFAULT false,
  policy_version text NOT NULL,
  granted_at timestamptz,
  withdrawn_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, channel),
  CHECK ((consented = true AND granted_at IS NOT NULL AND withdrawn_at IS NULL)
      OR (consented = false AND withdrawn_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS emergency_communication_consents_user_idx
  ON emergency_communication_consents (user_id, consented);

CREATE TABLE IF NOT EXISTS emergency_communication_consent_history (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('in_app', 'push', 'audible', 'sms', 'whatsapp_message', 'voice_call')),
  consented boolean NOT NULL,
  policy_version text NOT NULL,
  actor_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emergency_communication_consent_history_user_idx
  ON emergency_communication_consent_history (user_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS emergency_communication_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  contact_type text NOT NULL CHECK (contact_type IN ('primary', 'alternative', 'emergency')),
  display_name text NOT NULL DEFAULT '',
  phone_e164 text NOT NULL,
  relationship text NOT NULL DEFAULT '',
  verification_status text NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified', 'pending', 'verified', 'revoked')),
  verified_at timestamptz,
  contact_consent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, phone_e164),
  CHECK ((verification_status = 'verified' AND verified_at IS NOT NULL)
      OR verification_status <> 'verified')
);
CREATE UNIQUE INDEX IF NOT EXISTS emergency_communication_one_primary_idx
  ON emergency_communication_contacts (user_id)
  WHERE contact_type = 'primary' AND verification_status <> 'revoked';

CREATE TABLE IF NOT EXISTS emergency_communication_verification_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid NOT NULL REFERENCES emergency_communication_contacts(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emergency_communication_challenges_expiry_idx
  ON emergency_communication_verification_challenges (expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS emergency_communication_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  event_type text NOT NULL,
  risk_level text NOT NULL CHECK (risk_level IN ('info', 'low', 'moderate', 'high', 'critical')),
  verification_status text NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified', 'human_review_pending', 'verified', 'rejected')),
  source_agent text NOT NULL DEFAULT 'system',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emergency_communication_events_created_idx
  ON emergency_communication_events (created_at DESC);

CREATE TABLE IF NOT EXISTS emergency_communication_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES emergency_communication_events(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  contact_id uuid REFERENCES emergency_communication_contacts(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('in_app', 'push', 'audible', 'sms', 'whatsapp_message', 'voice_call')),
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'sent', 'delivered', 'acknowledged', 'failed', 'cancelled', 'blocked_consent')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emergency_communication_outbox_ready_idx
  ON emergency_communication_outbox (next_attempt_at, created_at)
  WHERE status = 'queued';

CREATE TABLE IF NOT EXISTS emergency_communication_delivery_attempts (
  id bigserial PRIMARY KEY,
  outbox_id uuid NOT NULL REFERENCES emergency_communication_outbox(id) ON DELETE RESTRICT,
  channel text NOT NULL,
  provider text NOT NULL DEFAULT 'simulation',
  provider_reference text,
  status text NOT NULL CHECK (status IN ('attempted', 'accepted', 'delivered', 'failed', 'unknown')),
  error_code text,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS emergency_communication_attempts_outbox_idx
  ON emergency_communication_delivery_attempts (outbox_id, attempted_at DESC);

CREATE TABLE IF NOT EXISTS emergency_communication_acknowledgements (
  id bigserial PRIMARY KEY,
  outbox_id uuid NOT NULL REFERENCES emergency_communication_outbox(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  acknowledgement_type text NOT NULL CHECK (acknowledgement_type IN ('received', 'safe', 'need_help', 'incorrect')),
  response_channel text NOT NULL CHECK (response_channel IN ('in_app', 'push', 'sms', 'voice_call')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emergency_communication_ack_user_idx
  ON emergency_communication_acknowledgements (user_id, created_at DESC);

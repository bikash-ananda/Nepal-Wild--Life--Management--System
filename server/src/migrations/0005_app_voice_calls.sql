-- App-to-app WebRTC calling: explicit receive-call consent and durable call history.
ALTER TABLE emergency_communication_consents
  DROP CONSTRAINT IF EXISTS emergency_communication_consents_channel_check;
ALTER TABLE emergency_communication_consents
  ADD CONSTRAINT emergency_communication_consents_channel_check
  CHECK (channel IN ('in_app', 'push', 'audible', 'sms', 'whatsapp_message', 'voice_call', 'app_call'));

ALTER TABLE emergency_communication_consent_history
  DROP CONSTRAINT IF EXISTS emergency_communication_consent_history_channel_check;
ALTER TABLE emergency_communication_consent_history
  ADD CONSTRAINT emergency_communication_consent_history_channel_check
  CHECK (channel IN ('in_app', 'push', 'audible', 'sms', 'whatsapp_message', 'voice_call', 'app_call'));

CREATE TABLE IF NOT EXISTS app_voice_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  callee_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('ringing', 'accepted', 'rejected', 'missed', 'ended', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz,
  end_reason text,
  CHECK (caller_id <> callee_id),
  CHECK ((status = 'accepted' AND answered_at IS NOT NULL) OR status <> 'accepted' OR ended_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS app_voice_calls_caller_history_idx ON app_voice_calls (caller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS app_voice_calls_callee_history_idx ON app_voice_calls (callee_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS app_voice_calls_one_active_caller_idx
  ON app_voice_calls (caller_id) WHERE status IN ('ringing', 'accepted');
CREATE UNIQUE INDEX IF NOT EXISTS app_voice_calls_one_active_callee_idx
  ON app_voice_calls (callee_id) WHERE status IN ('ringing', 'accepted');

CREATE TABLE IF NOT EXISTS app_voice_call_events (
  id bigserial PRIMARY KEY,
  call_id uuid NOT NULL REFERENCES app_voice_calls(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('invited', 'accepted', 'rejected', 'missed', 'ended', 'failed')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_voice_call_events_call_idx ON app_voice_call_events (call_id, created_at);

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'user',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'disabled')),
  site_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  session_version integer NOT NULL DEFAULT 0,
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
-- Existing role values are intentionally preserved; auth.js maps legacy roles
-- to the public Super Admin, Researcher, Farmer, and User account types.
ALTER TABLE app_users ALTER COLUMN role SET DEFAULT 'user';

CREATE TABLE IF NOT EXISTS app_records (
  entity text NOT NULL,
  id text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  PRIMARY KEY (entity, id)
);
CREATE INDEX IF NOT EXISTS app_records_entity_created_idx ON app_records (entity, created_at DESC);
CREATE INDEX IF NOT EXISTS app_records_entity_site_idx
  ON app_records (entity, (data->>'site_id'));
CREATE INDEX IF NOT EXISTS app_records_entity_alert_recipient_idx
  ON app_records (entity, (data->>'recipient_user_id'), created_at DESC);
CREATE INDEX IF NOT EXISTS app_records_data_gin_idx ON app_records USING gin (data jsonb_path_ops);
CREATE UNIQUE INDEX IF NOT EXISTS wildlife_observation_capture_id_uniq
  ON app_records ((data->>'capture_id'))
  WHERE entity = 'WildlifeObservation' AND data ? 'capture_id';

CREATE TABLE IF NOT EXISTS media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key text NOT NULL UNIQUE,
  original_name text NOT NULL,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL,
  sha256 text NOT NULL,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  uploaded_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_assets_hash_idx ON media_assets (sha256);

CREATE TABLE IF NOT EXISTS camera_connections (
  camera_entity text NOT NULL DEFAULT 'Camera' CHECK (camera_entity = 'Camera'),
  camera_id text PRIMARY KEY,
  site_id text NOT NULL,
  path_name text NOT NULL UNIQUE,
  network_mode text NOT NULL CHECK (network_mode IN ('public_forward', 'vpn_routed')),
  network_label text NOT NULL DEFAULT '',
  protocol text NOT NULL CHECK (protocol IN ('rtsp', 'rtsps')),
  host text NOT NULL,
  port integer NOT NULL CHECK (port BETWEEN 1 AND 65535),
  stream_path text NOT NULL,
  username text NOT NULL DEFAULT '',
  password_ciphertext text NOT NULL,
  password_iv text NOT NULL,
  password_tag text NOT NULL,
  rtsp_transport text NOT NULL DEFAULT 'tcp' CHECK (rtsp_transport IN ('tcp', 'udp')),
  ptz_enabled boolean NOT NULL DEFAULT false,
  control_port integer NOT NULL DEFAULT 80 CHECK (control_port BETWEEN 1 AND 65535),
  event_listener_enabled boolean NOT NULL DEFAULT false,
  audio_enabled boolean NOT NULL DEFAULT false,
  siren_control_enabled boolean NOT NULL DEFAULT false,
  light_control_enabled boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  state text NOT NULL DEFAULT 'configured' CHECK (state IN ('configured', 'apply_failed', 'disabled')),
  last_test_status text NOT NULL DEFAULT 'never' CHECK (last_test_status IN ('never', 'passed', 'failed')),
  last_test_at timestamptz,
  last_applied_at timestamptz,
  last_error text NOT NULL DEFAULT '',
  configured_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (camera_entity, camera_id) REFERENCES app_records(entity, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS camera_connections_site_idx ON camera_connections (site_id, enabled);
ALTER TABLE camera_connections DROP CONSTRAINT IF EXISTS camera_connections_protocol_check;
ALTER TABLE camera_connections ADD CONSTRAINT camera_connections_protocol_check CHECK (protocol IN ('rtsp', 'rtsps', 'http', 'https'));
ALTER TABLE camera_connections ADD COLUMN IF NOT EXISTS ptz_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE camera_connections ADD COLUMN IF NOT EXISTS control_port integer NOT NULL DEFAULT 80;
ALTER TABLE camera_connections ADD COLUMN IF NOT EXISTS event_listener_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE camera_connections ADD COLUMN IF NOT EXISTS audio_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE camera_connections ADD COLUMN IF NOT EXISTS siren_control_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE camera_connections ADD COLUMN IF NOT EXISTS light_control_enabled boolean NOT NULL DEFAULT false;

-- One-time credentials for outbound camera publishing and camera Alarm Center webhooks.
-- Only SHA-256 hashes of high-entropy secrets are stored; credentials are returned once.
CREATE TABLE IF NOT EXISTS camera_publish_credentials (
  camera_entity text NOT NULL DEFAULT 'Camera' CHECK (camera_entity = 'Camera'),
  camera_id text PRIMARY KEY,
  path_name text NOT NULL UNIQUE,
  token_hash text NOT NULL,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (camera_entity, camera_id) REFERENCES app_records(entity, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS dolynk_camera_profiles (
  camera_id text PRIMARY KEY REFERENCES camera_publish_credentials(camera_id) ON DELETE CASCADE,
  device_id text NOT NULL,
  password_ciphertext text NOT NULL,
  password_iv text NOT NULL,
  password_tag text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS dolynk_camera_profiles_device_id_idx ON dolynk_camera_profiles(device_id);

-- Devices an administrator removed, so automatic discovery does not add them back.
CREATE TABLE IF NOT EXISTS dolynk_ignored_devices (
  device_id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS camera_owners (
  camera_entity text NOT NULL DEFAULT 'Camera' CHECK (camera_entity = 'Camera'),
  camera_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (camera_id, user_id),
  FOREIGN KEY (camera_entity, camera_id) REFERENCES app_records(entity, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS camera_owners_user_id_idx ON camera_owners(user_id);

CREATE TABLE IF NOT EXISTS camera_event_webhook_credentials (
  camera_entity text NOT NULL DEFAULT 'Camera' CHECK (camera_entity = 'Camera'),
  camera_id text PRIMARY KEY,
  token_hash text NOT NULL,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  FOREIGN KEY (camera_entity, camera_id) REFERENCES app_records(entity, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity text,
  record_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_events_created_idx ON audit_events (created_at DESC);

-- Public-facing notices are separate from field records. AI-generated notices
-- remain drafts until an administrator explicitly publishes them.
CREATE TABLE IF NOT EXISTS public_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_en text NOT NULL,
  title_np text NOT NULL,
  content_en text NOT NULL,
  content_np text NOT NULL,
  target_ward text NOT NULL DEFAULT '',
  target_municipality text NOT NULL DEFAULT '',
  priority smallint NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 4),
  source text NOT NULL CHECK (source IN ('manual', 'ai')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'expired')),
  evidence_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz NOT NULL,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  published_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS public_notices_active_idx ON public_notices (status, expires_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS hwc_case_submission_id_uniq
  ON app_records ((data->>'submission_id'))
  WHERE entity = 'HwcCase' AND data ? 'submission_id';

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_verification_tokens_user_idx
  ON email_verification_tokens (user_id, expires_at DESC)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id text NOT NULL,
  event_key text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  outcome jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rule_id, event_key)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth_secret text NOT NULL,
  user_agent text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL,
  subscription_id uuid REFERENCES push_subscriptions(id) ON DELETE SET NULL,
  user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  channel text NOT NULL DEFAULT 'web_push',
  status text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_key, subscription_id, channel)
);
ALTER TABLE notification_deliveries ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE notification_deliveries ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
ALTER TABLE notification_deliveries ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS notification_deliveries_created_idx ON notification_deliveries (created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS app_records_verified_alert_dedupe_idx
  ON app_records ((data->>'verification_sample_id'))
  WHERE entity = 'Alert' AND data ? 'verification_sample_id';

-- Control-only profile for cameras reached through the dh-fwd P2P bridge. Video still arrives
-- by RTMP publishing; this table only stores how the API reaches the camera's CGI port.
CREATE TABLE IF NOT EXISTS camera_control_tunnels (
  camera_entity text NOT NULL DEFAULT 'Camera' CHECK (camera_entity = 'Camera'),
  camera_id text PRIMARY KEY,
  bridge_port integer NOT NULL UNIQUE CHECK (bridge_port BETWEEN 1024 AND 65535),
  username text NOT NULL DEFAULT '',
  password_ciphertext text NOT NULL,
  password_iv text NOT NULL,
  password_tag text NOT NULL,
  ptz_enabled boolean NOT NULL DEFAULT false,
  siren_control_enabled boolean NOT NULL DEFAULT false,
  light_control_enabled boolean NOT NULL DEFAULT false,
  configured_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (camera_entity, camera_id) REFERENCES app_records(entity, id) ON DELETE CASCADE
);


-- Durable farmer alert subscriptions with explicit location and per-channel consent.
CREATE TABLE IF NOT EXISTS alert_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT '',
  phone text,
  email text,
  province text NOT NULL DEFAULT '',
  district text NOT NULL DEFAULT '',
  municipality text NOT NULL DEFAULT '',
  ward text NOT NULL DEFAULT '',
  province_code text NOT NULL DEFAULT '',
  district_code text NOT NULL DEFAULT '',
  municipality_code text NOT NULL DEFAULT '',
  ward_code text NOT NULL DEFAULT '',
  farm_latitude double precision NOT NULL CHECK (farm_latitude BETWEEN -90 AND 90),
  farm_longitude double precision NOT NULL CHECK (farm_longitude BETWEEN -180 AND 180),
  location_accuracy_m double precision CHECK (location_accuracy_m IS NULL OR location_accuracy_m BETWEEN 0 AND 100000),
  location_source text NOT NULL DEFAULT 'manual' CHECK (location_source IN ('gps', 'manual')),
  location_consent_at timestamptz NOT NULL,
  channel_consents jsonb NOT NULL DEFAULT '{}'::jsonb,
  risk_preferences text[] NOT NULL DEFAULT ARRAY[]::text[],
  preferred_language text NOT NULL DEFAULT 'ne' CHECK (preferred_language IN ('ne', 'en')),
  consent_text_version text NOT NULL,
  status text NOT NULL DEFAULT 'pending_verification' CHECK (status IN ('pending_verification', 'active', 'paused', 'withdrawn')),
  phone_verified_at timestamptz,
  email_verified_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (phone IS NOT NULL OR email IS NOT NULL)
);
-- Additive migration for databases created before administrative master codes were introduced.
ALTER TABLE alert_subscriptions ADD COLUMN IF NOT EXISTS province_code text NOT NULL DEFAULT '';
ALTER TABLE alert_subscriptions ADD COLUMN IF NOT EXISTS district_code text NOT NULL DEFAULT '';
ALTER TABLE alert_subscriptions ADD COLUMN IF NOT EXISTS municipality_code text NOT NULL DEFAULT '';
ALTER TABLE alert_subscriptions ADD COLUMN IF NOT EXISTS ward_code text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS alert_subscriptions_status_created_idx
  ON alert_subscriptions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS alert_subscriptions_location_idx
  ON alert_subscriptions (farm_latitude, farm_longitude)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS alert_subscriptions_phone_idx
  ON alert_subscriptions (phone) WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS alert_subscriptions_email_idx
  ON alert_subscriptions (email) WHERE email IS NOT NULL;


-- WLMS WhatsApp AI Agent configuration. Provider actions remain disabled until
-- Meta onboarding, verified webhooks, consent handling and provider adapters exist.
CREATE TABLE IF NOT EXISTS whatsapp_agent_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  official_number text NOT NULL DEFAULT '9768004157',
  display_name text NOT NULL DEFAULT 'WLMS Wildlife Alert Assistant',
  default_language text NOT NULL DEFAULT 'ne' CHECK (default_language IN ('ne', 'en', 'auto')),
  greeting_np text NOT NULL DEFAULT 'नमस्कार, म WLMS को AI सहायक हुँ। तपाईंको क्षेत्रमा वन्यजन्तुसम्बन्धी सूचना प्राप्त भएको छ। के तपाईं अहिले सुरक्षित स्थानमा हुनुहुन्छ?',
  greeting_en text NOT NULL DEFAULT 'Hello, I am the WLMS AI assistant. We have received a wildlife activity report near your area. Are you currently in a safe place?',
  agent_enabled boolean NOT NULL DEFAULT false,
  live_delivery_enabled boolean NOT NULL DEFAULT false,
  test_mode boolean NOT NULL DEFAULT true,
  webhook_verified_at timestamptz,
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO whatsapp_agent_settings (id, official_number, display_name, agent_enabled, live_delivery_enabled, test_mode)
VALUES (true, '9768004157', 'WLMS Wildlife Alert Assistant', false, false, true)
ON CONFLICT (id) DO NOTHING;


-- Scope-bound Software Engineering Agent work proposals and human approvals.
-- This records authorization only; it does not execute code or deploy changes.
CREATE TABLE IF NOT EXISTS engineering_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 160),
  objective text NOT NULL CHECK (char_length(objective) BETWEEN 10 AND 5000),
  scope_files text[] NOT NULL CHECK (cardinality(scope_files) BETWEEN 1 AND 8),
  implementation_plan text NOT NULL CHECK (char_length(implementation_plan) BETWEEN 10 AND 12000),
  risk_assessment text NOT NULL DEFAULT '',
  test_plan text NOT NULL CHECK (char_length(test_plan) BETWEEN 5 AND 5000),
  base_commit text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'rejected', 'expired', 'in_progress', 'security_review', 'tested', 'completed', 'blocked')),
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  approval_expires_at timestamptz,
  approval_scope_hash text,
  decision_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status <> 'approved') OR
    (approved_by IS NOT NULL AND approved_at IS NOT NULL AND approval_expires_at IS NOT NULL AND approval_scope_hash IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS engineering_tasks_status_created_idx
  ON engineering_tasks (status, created_at DESC);

ALTER TABLE engineering_tasks DROP CONSTRAINT IF EXISTS engineering_tasks_scope_files_check;
ALTER TABLE engineering_tasks ADD CONSTRAINT engineering_tasks_scope_files_check
  CHECK (cardinality(scope_files) BETWEEN 1 AND 8);


-- WLMS shared durable agent orchestration (additive, idempotent).
-- The current main startup schema loader executes schema.sql. This block is
-- intentionally additive and contains no grants for external side effects.
CREATE TABLE IF NOT EXISTS agent_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  correlation_id uuid NOT NULL,
  parent_task_id uuid REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  requested_capability text NOT NULL CHECK (char_length(requested_capability) BETWEEN 3 AND 120),
  assigned_agent_id text NOT NULL CHECK (char_length(assigned_agent_id) BETWEEN 2 AND 80),
  requester_type text NOT NULL CHECK (requester_type IN ('user','agent','system')),
  requester_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  site_id text,
  purpose text NOT NULL DEFAULT '',
  language text NOT NULL DEFAULT 'ne' CHECK (language IN ('ne','en')),
  input_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(input_refs) = 'array'),
  permission_context jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(permission_context) = 'array'),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','assigned','running','waiting_human','succeeded','failed','blocked','cancelled','expired')),
  result jsonb,
  error_code text,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 180),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  deadline timestamptz NOT NULL,
  approval jsonb,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  UNIQUE (requester_type, requester_id, idempotency_key),
  CHECK (parent_task_id IS NULL OR parent_task_id <> id)
);
CREATE INDEX IF NOT EXISTS agent_tasks_status_created_idx ON agent_tasks(status, created_at);
CREATE INDEX IF NOT EXISTS agent_tasks_correlation_idx ON agent_tasks(correlation_id, created_at);
CREATE INDEX IF NOT EXISTS agent_tasks_parent_idx ON agent_tasks(parent_task_id);
CREATE INDEX IF NOT EXISTS agent_tasks_agent_status_idx ON agent_tasks(assigned_agent_id, status, created_at);

CREATE TABLE IF NOT EXISTS agent_task_events (
  id bigserial PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (char_length(event_type) BETWEEN 3 AND 100),
  actor_type text NOT NULL CHECK (actor_type IN ('user','agent','system','executor')),
  actor_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  from_status text,
  to_status text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_task_events_task_created_idx ON agent_task_events(task_id, created_at);

CREATE TABLE IF NOT EXISTS agent_task_handoffs (
  id bigserial PRIMARY KEY,
  parent_task_id uuid NOT NULL REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  child_task_id uuid NOT NULL UNIQUE REFERENCES agent_tasks(id) ON DELETE RESTRICT,
  from_agent_id text NOT NULL,
  to_agent_id text NOT NULL,
  capability text NOT NULL,
  approval_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_task_id <> child_task_id)
);
CREATE INDEX IF NOT EXISTS agent_task_handoffs_parent_idx ON agent_task_handoffs(parent_task_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS agent_tasks_agent_idempotency_idx ON agent_tasks(idempotency_key) WHERE requester_type = 'agent' AND requester_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agent_tasks_system_idempotency_idx ON agent_tasks(idempotency_key) WHERE requester_type = 'system' AND requester_id IS NULL;


-- Reconciled DBA Agent durable run/findings/approval domain records (additive).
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



-- Approval state is changed only through this SECURITY DEFINER function.
-- The DBA control role receives EXECUTE, never direct UPDATE on approval status.
CREATE OR REPLACE FUNCTION public.wlms_record_dba_approval_decision(
  p_approval_id uuid,
  p_approver_id uuid,
  p_decision text,
  p_payload_sha256 text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $wlms$
DECLARE
  v_approval public.dba_agent_approvals%ROWTYPE;
  v_approved_count integer;
  v_required integer;
  v_status text;
BEGIN
  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decision must be approve or reject.';
  END IF;
  SELECT * INTO v_approval
  FROM public.dba_agent_approvals
  WHERE id = p_approval_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approval request was not found.'; END IF;
  IF v_approval.status <> 'pending' THEN RAISE EXCEPTION 'Approval request is not pending.'; END IF;
  IF v_approval.expires_at <= now() THEN
    UPDATE public.dba_agent_approvals SET status='expired' WHERE id=p_approval_id;
    INSERT INTO public.dba_agent_audit(approval_id,event_type,actor_type,actor_id,details)
    VALUES(p_approval_id,'approval.expired','system',NULL,jsonb_build_object('reason','expired_at_decision'));
    RETURN 'expired';
  END IF;
  IF v_approval.requested_by = p_approver_id THEN RAISE EXCEPTION 'Requester cannot approve their own action.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.app_users
    WHERE id=p_approver_id AND status='active' AND role='admin'
  ) THEN
    RAISE EXCEPTION 'An active administrator identity is required to approve DBA actions.';
  END IF;
  IF p_payload_sha256 IS DISTINCT FROM v_approval.action_plan_sha256 THEN
    RAISE EXCEPTION 'Approval payload does not match the requested action.';
  END IF;
  INSERT INTO public.dba_agent_approval_decisions(approval_id,approver_id,decision,payload_sha256)
  VALUES(p_approval_id,p_approver_id,p_decision,p_payload_sha256);
  IF p_decision = 'reject' THEN
    v_status := 'rejected';
    UPDATE public.dba_agent_approvals
      SET status=v_status, reviewed_by=p_approver_id, reviewed_at=now()
      WHERE id=p_approval_id;
  ELSE
    SELECT count(DISTINCT approver_id)::integer INTO v_approved_count
    FROM public.dba_agent_approval_decisions
    WHERE approval_id=p_approval_id AND decision='approve';
    v_required := COALESCE(
      NULLIF(v_approval.action_plan->>'requiredApprovers','')::integer,
      CASE WHEN v_approval.risk_level IN ('high','critical') THEN 2 ELSE 1 END
    );
    IF v_required < 1 OR v_required > 2 THEN
      RAISE EXCEPTION 'Approval threshold must be one or two distinct administrators.';
    END IF;
    IF v_approved_count >= v_required THEN
      v_status := 'approved';
      UPDATE public.dba_agent_approvals
        SET status=v_status, reviewed_by=p_approver_id, reviewed_at=now()
        WHERE id=p_approval_id;
    ELSE
      v_status := 'pending';
    END IF;
  END IF;
  INSERT INTO public.dba_agent_audit(approval_id,event_type,actor_type,actor_id,details)
  VALUES(p_approval_id,'approval.decision','user',p_approver_id,
    jsonb_build_object('decision',p_decision,'status',v_status,'payload_sha256',p_payload_sha256));
  RETURN v_status;
END;
$wlms$;
REVOKE ALL ON FUNCTION public.wlms_record_dba_approval_decision(uuid,uuid,text,text) FROM PUBLIC;

-- Aggregate-only observer view; raw wildlife records remain ungranted.
-- Expose only aggregate coordinate-quality metrics to the DBA observer.
-- The view executes with its owner privileges; the observer cannot read app_records.
CREATE OR REPLACE VIEW public.dba_agent_coordinate_quality
WITH (security_barrier = true)
AS
WITH coordinates AS (
  SELECT
    entity,
    NULLIF(btrim(data->>'latitude'), '') AS latitude_text,
    NULLIF(btrim(data->>'longitude'), '') AS longitude_text
  FROM public.app_records
  WHERE data ? 'latitude' OR data ? 'longitude'
)
SELECT
  entity,
  count(*)::bigint AS coordinate_records,
  count(*) FILTER (
    WHERE (latitude_text IS NULL) <> (longitude_text IS NULL)
       OR CASE
            WHEN latitude_text ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN latitude_text::numeric NOT BETWEEN -90 AND 90
            ELSE latitude_text IS NOT NULL
          END
       OR CASE
            WHEN longitude_text ~ '^-?[0-9]+(\.[0-9]+)?$'
              THEN longitude_text::numeric NOT BETWEEN -180 AND 180
            ELSE longitude_text IS NOT NULL
          END
  )::bigint AS invalid_coordinate_records
FROM coordinates
GROUP BY entity;

 
-- Durable WLMS photo-report inference queue. AI predictions remain unverified
-- until an authorized human reviewer records a decision.
CREATE TABLE IF NOT EXISTS wildlife_ai_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  capture_id text NOT NULL UNIQUE,
  observation_id text NOT NULL,
  verification_sample_id text NOT NULL,
  media_asset_id uuid NOT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
  report_token_hash text,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','running','ai_identified_unverified','expert_review_required','expert_verified','failed')),
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  model_version text,
  attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wildlife_ai_jobs_queue_idx
  ON wildlife_ai_jobs (status, available_at, created_at)
  WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS wildlife_ai_jobs_observation_idx
  ON wildlife_ai_jobs (observation_id);

-- Reconcile old pending photo captures without exposing observation JSON or
-- precise locations to the SpeciesNet worker. The optional dry run returns a
-- count only; apply is idempotent on wildlife_ai_jobs.capture_id.
CREATE OR REPLACE FUNCTION public.wlms_reconcile_speciesnet_jobs(
  p_limit integer,
  p_apply boolean DEFAULT false
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  affected integer := 0;
BEGIN
  IF p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'reconciliation limit must be between 1 and 1000';
  END IF;

  IF NOT p_apply THEN
    SELECT count(*)::integer INTO affected
    FROM (
      SELECT sample.id
      FROM public.app_records AS sample
      JOIN public.app_records AS observation
        ON observation.entity = 'WildlifeObservation'
       AND observation.id = sample.data->>'observation_id'
      JOIN public.media_assets AS media
        ON media.id::text = substring(sample.data->>'image_url' FROM '/api/media/([0-9a-fA-F-]{36})$')
       AND media.content_type LIKE 'image/%'
      WHERE sample.entity = 'VerificationSample'
        AND sample.data->>'status' = 'pending'
        AND sample.data->>'source' IN ('public_capture', 'field_capture', 'recovered_capture')
        AND NULLIF(sample.data->>'capture_id', '') IS NOT NULL
        AND sample.data->>'image_url' ~ '/api/media/[0-9a-fA-F-]{36}$'
        AND NOT EXISTS (
          SELECT 1 FROM public.wildlife_ai_jobs AS job
          WHERE job.capture_id = sample.data->>'capture_id'
        )
      ORDER BY sample.created_at, sample.id
      LIMIT p_limit
    ) AS candidates;
    RETURN affected;
  END IF;

  WITH candidates AS (
    SELECT sample.data->>'capture_id' AS capture_id,
           sample.data->>'observation_id' AS observation_id,
           sample.id AS verification_sample_id,
           media.id AS media_asset_id
    FROM public.app_records AS sample
    JOIN public.app_records AS observation
      ON observation.entity = 'WildlifeObservation'
     AND observation.id = sample.data->>'observation_id'
    JOIN public.media_assets AS media
      ON media.id::text = substring(sample.data->>'image_url' FROM '/api/media/([0-9a-fA-F-]{36})$')
     AND media.content_type LIKE 'image/%'
    WHERE sample.entity = 'VerificationSample'
      AND sample.data->>'status' = 'pending'
      AND sample.data->>'source' IN ('public_capture', 'field_capture', 'recovered_capture')
      AND NULLIF(sample.data->>'capture_id', '') IS NOT NULL
      AND sample.data->>'image_url' ~ '/api/media/[0-9a-fA-F-]{36}$'
      AND NOT EXISTS (
        SELECT 1 FROM public.wildlife_ai_jobs AS job
        WHERE job.capture_id = sample.data->>'capture_id'
      )
    ORDER BY sample.created_at, sample.id
    LIMIT p_limit
  )
  INSERT INTO public.wildlife_ai_jobs (
    capture_id, observation_id, verification_sample_id, media_asset_id
  )
  SELECT capture_id, observation_id, verification_sample_id, media_asset_id
  FROM candidates
  ON CONFLICT (capture_id) DO NOTHING;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;
REVOKE ALL ON FUNCTION public.wlms_reconcile_speciesnet_jobs(integer, boolean) FROM PUBLIC;

CREATE TABLE IF NOT EXISTS wildlife_ai_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES wildlife_ai_jobs(id) ON DELETE RESTRICT,
  reviewer_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('confirmed','corrected','rejected')),
  verified_label text NOT NULL,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wildlife_ai_reviews_job_idx
  ON wildlife_ai_reviews (job_id, created_at);

-- Internet-only WLMS app-to-service audio calls.
-- Signaling and audit metadata are stored; voice media is never recorded here.
CREATE TABLE IF NOT EXISTS app_call_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'assistant'
    CHECK (status IN ('assistant', 'waiting_staff', 'connected', 'ended', 'missed', 'failed', 'expired')),
  topic text NOT NULL DEFAULT 'other'
    CHECK (topic IN ('wildlife_sighting', 'crop_or_livestock_damage', 'safety_guidance', 'other')),
  language text NOT NULL DEFAULT 'ne' CHECK (language IN ('ne', 'en')),
  operator_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  ended_at timestamptz,
  expires_at timestamptz NOT NULL,
  end_reason text NOT NULL DEFAULT ''
);
ALTER TABLE app_call_sessions ADD COLUMN IF NOT EXISTS caller_heartbeat_at timestamptz;
ALTER TABLE app_call_sessions ADD COLUMN IF NOT EXISTS operator_heartbeat_at timestamptz;
CREATE INDEX IF NOT EXISTS app_call_sessions_queue_idx
  ON app_call_sessions (status, created_at)
  WHERE status IN ('waiting_staff', 'connected');

-- Run after app-runtime-role-provisioning.sql; fail closed on any drift.
\set ON_ERROR_STOP on

DO $assert$
DECLARE
  runtime_oid oid;
  unexpected text;
  missing text;
BEGIN
  SELECT oid INTO runtime_oid FROM pg_roles WHERE rolname = 'wlms_app_runtime_rw';
  IF runtime_oid IS NULL THEN
    RAISE EXCEPTION 'wlms_app_runtime_rw does not exist';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE oid = runtime_oid
      AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit)
  ) THEN
    RAISE EXCEPTION 'runtime group has unsafe role attributes';
  END IF;
  IF NOT has_schema_privilege(runtime_oid, 'public', 'USAGE')
     OR has_schema_privilege(runtime_oid, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'runtime schema privileges are not restricted to USAGE';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relowner = runtime_oid) THEN
    RAISE EXCEPTION 'runtime group unexpectedly owns a public relation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[
      'app_users','app_records','media_assets','camera_connections','camera_publish_credentials',
      'camera_event_webhook_credentials','audit_events','public_notices','password_reset_tokens',
      'email_verification_tokens','push_subscriptions','notification_deliveries','camera_control_tunnels',
      'dolynk_camera_profiles','dolynk_ignored_devices','camera_owners',
      'alert_subscriptions','whatsapp_agent_settings','engineering_tasks','agent_tasks',
      'agent_task_events','agent_task_handoffs','wildlife_ai_jobs','wildlife_ai_reviews',
      'app_call_sessions','wlms_provinces','wlms_districts','wlms_local_levels','wlms_wards','wlms_locations'
    ]) AS expected(table_name)
    WHERE to_regclass(format('public.%I', expected.table_name)) IS NULL
  ) THEN
    RAISE EXCEPTION 'an expected runtime table is missing from the schema';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_auth_members
    WHERE roleid = runtime_oid OR member = runtime_oid
  ) THEN
    RAISE EXCEPTION 'runtime group unexpectedly has role memberships';
  END IF;

  WITH expected(table_name, privilege_name) AS (
    VALUES
      ('app_users','SELECT'),('app_users','INSERT'),('app_users','UPDATE'),
      ('app_records','SELECT'),('app_records','INSERT'),('app_records','UPDATE'),('app_records','DELETE'),
      ('media_assets','SELECT'),('media_assets','INSERT'),('media_assets','DELETE'),
      ('camera_connections','SELECT'),('camera_connections','INSERT'),('camera_connections','UPDATE'),('camera_connections','DELETE'),
      ('camera_publish_credentials','SELECT'),('camera_publish_credentials','INSERT'),
      ('camera_event_webhook_credentials','SELECT'),('camera_event_webhook_credentials','INSERT'),('camera_event_webhook_credentials','UPDATE'),
      ('dolynk_camera_profiles','SELECT'),('dolynk_camera_profiles','INSERT'),
      ('dolynk_ignored_devices','SELECT'),('dolynk_ignored_devices','INSERT'),('dolynk_ignored_devices','DELETE'),
      ('camera_owners','SELECT'),('camera_owners','INSERT'),('camera_owners','DELETE'),
      ('audit_events','SELECT'),('audit_events','INSERT'),
      ('public_notices','SELECT'),('public_notices','INSERT'),('public_notices','UPDATE'),
      ('password_reset_tokens','SELECT'),('password_reset_tokens','INSERT'),('password_reset_tokens','UPDATE'),
      ('email_verification_tokens','SELECT'),('email_verification_tokens','INSERT'),('email_verification_tokens','UPDATE'),
      ('push_subscriptions','SELECT'),('push_subscriptions','INSERT'),('push_subscriptions','DELETE'),
      ('notification_deliveries','SELECT'),('notification_deliveries','INSERT'),('notification_deliveries','UPDATE'),
      ('camera_control_tunnels','SELECT'),('camera_control_tunnels','INSERT'),('camera_control_tunnels','DELETE'),
      ('alert_subscriptions','SELECT'),('alert_subscriptions','INSERT'),('alert_subscriptions','UPDATE'),
      ('whatsapp_agent_settings','SELECT'),('whatsapp_agent_settings','UPDATE'),
      ('engineering_tasks','SELECT'),('engineering_tasks','INSERT'),('engineering_tasks','UPDATE'),
      ('agent_tasks','SELECT'),('agent_tasks','INSERT'),('agent_tasks','UPDATE'),
      ('agent_task_events','SELECT'),('agent_task_events','INSERT'),
      ('agent_task_handoffs','INSERT'),
      ('wildlife_ai_jobs','SELECT'),('wildlife_ai_jobs','INSERT'),('wildlife_ai_jobs','UPDATE'),
      ('wildlife_ai_reviews','INSERT'),
      ('app_call_sessions','SELECT'),('app_call_sessions','INSERT'),('app_call_sessions','UPDATE'),
      ('wlms_provinces','SELECT'),('wlms_districts','SELECT'),('wlms_local_levels','SELECT'),
      ('wlms_wards','SELECT'),('wlms_wards','UPDATE'),
      ('wlms_locations','SELECT'),('wlms_locations','INSERT'),('wlms_locations','UPDATE')
  )
  SELECT string_agg(format('%s.%s', r.relname, p.privilege_name), ', ')
    INTO missing
  FROM expected p
  JOIN pg_class r ON r.relnamespace = 'public'::regnamespace AND r.relname = p.table_name
  WHERE NOT has_table_privilege(runtime_oid, r.oid, p.privilege_name);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'runtime group is missing expected table privileges: %', missing;
  END IF;

  WITH expected(table_name, privilege_name) AS (
    VALUES
      ('app_users','SELECT'),('app_users','INSERT'),('app_users','UPDATE'),
      ('app_records','SELECT'),('app_records','INSERT'),('app_records','UPDATE'),('app_records','DELETE'),
      ('media_assets','SELECT'),('media_assets','INSERT'),('media_assets','DELETE'),
      ('camera_connections','SELECT'),('camera_connections','INSERT'),('camera_connections','UPDATE'),('camera_connections','DELETE'),
      ('camera_publish_credentials','SELECT'),('camera_publish_credentials','INSERT'),
      ('camera_event_webhook_credentials','SELECT'),('camera_event_webhook_credentials','INSERT'),('camera_event_webhook_credentials','UPDATE'),
      ('dolynk_camera_profiles','SELECT'),('dolynk_camera_profiles','INSERT'),
      ('dolynk_ignored_devices','SELECT'),('dolynk_ignored_devices','INSERT'),('dolynk_ignored_devices','DELETE'),
      ('camera_owners','SELECT'),('camera_owners','INSERT'),('camera_owners','DELETE'),
      ('audit_events','SELECT'),('audit_events','INSERT'),
      ('public_notices','SELECT'),('public_notices','INSERT'),('public_notices','UPDATE'),
      ('password_reset_tokens','SELECT'),('password_reset_tokens','INSERT'),('password_reset_tokens','UPDATE'),
      ('email_verification_tokens','SELECT'),('email_verification_tokens','INSERT'),('email_verification_tokens','UPDATE'),
      ('push_subscriptions','SELECT'),('push_subscriptions','INSERT'),('push_subscriptions','DELETE'),
      ('notification_deliveries','SELECT'),('notification_deliveries','INSERT'),('notification_deliveries','UPDATE'),
      ('camera_control_tunnels','SELECT'),('camera_control_tunnels','INSERT'),('camera_control_tunnels','DELETE'),
      ('alert_subscriptions','SELECT'),('alert_subscriptions','INSERT'),('alert_subscriptions','UPDATE'),
      ('whatsapp_agent_settings','SELECT'),('whatsapp_agent_settings','UPDATE'),
      ('engineering_tasks','SELECT'),('engineering_tasks','INSERT'),('engineering_tasks','UPDATE'),
      ('agent_tasks','SELECT'),('agent_tasks','INSERT'),('agent_tasks','UPDATE'),
      ('agent_task_events','SELECT'),('agent_task_events','INSERT'),
      ('agent_task_handoffs','INSERT'),
      ('wildlife_ai_jobs','SELECT'),('wildlife_ai_jobs','INSERT'),('wildlife_ai_jobs','UPDATE'),
      ('wildlife_ai_reviews','INSERT'),
      ('app_call_sessions','SELECT'),('app_call_sessions','INSERT'),('app_call_sessions','UPDATE'),
      ('wlms_provinces','SELECT'),('wlms_districts','SELECT'),('wlms_local_levels','SELECT'),
      ('wlms_wards','SELECT'),('wlms_wards','UPDATE'),
      ('wlms_locations','SELECT'),('wlms_locations','INSERT'),('wlms_locations','UPDATE')
  )
  SELECT string_agg(format('%s.%s', r.relname, privilege.privilege_name), ', ')
    INTO unexpected
  FROM pg_class r
  CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS privilege(privilege_name)
  WHERE r.relnamespace = 'public'::regnamespace
    AND r.relkind IN ('r','p','v','m','f')
    AND has_table_privilege(runtime_oid, r.oid, privilege.privilege_name)
    AND NOT EXISTS (
      SELECT 1 FROM expected p
      WHERE p.table_name = r.relname AND p.privilege_name = privilege.privilege_name
    );
  IF unexpected IS NOT NULL THEN
    RAISE EXCEPTION 'runtime group has unexpected table privileges: %', unexpected;
  END IF;

  IF NOT has_sequence_privilege(runtime_oid, 'public.agent_task_events_id_seq', 'USAGE')
     OR NOT has_sequence_privilege(runtime_oid, 'public.agent_task_handoffs_id_seq', 'USAGE') THEN
    RAISE EXCEPTION 'runtime group is missing required agent event sequence USAGE';
  END IF;
  IF has_sequence_privilege(runtime_oid, 'public.agent_task_events_id_seq', 'SELECT')
     OR has_sequence_privilege(runtime_oid, 'public.agent_task_events_id_seq', 'UPDATE')
     OR has_sequence_privilege(runtime_oid, 'public.agent_task_handoffs_id_seq', 'SELECT')
     OR has_sequence_privilege(runtime_oid, 'public.agent_task_handoffs_id_seq', 'UPDATE') THEN
    RAISE EXCEPTION 'runtime group has excess access to agent event sequences';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_class s
    WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S'
      AND EXISTS (
        SELECT 1 FROM unnest(ARRAY['USAGE','SELECT','UPDATE']) AS privilege(privilege_name)
        WHERE has_sequence_privilege(runtime_oid, s.oid, privilege.privilege_name)
          AND NOT (s.relname IN ('agent_task_events_id_seq','agent_task_handoffs_id_seq')
                   AND privilege.privilege_name = 'USAGE')
      )
  ) THEN
    RAISE EXCEPTION 'runtime group has unexpected public sequence privileges';
  END IF;
  IF has_function_privilege(runtime_oid, 'public.wlms_record_dba_approval_decision(uuid,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'runtime group can execute the DBA approval decision function';
  END IF;
  IF has_function_privilege(runtime_oid, 'public.wlms_reconcile_speciesnet_jobs(integer,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'runtime group can execute the SpeciesNet worker reconciliation function';
  END IF;
END
$assert$;

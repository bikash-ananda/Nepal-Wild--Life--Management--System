-- Runs after schema.sql and dba-role-provisioning.sql on a disposable PostgreSQL database.
-- Assert the privilege model without touching production data.
DO $$
BEGIN
  IF has_table_privilege('wlms_dba_observer_ro','public.app_records','SELECT') THEN
    RAISE EXCEPTION 'observer can read raw app_records';
  END IF;
  IF has_table_privilege('wlms_dba_observer_ro','public.app_records','INSERT')
     OR has_table_privilege('wlms_dba_observer_ro','public.app_records','UPDATE')
     OR has_table_privilege('wlms_dba_observer_ro','public.app_records','DELETE') THEN
    RAISE EXCEPTION 'observer can mutate raw app_records';
  END IF;
  IF NOT has_table_privilege('wlms_dba_observer_ro','public.dba_agent_coordinate_quality','SELECT') THEN
    RAISE EXCEPTION 'observer cannot read approved aggregate view';
  END IF;
  IF has_table_privilege('wlms_dba_control_rw','public.app_records','SELECT')
     OR has_table_privilege('wlms_dba_control_rw','public.app_records','INSERT')
     OR has_table_privilege('wlms_dba_control_rw','public.app_records','UPDATE')
     OR has_table_privilege('wlms_dba_control_rw','public.app_records','DELETE') THEN
    RAISE EXCEPTION 'control has application data privileges';
  END IF;
  IF has_column_privilege('wlms_dba_control_rw','public.dba_agent_approvals','status','UPDATE')
     OR has_column_privilege('wlms_dba_control_rw','public.dba_agent_approvals','status','INSERT')
     OR has_column_privilege('wlms_dba_control_rw','public.dba_agent_approvals','reviewed_by','UPDATE')
     OR has_column_privilege('wlms_dba_control_rw','public.dba_agent_approvals','reviewed_at','UPDATE') THEN
    RAISE EXCEPTION 'control can forge approval state directly';
  END IF;
  IF has_table_privilege('wlms_dba_control_rw','public.dba_agent_approval_decisions','INSERT') THEN
    RAISE EXCEPTION 'control can bypass guarded approval decision function';
  END IF;
  IF NOT has_function_privilege('wlms_dba_control_rw','public.wlms_record_dba_approval_decision(uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'control cannot execute guarded approval decision function';
  END IF;
  IF has_table_privilege('wlms_dba_control_rw','public.dba_agent_approval_decisions','DELETE')
     OR has_table_privilege('wlms_dba_control_rw','public.dba_agent_approval_decisions','UPDATE') THEN
    RAISE EXCEPTION 'control can mutate append-only approval decisions';
  END IF;
  IF has_table_privilege('wlms_dba_control_rw','public.dba_agent_audit','UPDATE')
     OR has_table_privilege('wlms_dba_control_rw','public.dba_agent_audit','DELETE') THEN
    RAISE EXCEPTION 'control can mutate audit history';
  END IF;
END $$;

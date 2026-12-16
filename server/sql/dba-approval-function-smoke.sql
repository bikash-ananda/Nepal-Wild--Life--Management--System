-- Run as wlms_control_test on disposable PostgreSQL after seed users exist.
INSERT INTO public.dba_agent_approvals
  (id,action_type,action_plan,action_plan_sha256,requested_by,risk_level,expires_at)
VALUES
  ('30000000-0000-4000-8000-000000000001','dba.migration.apply',
   '{"target":"staging","parameters":{"migration":"smoke"},"requiredApprovers":2}'::jsonb,
   repeat('b',64),'00000000-0000-4000-8000-000000000001','critical',now()+interval '15 minutes');
SELECT public.wlms_record_dba_approval_decision(
  '30000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002','approve',repeat('b',64)
) AS first_decision;
SELECT public.wlms_record_dba_approval_decision(
  '30000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000003','approve',repeat('b',64)
) AS second_decision;

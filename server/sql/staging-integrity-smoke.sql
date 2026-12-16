-- Disposable staging-only integrity smoke tests.
DO $$
BEGIN
  INSERT INTO public.app_records(entity,id,data) VALUES
    ('WildlifeObservation','obs-smoke-1',jsonb_build_object('capture_id','capture-smoke-unique'));
  BEGIN
    INSERT INTO public.app_records(entity,id,data) VALUES
      ('WildlifeObservation','obs-smoke-2',jsonb_build_object('capture_id','capture-smoke-unique'));
    RAISE EXCEPTION 'duplicate WildlifeObservation capture_id was accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  INSERT INTO public.app_records(entity,id,data) VALUES
    ('HwcCase','case-smoke-1',jsonb_build_object('submission_id','submission-smoke-unique'));
  BEGIN
    INSERT INTO public.app_records(entity,id,data) VALUES
      ('HwcCase','case-smoke-2',jsonb_build_object('submission_id','submission-smoke-unique'));
    RAISE EXCEPTION 'duplicate HwcCase submission_id was accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  INSERT INTO public.agent_tasks(
    id,correlation_id,requested_capability,assigned_agent_id,requester_type,
    payload,idempotency_key,payload_sha256,deadline
  ) VALUES (
    '10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',
    'detection_review','wildlife-recognition','system','{}',
    'capture-review-smoke-1',repeat('a',64),now()+interval '1 hour'
  );
  BEGIN
    INSERT INTO public.agent_tasks(
      id,correlation_id,requested_capability,assigned_agent_id,requester_type,
      payload,idempotency_key,payload_sha256,deadline
    ) VALUES (
      '10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',
      'detection_review','wildlife-recognition','system','{}',
      'capture-review-smoke-1',repeat('a',64),now()+interval '1 hour'
    );
    RAISE EXCEPTION 'duplicate system task idempotency key was accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;

-- Expand-only media storage metadata. Existing storage_key remains authoritative
-- for legacy rows and local deployments; no data rewrite or object movement occurs.
ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS storage_provider text NOT NULL DEFAULT 'local';
ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS storage_bucket text;
ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS object_key text;
ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS storage_state text NOT NULL DEFAULT 'ready';
ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS public_display_allowed boolean NOT NULL DEFAULT false;
ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS ai_training_allowed boolean NOT NULL DEFAULT false;

DO $wlms$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'media_assets_storage_provider_check'
      AND conrelid = 'media_assets'::regclass
  ) THEN
    ALTER TABLE media_assets ADD CONSTRAINT media_assets_storage_provider_check
      CHECK (storage_provider IN ('local', 's3-compatible'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'media_assets_storage_state_check'
      AND conrelid = 'media_assets'::regclass
  ) THEN
    ALTER TABLE media_assets ADD CONSTRAINT media_assets_storage_state_check
      CHECK (storage_state IN ('ready', 'pending', 'quarantined', 'delete_pending', 'deleted'));
  END IF;
END $wlms$ LANGUAGE plpgsql;

-- Keep legacy references intact. New object keys are optional until a remote
-- provider is configured and an explicitly approved migration is performed.
CREATE INDEX IF NOT EXISTS media_assets_storage_state_idx
  ON media_assets (storage_state, created_at);

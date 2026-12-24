-- Additive, idempotent migration ensuring updated_at exists on Studio stats tables.
-- Picked up automatically by backend/scripts/migrate.js (.sql discovery pattern).

ALTER TABLE daily_post_stats
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE daily_creator_stats
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

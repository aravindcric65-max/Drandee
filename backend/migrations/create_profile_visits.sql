-- Additive, idempotent migration for profile_visits table
-- Used by GET /api/user/:id and GET /api/user/username/:username
-- and rolled up by backend/jobs/studioRollup.js into daily_creator_stats.

CREATE TABLE IF NOT EXISTS profile_visits (
  id SERIAL PRIMARY KEY,
  profile_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visitor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_visits_profile_created
  ON profile_visits (profile_user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_profile_visits_created_at
  ON profile_visits (created_at);

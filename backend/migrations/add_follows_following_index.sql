-- Additive, idempotent index for live follower COUNT(*) and /:id/followers queries on follows
-- DO NOT run automatically; apply only when approved.

CREATE INDEX IF NOT EXISTS idx_follows_following_follower
  ON follows (following_id, follower_id);

-- Migration: add_lower_username_index
-- Adds a case-insensitive expression index on LOWER(username) for /api/user/username/:username lookups.
-- Existing users_username_unique_idx is on raw (username), which PostgreSQL cannot use for LOWER(username) queries.
-- Idempotent — safe to run multiple times.

CREATE INDEX IF NOT EXISTS idx_users_lower_username
ON users (LOWER(username))
WHERE username IS NOT NULL;

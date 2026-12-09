-- Migration: add_posts_rights_columns
-- Adds rights_status and rights_expires_at to posts table.
-- Required by audio.js buildPublicVisibilityClause().
-- Additive only. Safe to run multiple times.

ALTER TABLE posts ADD COLUMN IF NOT EXISTS rights_status    VARCHAR(20) DEFAULT NULL;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS rights_expires_at TIMESTAMPTZ DEFAULT NULL;

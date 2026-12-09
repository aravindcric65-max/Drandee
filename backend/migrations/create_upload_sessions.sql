-- Migration: create_upload_sessions
-- Creates upload_sessions table required by upload.js.
-- Additive only. Safe to run multiple times.

CREATE TABLE IF NOT EXISTS upload_sessions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status               VARCHAR(30)  NOT NULL DEFAULT 'created'
                         CHECK (status IN ('created','uploading','ready','processing','used','failed')),
  media_type           VARCHAR(50)  NOT NULL,
  file_name            VARCHAR(500) NOT NULL,
  file_size            BIGINT,
  storage_key          TEXT,
  storage_url          TEXT,
  processing_metadata  JSONB,
  error_message        TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at           TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '2 hours')
);

CREATE INDEX IF NOT EXISTS idx_upload_sessions_user_id ON upload_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_upload_sessions_status  ON upload_sessions(status);
CREATE INDEX IF NOT EXISTS idx_upload_sessions_expires ON upload_sessions(expires_at);

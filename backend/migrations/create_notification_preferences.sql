-- Additive, idempotent migration for notification_preferences table
-- Required by backend/routes/settings.js (/api/settings/notifications)
-- and backend/routes/notifications.js (/api/notifications/settings).

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  respect_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  comment_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  follow_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  mention_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reply_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  system_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

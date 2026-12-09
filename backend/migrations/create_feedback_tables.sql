-- Migration: create_feedback_tables
-- Creates feedback, feedback_votes, support_tickets, app_reviews tables.
-- Additive only. Safe to run multiple times.
-- Run manually in Neon SQL editor.

CREATE TABLE IF NOT EXISTS feedback (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category    VARCHAR(50) NOT NULL CHECK (category IN ('bug','feature','complaint','suggestion','other')),
  type        VARCHAR(50),
  subject     VARCHAR(500) NOT NULL,
  description TEXT NOT NULL,
  priority    VARCHAR(20) NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
  status      VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','open','in_progress','resolved','closed')),
  votes       INTEGER NOT NULL DEFAULT 0,
  admin_response TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedback_user_id ON feedback(user_id);
CREATE INDEX IF NOT EXISTS idx_feedback_status   ON feedback(status);
CREATE INDEX IF NOT EXISTS idx_feedback_category ON feedback(category);

CREATE TABLE IF NOT EXISTS feedback_votes (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feedback_id INTEGER NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_feedback_vote UNIQUE (user_id, feedback_id)
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject     VARCHAR(500) NOT NULL,
  description TEXT NOT NULL,
  priority    VARCHAR(20) NOT NULL DEFAULT 'medium',
  status      VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  admin_response TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets(user_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status  ON support_tickets(status);

CREATE TABLE IF NOT EXISTS app_reviews (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title       VARCHAR(200),
  comment     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_app_reviews_user ON app_reviews(user_id);

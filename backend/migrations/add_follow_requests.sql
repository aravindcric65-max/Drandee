-- Additive, idempotent migration for follow_requests (private accounts)
-- Complements phase12_schema_normalization.sql without modifying existing migrations.
-- DO NOT run automatically in tests; apply explicitly to Neon branch/production when approved.

CREATE TABLE IF NOT EXISTS follow_requests (
  id SERIAL PRIMARY KEY,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected')),
  rejected_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_follow_requests_requester_target UNIQUE (requester_id, target_id),
  CONSTRAINT chk_follow_requests_no_self CHECK (requester_id <> target_id)
);

-- Additive columns/constraints if table already exists from phase12_schema_normalization.sql
ALTER TABLE follow_requests
  ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMP NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'follow_requests'::regclass
      AND contype = 'u'
  ) THEN
    ALTER TABLE follow_requests
      ADD CONSTRAINT uq_follow_requests_requester_target UNIQUE (requester_id, target_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'follow_requests'::regclass
      AND conname = 'chk_follow_requests_no_self'
  ) THEN
    ALTER TABLE follow_requests
      ADD CONSTRAINT chk_follow_requests_no_self CHECK (requester_id <> target_id);
  END IF;
END $$;

-- Indexes for pending-request owner inbox, auto-approve on switching to public, and requester/cooldown lookup
CREATE INDEX IF NOT EXISTS idx_follow_requests_target_status
  ON follow_requests (target_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_follow_requests_requester_status
  ON follow_requests (requester_id, status);

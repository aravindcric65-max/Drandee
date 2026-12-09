-- Migration: create_unified_reports
-- Additive only. Never modify existing tables.
-- Run on a Neon branch first; then apply to production when approved.

-- 1. Unified reports table
CREATE TABLE IF NOT EXISTS unified_reports (
  id              SERIAL PRIMARY KEY,
  type            VARCHAR(20)   NOT NULL
                    CHECK (type IN ('content','user','problem','feedback')),
  target_type     VARCHAR(30)   NOT NULL
                    CHECK (target_type IN ('post','user','reel','app','other')),
  target_id       TEXT,
  reason_code     VARCHAR(60)   NOT NULL,
  free_text       VARCHAR(1000),
  reporter_id     INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status          VARCHAR(20)   NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open','reviewing','resolved','dismissed')),
  reviewer_note   TEXT,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  reviewed_at     TIMESTAMPTZ,
  CONSTRAINT uq_report_per_target
    UNIQUE (reporter_id, target_type, target_id, reason_code)
);

-- 2. Indexes
CREATE INDEX IF NOT EXISTS idx_unified_reports_status
  ON unified_reports (status);

CREATE INDEX IF NOT EXISTS idx_unified_reports_created_at
  ON unified_reports (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_unified_reports_reporter
  ON unified_reports (reporter_id);

-- 3. updated_at trigger (re-entrant safe)
CREATE OR REPLACE FUNCTION unified_reports_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_unified_reports_updated_at ON unified_reports;
CREATE TRIGGER trg_unified_reports_updated_at
  BEFORE UPDATE ON unified_reports
  FOR EACH ROW EXECUTE FUNCTION unified_reports_set_updated_at();

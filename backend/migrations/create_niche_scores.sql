-- Additive, idempotent migration for cached per-niche strength scores
-- Formula: score = (creator_count * 0.3) + (avg_engagement * 0.4) + (content_volume * 0.3)

CREATE TABLE IF NOT EXISTS niche_scores (
  niche VARCHAR(100) PRIMARY KEY,
  creator_count INTEGER NOT NULL DEFAULT 0,
  avg_engagement NUMERIC(10, 2) NOT NULL DEFAULT 0,
  content_volume INTEGER NOT NULL DEFAULT 0,
  strength_score NUMERIC(10, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_niche_scores_strength ON niche_scores (strength_score DESC);

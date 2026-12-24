-- Analytics Core Schema Migration
-- Tables for creator analytics dashboard

-- Daily creator-level aggregated statistics
CREATE TABLE IF NOT EXISTS daily_creator_stats (
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL,
  views BIGINT DEFAULT 0,
  respects BIGINT DEFAULT 0,
  profile_visits BIGINT DEFAULT 0,
  unique_respecters INTEGER DEFAULT 0,
  rank_score NUMERIC(10,2) DEFAULT 0.00,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (creator_id, stat_date)
);

-- Daily post-level aggregated statistics
CREATE TABLE IF NOT EXISTS daily_post_stats (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL,
  views BIGINT DEFAULT 0,
  respects BIGINT DEFAULT 0,
  shares BIGINT DEFAULT 0,
  saves BIGINT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (post_id, stat_date)
);

-- Creator tier configuration
CREATE TABLE IF NOT EXISTS tiers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE,
  min_score NUMERIC(10,2) NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_daily_creator_stats_creator ON daily_creator_stats(creator_id);
CREATE INDEX IF NOT EXISTS idx_daily_creator_stats_date ON daily_creator_stats(stat_date);
CREATE INDEX IF NOT EXISTS idx_daily_post_stats_post ON daily_post_stats(post_id);
CREATE INDEX IF NOT EXISTS idx_daily_post_stats_date ON daily_post_stats(stat_date);
CREATE INDEX IF NOT EXISTS idx_tiers_min_score ON tiers(min_score);

-- Seed tier data (default creator progression tiers)
INSERT INTO tiers (name, min_score, sort_order) VALUES
  ('Newcomer', 0, 1),
  ('Rising Star', 100, 2),
  ('Established', 500, 3),
  ('Influencer', 2000, 4),
  ('Renowned', 10000, 5)
ON CONFLICT (name) DO NOTHING;

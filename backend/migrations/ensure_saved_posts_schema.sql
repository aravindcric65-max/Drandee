-- Additive, idempotent migration ensuring saved_posts and posts.save_count match
-- backend/routes/engagement.js expectations. DO NOT auto-run against production.

CREATE TABLE IF NOT EXISTS saved_posts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  collection_name VARCHAR(200) DEFAULT 'Saved',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE saved_posts
  ADD COLUMN IF NOT EXISTS collection_name VARCHAR(200) DEFAULT 'Saved';

ALTER TABLE saved_posts
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS save_count INTEGER DEFAULT 0;

-- Remove duplicates (keeping earliest row) only if unique index/constraint is missing
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'saved_posts'
      AND c.contype IN ('u', 'p')
      AND pg_get_constraintdef(c.oid) ILIKE '%user_id%post_id%'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE tablename = 'saved_posts'
      AND indexdef ILIKE 'CREATE UNIQUE INDEX%saved_posts%user_id%post_id%'
  ) THEN
    DELETE FROM saved_posts a
    USING saved_posts b
    WHERE a.id > b.id
      AND a.user_id = b.user_id
      AND a.post_id = b.post_id;

    ALTER TABLE saved_posts
      ADD CONSTRAINT saved_posts_user_post_unique UNIQUE (user_id, post_id);
  END IF;
END $$;

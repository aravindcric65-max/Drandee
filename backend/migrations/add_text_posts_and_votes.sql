ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS post_type text NOT NULL DEFAULT 'video',
  ADD COLUMN IF NOT EXISTS text_body text,
  ADD COLUMN IF NOT EXISTS poll_data jsonb,
  ADD COLUMN IF NOT EXISTS poll_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS link_preview jsonb,
  ADD COLUMN IF NOT EXISTS reply_policy text NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS images jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'posts_post_type_check') THEN
    ALTER TABLE posts
      ADD CONSTRAINT posts_post_type_check
      CHECK (post_type IN ('video', 'photo', 'text', 'poll'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'posts_reply_policy_check') THEN
    ALTER TABLE posts
      ADD CONSTRAINT posts_reply_policy_check
      CHECK (reply_policy IN ('everyone', 'friends', 'no_one'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS post_votes (
  id BIGSERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  option_index INTEGER NOT NULL CHECK (option_index >= 0 AND option_index < 4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_post_votes_post ON post_votes (post_id);
CREATE INDEX IF NOT EXISTS idx_posts_post_type ON posts (post_type) WHERE is_deleted = false;

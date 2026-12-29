-- Ensure posts.content_type exists with a safe constraint supporting canonical feed classes and legacy values.
ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS content_type text DEFAULT 'reel';

ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS duration integer;

ALTER TABLE posts
  DROP CONSTRAINT IF EXISTS posts_content_type_check;

ALTER TABLE posts
  ADD CONSTRAINT posts_content_type_check
  CHECK (
    content_type IS NULL
    OR content_type IN ('reel', 'long_form', 'photo', 'text', 'poll', 'video', 'image', 'carousel')
  );

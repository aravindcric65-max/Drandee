-- Multilingual-first search indexes & logging tables (no English-only stemming)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Language-agnostic IMMUTABLE tsvector builder ('simple' config preserves Tamil, Hindi, English, mixed scripts)
CREATE OR REPLACE FUNCTION public.posts_multilingual_tsv(
  p_caption text,
  p_text_body text,
  p_tags text[],
  p_category text
) RETURNS tsvector
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
AS $$
  SELECT
    setweight(to_tsvector('simple'::regconfig, coalesce(p_caption, '')), 'A') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(p_text_body, '')), 'B') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(array_to_string(p_tags, ' '), '')), 'A') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(p_category, '')), 'C');
$$;

ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (
    public.posts_multilingual_tsv(caption, text_body, tags, category)
  ) STORED;

CREATE INDEX IF NOT EXISTS posts_search_tsv_idx
  ON posts USING GIN (search_tsv);

-- Script-safe trigram indexes for typo tolerance & prefix autocomplete (users table stores display name in `name`)
CREATE INDEX IF NOT EXISTS posts_lower_caption_trgm_idx
  ON posts USING GIN (lower(caption) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS posts_lower_text_trgm_idx
  ON posts USING GIN (lower(text_body) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS users_lower_username_trgm_idx
  ON users USING GIN (lower(username) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS users_lower_name_trgm_idx
  ON users USING GIN (lower(name) gin_trgm_ops);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tags'
  ) THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS tags_name_trgm_idx ON tags USING GIN (lower(name) gin_trgm_ops)';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS search_log (
  id bigserial PRIMARY KEY,
  user_id integer NULL,
  q text NOT NULL,
  normalized_q text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS search_log_norm_time_idx
  ON search_log (normalized_q, created_at DESC);

CREATE TABLE IF NOT EXISTS user_recent_searches (
  id bigserial PRIMARY KEY,
  user_id integer NOT NULL,
  q text NOT NULL,
  normalized_q text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, normalized_q)
);

CREATE INDEX IF NOT EXISTS user_recent_searches_user_idx
  ON user_recent_searches (user_id, updated_at DESC);

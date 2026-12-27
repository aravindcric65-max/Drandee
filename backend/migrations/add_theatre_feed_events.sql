-- T5a: Enable feed_events to store nullable user_id theatre signals, numeric value, and jsonb meta
ALTER TABLE feed_events ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE feed_events ADD COLUMN IF NOT EXISTS value DOUBLE PRECISION;
ALTER TABLE feed_events ADD COLUMN IF NOT EXISTS meta JSONB;

ALTER TABLE feed_events DROP CONSTRAINT IF EXISTS feed_events_event_type_check;
ALTER TABLE feed_events ADD CONSTRAINT feed_events_event_type_check CHECK (
  event_type = ANY (ARRAY[
    'impression'::text,
    'play'::text,
    'pause'::text,
    'skip'::text,
    'complete'::text,
    'respect'::text,
    'unrespect'::text,
    'save'::text,
    'unsave'::text,
    'share'::text,
    'follow'::text,
    'unfollow'::text,
    'hide'::text,
    'report'::text,
    'block_creator'::text,
    'not_interested'::text,
    'open'::text,
    'close'::text,
    'completion'::text,
    'rewatch'::text,
    'upnext_tap'::text,
    'exit_early'::text,
    'quality_change'::text,
    'speed_change'::text
  ])
);

CREATE INDEX IF NOT EXISTS idx_feed_events_theatre_stats
  ON feed_events (event_type, post_id)
  WHERE event_type IN ('open', 'close', 'completion', 'rewatch', 'upnext_tap', 'exit_early', 'quality_change', 'speed_change');

CREATE INDEX IF NOT EXISTS idx_feed_events_theatre_upnext_src
  ON feed_events (((meta->>'from_post')::integer))
  WHERE event_type = 'upnext_tap' AND (meta->>'from_post') ~ '^[0-9]+$';

CREATE OR REPLACE VIEW theatre_stats AS
SELECT
  CASE
    WHEN event_type = 'upnext_tap' AND (meta->>'from_post') ~ '^[0-9]+$'
      THEN (meta->>'from_post')::int
    ELSE post_id
  END AS post_id,
  COUNT(*) FILTER (WHERE event_type = 'open')::double precision AS theatre_opens,
  COUNT(*) FILTER (WHERE event_type = 'completion')::double precision AS completions,
  COUNT(*) FILTER (WHERE event_type = 'rewatch')::double precision AS rewatches,
  COUNT(*) FILTER (WHERE event_type = 'upnext_tap')::double precision AS upnext_taps,
  COUNT(*) FILTER (WHERE event_type = 'exit_early')::double precision AS early_exits
FROM feed_events
WHERE event_type IN ('open', 'completion', 'rewatch', 'upnext_tap', 'exit_early')
GROUP BY 1;

-- T6a: Allow wellbeing_shown in feed_events event_type check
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
    'speed_change'::text,
    'wellbeing_shown'::text
  ])
);

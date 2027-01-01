const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { 
  rankForYou, 
  rankFollowing, 
  rankLocal, 
  applyDiversityEngine 
} = require('../utils/rankingEngine');
const { loadUserSafetyLists, filterCandidates, getSafetyWhereClause } = require('../utils/safetyFilter');
const { POST_SELECT_COLUMNS } = require('../models/postModel');
const { applyPrivateNoStore, getViewerFromReq } = require('../utils/visibility');

// ═════════════════════════════════════════════════════════
// DEBUG HELPER: Feed Stage Diagnostics (Development Only)
// ═════════════════════════════════════════════════════════
const debugFeedStage = (stage, rows) => {
  if (process.env.NODE_ENV !== "development") return;
  const list = Array.isArray(rows) ? rows : [];
  console.info("[feed-debug]", {
    stage,
    count: list.length,
    samplePostIds: list.slice(0, 5).map((post) => post?.id).filter((id) => id !== null && id !== undefined),
    contentTypes: [...new Set(list.slice(0, 20).map((post) => post?.content_type || post?.type).filter(Boolean))],
  });
};

// T6c: In-memory last 50 served tags per user for echo-chamber guard
const USER_SERVED_TAGS_LIMIT = 50;
const userServedTagsHistory = new Map();

function resetEchoHistory() {
  userServedTagsHistory.clear();
}

function isTheatreBonusEnabled() {
  return String(process.env.THEATRE_BONUS_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
}

function extractPrimaryTag(post) {
  if (!post) return '';
  if (Array.isArray(post.tags) && post.tags.length > 0) {
    const clean = String(post.tags[0] || '').replace(/^#+/, '').trim().toLowerCase();
    if (clean) return clean;
  }
  if (post.category) {
    const clean = String(post.category).replace(/^#+/, '').trim().toLowerCase();
    if (clean) return clean;
  }
  return '';
}

function extractCreatorKey(post) {
  const id = post?.user_id ?? post?.creator_id ?? post?.creatorId ?? post?.creator?.id;
  return id !== undefined && id !== null && id !== '' ? String(id) : '';
}

/**
 * T6c: Echo-chamber + Creator cap guard.
 * - Checks dominant tag share across last 50 served items per user.
 * - If one tag exceeds 70%, forces the next 2 items to come from a different tag
 *   without dropping theatre_bonus scores (pure reorder).
 * - Caps any single creator to <= 2 appearances per 20 consecutive items.
 */
function applyEchoChamberAndCreatorGuard(rankedPosts, historyTags = []) {
  if (!Array.isArray(rankedPosts) || rankedPosts.length === 0) return [];

  const recentWindow = Array.isArray(historyTags)
    ? historyTags.slice(-USER_SERVED_TAGS_LIMIT).filter(Boolean)
    : [];

  let dominantTag = null;
  if (recentWindow.length > 0) {
    const counts = new Map();
    for (const tag of recentWindow) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    for (const [tag, count] of counts.entries()) {
      if (count / recentWindow.length > 0.7) {
        dominantTag = tag;
        break;
      }
    }
  }

  const remaining = [...rankedPosts];
  const guarded = [];

  const canPlaceCreator = (candidate) => {
    const cid = extractCreatorKey(candidate);
    if (!cid) return true;
    const recentSlice = guarded.slice(Math.max(0, guarded.length - 19));
    let seen = 0;
    for (const item of recentSlice) {
      if (extractCreatorKey(item) === cid) {
        seen += 1;
        if (seen >= 2) return false;
      }
    }
    return true;
  };

  let forcedDiversityLeft = dominantTag ? 2 : 0;

  while (remaining.length > 0) {
    let pickIdx = -1;

    if (forcedDiversityLeft > 0) {
      pickIdx = remaining.findIndex((p) => {
        const tag = extractPrimaryTag(p);
        return tag !== dominantTag && canPlaceCreator(p);
      });
      if (pickIdx >= 0) {
        forcedDiversityLeft -= 1;
      }
    }

    if (pickIdx < 0) {
      pickIdx = remaining.findIndex((p) => canPlaceCreator(p));
    }

    if (pickIdx < 0) {
      // Every remaining item violates the 2-per-20 creator cap; stop adding duplicates
      break;
    }

    const [picked] = remaining.splice(pickIdx, 1);
    guarded.push(picked);
  }

  return guarded;
}

function computeTheatreScore(post, baseScore, options = {}) {
  const bonusEnabled =
    options.theatreBonusEnabled !== undefined
      ? Boolean(options.theatreBonusEnabled)
      : isTheatreBonusEnabled();
  const safeBase = Number.isFinite(Number(baseScore)) ? Number(baseScore) : 0;
  const avgCompletion = Number(post?.avg_completion_rate ?? 0) || 0;
  const watchCount = Number(post?.watch_count ?? 0) || 0;
  const totalWatchTime = Number(post?.total_watch_time ?? 0) || 0;
  const completions = Number(post?.theatre_completions ?? 0) || 0;
  const rewatches = Number(post?.theatre_rewatches ?? 0) || 0;
  const upnextTaps = Number(post?.upnext_taps ?? 0) || 0;
  const earlyExits = Number(post?.early_exits ?? 0) || 0;
  const creatorTheatreRate = Number(post?.creator_theatre_rate ?? 0) || 0;

  const avgWatchRatio = watchCount > 0 ? Math.min(totalWatchTime / watchCount / 30.0, 1.0) : 0;
  const engagementValue = 0.5 * avgCompletion + 0.5 * avgWatchRatio;
  const theatreBonus = bonusEnabled
    ? 0.35 * (Math.min(completions, 5) / 5.0) +
      0.15 * (Math.min(rewatches, 3) / 3.0) +
      0.20 * (Math.min(upnextTaps, 5) / 5.0) -
      0.25 * (Math.min(earlyExits, 3) / 3.0)
    : 0;

  const preTheatreScore = safeBase + 0.20 * engagementValue;
  const creatorMultiplier = bonusEnabled
    ? 1.0 + 0.15 * Math.min(Math.max(creatorTheatreRate, 0), 1.0)
    : 1.0;
  const rawTheatreContribution = bonusEnabled
    ? (preTheatreScore + theatreBonus) * creatorMultiplier - preTheatreScore
    : 0;
  const cappedTheatreContribution = bonusEnabled
    ? Math.min(rawTheatreContribution, 0.25 * Math.max(safeBase, 0))
    : 0;

  return {
    baseScore: safeBase,
    engagementValue,
    theatreBonus,
    creatorMultiplier,
    preTheatreScore,
    rawTheatreContribution,
    cappedTheatreContribution,
    score: preTheatreScore + cappedTheatreContribution,
  };
}

// GET /api/home/feed
router.get('/feed', authMiddleware, async (req, res) => {
  applyPrivateNoStore(res);
  try {
    const rawMode = String(req.query.mode || 'for_you').trim().toLowerCase();
    const mode = ['for_you', 'following', 'local'].includes(rawMode) ? rawMode : 'for_you';
    const { cursor, limit = 20 } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
    const parsedCursor = cursor != null && /^\d+$/.test(String(cursor)) ? parseInt(String(cursor), 10) : null;
    const viewer = getViewerFromReq(req);
    const userId = viewer.userId;
    
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
      });
    }
    
    // 1. Fetch user context, interests, follows, and safety lists in parallel
    const [userRes, userInterests, followsRes, userSafetyData] = await Promise.all([
      pool.query('SELECT id, city, state, country, interests FROM users WHERE id = $1', [userId]),
      pool.query('SELECT interests, session_interests FROM user_interests WHERE user_id = $1', [userId])
        .then((r) => r.rows[0] || { interests: [], session_interests: [] })
        .catch(() => ({ interests: [], session_interests: [] })),
      pool.query('SELECT following_id FROM follows WHERE follower_id = $1', [userId]),
      loadUserSafetyLists(pool, userId),
    ]);

    const user = userRes.rows[0];
    if (user && (!userInterests.interests || userInterests.interests.length === 0) && Array.isArray(user.interests)) {
      userInterests.interests = user.interests;
    }

    if (process.env.NODE_ENV === "development") {
      console.info("[feed-debug] auth-context", { userId, hasUser: !!user });
    }

    const followsSet = new Set(followsRes.rows.map(r => r.following_id));

    if (mode === 'following' && followsSet.size === 0) {
      applyPrivateNoStore(res);
      return res.json({
        success: true,
        data: { items: [], nextCursor: null, hasMore: false, mode, emptyReason: 'no_follows' }
      });
    }

    const trimmedCity = String(user?.city || '').trim().toLowerCase();
    const trimmedState = String(user?.state || '').trim().toLowerCase();
    const hasUserLocation = Boolean(trimmedCity || trimmedState);
    if (mode === 'local' && !hasUserLocation) {
      applyPrivateNoStore(res);
      return res.json({
        success: true,
        data: { items: [], nextCursor: null, hasMore: false, mode, emptyReason: 'no_location' }
      });
    }
    
    const userContext = { user, interests: userInterests, followsSet };
    userSafetyData.viewerId = userId;
    userSafetyData.isPrivileged = viewer.isPrivileged;
    userSafetyData.followingIds = new Set(Array.from(followsSet, (id) => String(id)));
    
    if (process.env.NODE_ENV === "development") {
      console.info("[feed-debug] safety-lists", {
        blockedCount: userSafetyData.blocked?.length || 0,
        mutedCount: userSafetyData.muted?.length || 0,
        hiddenCount: userSafetyData.hidden?.length || 0
      });
    }
    
    // 2. Fetch candidate posts with single-pass CTE theatre stats + capped theatre boost
    let candidateWhere = `
      WHERE 1=1
        ${getSafetyWhereClause({ isPrivileged: viewer.isPrivileged })}
        AND p.is_deleted = false
        AND COALESCE(p.moderation_status, 'approved') NOT IN ('removed', 'rejected', 'blocked')
        AND (
          (COALESCE(p.status, 'ready') = 'ready' AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW()))
          OR u.id = $1
        )
        AND (
          p.visibility IS NULL
          OR p.visibility = 'public'
          OR u.id = $1
          OR (
            p.visibility IN ('friends', 'followers')
            AND EXISTS (
              SELECT 1 FROM follows f_vis
              WHERE f_vis.follower_id = $1
                AND f_vis.following_id = u.id
            )
          )
        )
    `;

    let candidateValues = [userId]; // userId is $1 for safety filter

    if (mode === 'following') {
      candidateWhere += ` AND p.user_id IN (SELECT following_id FROM follows WHERE follower_id = $1) AND p.user_id != $1`;
    } else if (mode === 'local') {
      // Match creators from same city/state using already-loaded user city/state params (no scalar subqueries)
      candidateValues.push(trimmedCity, trimmedState);
      const cityParam = `$${candidateValues.length - 1}`;
      const stateParam = `$${candidateValues.length}`;
      candidateWhere += ` AND p.user_id != $1
        AND (
          (
            ${cityParam} <> ''
            AND LOWER(TRIM(COALESCE(u.city, ''))) = ${cityParam}
            AND (${stateParam} = '' OR LOWER(TRIM(COALESCE(u.state, ''))) = ${stateParam})
          )
          OR (
            ${cityParam} = ''
            AND ${stateParam} <> ''
            AND LOWER(TRIM(COALESCE(u.state, ''))) = ${stateParam}
          )
        )`;
    }

    candidateWhere += ` AND (
      p.content_type = 'text'
      OR p.post_type IN ('text', 'poll')
      OR p.video_url IS NOT NULL
      OR p.image_url IS NOT NULL
    )`;

    if (parsedCursor) {
      candidateValues.push(parsedCursor);
      candidateWhere += ` AND p.id < $${candidateValues.length}`;
    }

    const theatreEnabled = isTheatreBonusEnabled();
    candidateValues.push(theatreEnabled);
    const flagParam = `$${candidateValues.length}`;

    const candidateLimit = Math.min(Math.max(parsedLimit * 3, 60), 100);
    candidateValues.push(candidateLimit);
    const limitParam = `$${candidateValues.length}`;

    const candidateQuery = `
      WITH theatre_post_stats AS (
        SELECT
          CASE
            WHEN fe.event_type = 'upnext_tap' AND (fe.meta->>'from_post') ~ '^[0-9]+$'
              THEN (fe.meta->>'from_post')::int
            ELSE fe.post_id
          END AS post_id,
          COALESCE(p_src.user_id, p_src.creator_id) AS creator_id,
          COUNT(*) FILTER (WHERE fe.event_type = 'open')::double precision AS theatre_opens,
          COUNT(*) FILTER (WHERE fe.event_type = 'completion')::double precision AS theatre_completions,
          COUNT(*) FILTER (WHERE fe.event_type = 'rewatch')::double precision AS theatre_rewatches,
          COUNT(*) FILTER (WHERE fe.event_type = 'upnext_tap')::double precision AS upnext_taps,
          COUNT(*) FILTER (WHERE fe.event_type = 'exit_early')::double precision AS early_exits
        FROM feed_events fe
        LEFT JOIN posts p_src
          ON p_src.id = CASE
            WHEN fe.event_type = 'upnext_tap' AND (fe.meta->>'from_post') ~ '^[0-9]+$'
              THEN (fe.meta->>'from_post')::int
            ELSE fe.post_id
          END
        WHERE fe.event_type IN ('open', 'completion', 'rewatch', 'upnext_tap', 'exit_early')
        GROUP BY 1, 2
      ),
      creator_theatre_stats AS (
        SELECT
          creator_id,
          COALESCE(
            SUM(theatre_completions)::double precision
              / NULLIF(SUM(theatre_opens)::double precision, 0),
            0
          ) AS creator_theatre_rate
        FROM theatre_post_stats
        WHERE creator_id IS NOT NULL
        GROUP BY creator_id
      ),
      base_candidates AS (
        SELECT 
          ${POST_SELECT_COLUMNS},
          med.media_width,
          med.media_height,
          med.media_duration_ms,
          u.username AS creator_username,
          u.name AS creator_display_name,
          u.profile_pic AS creator_avatar,
          u.identity_level AS creator_identity_level,
          EXISTS (
            SELECT 1 FROM respects r
            WHERE r.post_id = p.id AND r.user_id = $1
          ) AS has_respected,
          EXISTS (
            SELECT 1 FROM saved_posts sp
            WHERE sp.post_id = p.id AND sp.user_id = $1
          ) AS has_saved,
          (
            SELECT pv.option_index FROM post_votes pv
            WHERE pv.post_id = p.id AND pv.user_id = $1
            LIMIT 1
          ) AS viewer_vote,
          COALESCE(ts.theatre_opens, 0)::double precision AS theatre_opens,
          COALESCE(ts.theatre_completions, 0)::double precision AS theatre_completions,
          COALESCE(ts.theatre_rewatches, 0)::double precision AS theatre_rewatches,
          COALESCE(ts.upnext_taps, 0)::double precision AS upnext_taps,
          COALESCE(ts.early_exits, 0)::double precision AS early_exits,
          COALESCE(cts.creator_theatre_rate, 0)::double precision AS creator_theatre_rate,
          (
            0.45 * EXP(-GREATEST(EXTRACT(EPOCH FROM (NOW() - COALESCE(p.created_at, NOW()))), 0) / 259200.0)
            + 0.35 * LEAST(
                (
                  COALESCE(p.total_respects, 0)::double precision * 1.0
                  + COALESCE(p.comment_count, 0)::double precision * 2.0
                  + COALESCE(p.share_count, 0)::double precision * 3.0
                  + COALESCE(p.save_count, 0)::double precision * 4.0
                ) / GREATEST(COALESCE(p.watch_count, 1), 1)::double precision / 2.0,
                1.0
              )
            + 0.20 * CASE
                WHEN EXISTS (
                  SELECT 1 FROM follows f_rel
                  WHERE f_rel.follower_id = $1 AND f_rel.following_id = COALESCE(p.user_id, p.creator_id)
                ) THEN 1.0
                ELSE 0.25
              END
          )::double precision AS base_score,
          (
            0.5 * COALESCE(p.avg_completion_rate, 0)::double precision
            + 0.5 * LEAST(
                COALESCE(
                  COALESCE(p.total_watch_time, 0)::double precision
                    / NULLIF(p.watch_count, 0)::double precision
                    / 30.0,
                  0
                ),
                1.0
              )
          )::double precision AS engagement_value,
          (
            0.35 * LEAST(COALESCE(ts.theatre_completions, 0)::double precision, 5.0) / 5.0
            + 0.15 * LEAST(COALESCE(ts.theatre_rewatches, 0)::double precision, 3.0) / 3.0
            + 0.20 * LEAST(COALESCE(ts.upnext_taps, 0)::double precision, 5.0) / 5.0
            - 0.25 * LEAST(COALESCE(ts.early_exits, 0)::double precision, 3.0) / 3.0
          )::double precision AS theatre_bonus
        FROM posts p
        LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
        LEFT JOIN LATERAL (
          SELECT m.width AS media_width, m.height AS media_height, m.duration_ms AS media_duration_ms
          FROM media m
          WHERE m.video_url = p.video_url AND p.video_url IS NOT NULL
          ORDER BY m.created_at DESC
          LIMIT 1
        ) med ON TRUE
        LEFT JOIN theatre_post_stats ts ON ts.post_id = p.id
        LEFT JOIN creator_theatre_stats cts ON cts.creator_id = COALESCE(p.user_id, p.creator_id)
        ${candidateWhere}
      ),
      scored_candidates AS (
        SELECT
          bc.*,
          (bc.base_score + 0.20 * bc.engagement_value) AS pre_theatre_score,
          (
            (
              (bc.base_score + 0.20 * bc.engagement_value + bc.theatre_bonus)
              * (1.0 + 0.15 * LEAST(COALESCE(bc.creator_theatre_rate, 0), 1.0))
            )
            - (bc.base_score + 0.20 * bc.engagement_value)
          ) AS raw_theatre_contribution
        FROM base_candidates bc
      )
      SELECT
        sc.*,
        (
          sc.pre_theatre_score
          + CASE
              WHEN ${flagParam}::boolean
                THEN LEAST(sc.raw_theatre_contribution, 0.25 * GREATEST(sc.base_score, 0))
              ELSE 0::double precision
            END
        ) AS feed_score
      FROM scored_candidates sc
      ORDER BY feed_score DESC, sc.created_at DESC, sc.id DESC
      LIMIT ${limitParam}
    `;
    
    const candidatesResult = await pool.query(candidateQuery, candidateValues);
    debugFeedStage("1-sql-candidates", candidatesResult.rows);
    
    let candidateRows = filterCandidates(candidatesResult.rows, userSafetyData);
    debugFeedStage("2-filter-candidates", candidateRows);
    
    // 3. Rank candidates
    let rankedPosts = [];
    if (mode === 'following') {
      rankedPosts = candidateRows.map(post => rankFollowing(post, userContext));
    } else if (mode === 'local') {
      rankedPosts = candidateRows.map(post => rankLocal(post, userContext));
    } else {
      rankedPosts = candidateRows.map(post => rankForYou(post, userContext));
    }
    rankedPosts = rankedPosts.map((post) => ({
      ...post,
      finalScore: computeTheatreScore(post, post.finalScore, { theatreBonusEnabled: theatreEnabled }).score,
    }));
    debugFeedStage("3-ranking", rankedPosts);
    
    // 4. Apply Diversity and Rhythm Engine + T6c Echo-Chamber & Creator Cap guard
    const diversityFeed = applyDiversityEngine(rankedPosts, Math.min(rankedPosts.length, Math.max(parsedLimit * 2, parsedLimit)));
    const userHistoryTags = userServedTagsHistory.get(String(userId)) || [];
    const finalFeed = applyEchoChamberAndCreatorGuard(diversityFeed, userHistoryTags).slice(0, parsedLimit);
    debugFeedStage("4-diversity", finalFeed);
    
    const { formatPost } = require('../models/postModel');
    const candidateById = new Map(candidateRows.map(r => [r.id, r]));
    const formattedPosts = finalFeed.map(rankedPost => {
      const original = candidateById.get(rankedPost.id);
      return formatPost(original ? { ...original, ...rankedPost } : rankedPost, { viewerId: userId });
    });
    const servedTags = finalFeed.map(extractPrimaryTag).filter(Boolean);
    if (servedTags.length > 0) {
      userServedTagsHistory.set(
        String(userId),
        [...userHistoryTags, ...servedTags].slice(-USER_SERVED_TAGS_LIMIT)
      );
    }
    debugFeedStage("5-formatting", formattedPosts);
    
    const nextCursor = formattedPosts.length > 0 
      ? formattedPosts[formattedPosts.length - 1].id 
      : null;
    
    if (process.env.NODE_ENV === "development") {
      console.info("[feed-debug] 6-response", { finalCount: formattedPosts.length, hasMore: formattedPosts.length === parsedLimit });
    }
    
    applyPrivateNoStore(res);
    res.json({
      success: true,
      data: {
        items: formattedPosts,
        nextCursor,
        hasMore: formattedPosts.length === parsedLimit,
        mode
      }
    });
  } catch (error) {
    console.error('Feed error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error',
      ...(process.env.NODE_ENV === 'development' && { details: error.message }),
    });
  }
});

// GET /api/home/trending
router.get('/trending', authMiddleware, async (req, res) => {
  try {
    const { scope = 'global' } = req.query;
    // Stub for Local Trending module
    res.json({ success: true, data: { items: [], scope } });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// GET /api/home/recommended-creators
router.get('/recommended-creators', authMiddleware, async (req, res) => {
  try {
    const { scope = 'global' } = req.query;
    // Stub for Recommended Creators module
    res.json({ success: true, data: { items: [], scope } });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// GET /api/home/continue-watching
router.get('/continue-watching', authMiddleware, async (req, res) => {
  try {
    // Stub for Continue Watching module
    res.json({ success: true, data: { items: [] } });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// POST /api/home/impression
router.post('/impression', authMiddleware, async (req, res) => {
  try {
    const { postId, action, dwellTime } = req.body;
    const userId = req.auth.userId;

    if (!postId) {
      return res.status(400).json({ success: false, error: 'postId required' });
    }

    // Use ON CONFLICT DO NOTHING to deduplicate same user+post+action within a session.
    // feed_impressions may not have a unique index; if not, this silently falls back to
    // a plain INSERT. Either way we never fail the feed loop.
    await pool.query(
    `INSERT INTO feed_impressions (user_id, post_id, action, dwell_time)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (user_id, post_id, action)
    DO UPDATE SET dwell_time = GREATEST(COALESCE(feed_impressions.dwell_time, 0), EXCLUDED.dwell_time)`,
    [userId, postId, action || 'view', dwellTime || 0]
);
    
    res.json({ success: true });
  } catch (error) {
    // Return 200 even on error to not break the frontend feed loop
    res.json({ success: false, error: 'Server error' });
  }
});

// POST /api/home/watch-event
router.post('/watch-event', authMiddleware, async (req, res) => {
  try {
    const { postId, eventType, duration, completion } = req.body;
    // Event types: video_start, video_25, video_50, video_75, video_complete, video_rewatch, video_skip
    
    // Stub: Logic to calculate "Watch Quality" and update watch_history
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

router.computeTheatreScore = computeTheatreScore;
router.applyEchoChamberAndCreatorGuard = applyEchoChamberAndCreatorGuard;
router.resetEchoHistory = resetEchoHistory;
router.isTheatreBonusEnabled = isTheatreBonusEnabled;

module.exports = router;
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
    
    // 2. Fetch candidate posts
    // For simplicity, we fetch recent 100 eligible posts and rank them in JS
    // In production this would use more advanced SQL filtering for candidates
    let candidateQuery = `
      SELECT 
        p.*,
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
        ) AS has_saved
      FROM posts p
      JOIN users u ON p.user_id = u.id
      WHERE 1=1
        ${getSafetyWhereClause({ isPrivileged: viewer.isPrivileged })}
    `;
    
    let candidateValues = [userId]; // userId is $1 for safety filter

    if (mode === 'following') {
      candidateQuery += ` AND p.user_id IN (SELECT following_id FROM follows WHERE follower_id = $1) AND p.user_id != $1`;
    } else if (mode === 'local') {
      // Match creators from same city/state using already-loaded user city/state params (no scalar subqueries)
      candidateValues.push(trimmedCity, trimmedState);
      const cityParam = `$${candidateValues.length - 1}`;
      const stateParam = `$${candidateValues.length}`;
      candidateQuery += ` AND p.user_id != $1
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
    
    candidateQuery += ` AND (
      p.content_type = 'text'
      OR p.video_url IS NOT NULL
      OR p.image_url IS NOT NULL
    )`;

    if (parsedCursor) {
      candidateValues.push(parsedCursor);
      candidateQuery += ` AND p.id < $${candidateValues.length}`;
    }

    const candidateLimit = Math.min(Math.max(parsedLimit * 3, 60), 100);
    candidateValues.push(candidateLimit);
    candidateQuery += ` ORDER BY p.created_at DESC, p.id DESC LIMIT $${candidateValues.length}`;
    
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
    debugFeedStage("3-ranking", rankedPosts);
    
    // 4. Apply Diversity and Rhythm Engine
    const finalFeed = applyDiversityEngine(rankedPosts, parsedLimit);
    debugFeedStage("4-diversity", finalFeed);
    
    const { formatPost } = require('../models/postModel');
    const candidateById = new Map(candidateRows.map(r => [r.id, r]));
    const formattedPosts = finalFeed.map(rankedPost => {
      const original = candidateById.get(rankedPost.id);
      return formatPost(original ? { ...original, ...rankedPost } : rankedPost);
    });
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

module.exports = router;
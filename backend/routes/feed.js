const express = require("express");
const router = express.Router();
const authMiddleware = require("../middleware/auth");
const { rankFeedPosts } = require("../utils/feedRanker");
const { loadUserSafetyLists, filterCandidates, getSafetyWhereClause } = require("../utils/safetyFilter");
const { getVelocity } = require("../utils/engagementVelocity");
const { formatPost } = require("../models/postModel");
const { applyPrivateNoStore, getViewerFromReq } = require("../utils/visibility");
const { isReelPost, isTheatrePost } = require("../utils/contentClassification");

// ────────────────────────────────────────────────────────
// ROUTES
// ────────────────────────────────────────────────────────

router.get("/", authMiddleware, async (req, res) => {
  applyPrivateNoStore(res);
  try {
    const pool = req.app.get("db");
    const viewer = getViewerFromReq(req);
    const userId = viewer.userId;
    
    const limit = Math.min(parseInt(req.query.limit) || 20, 50);
    const offset = parseInt(req.query.offset) || 0;
    
    // 1. Fetch user profile
    const userQuery = await pool.query(`SELECT * FROM users WHERE id = $1`, [userId]);
    if (userQuery.rows.length === 0) {
      return res.status(401).json({ success: false, error: "Invalid user session" });
    }
    
    const rawUser = userQuery.rows[0];
    // Map to expected format by feedRanker
    const user = {
      id: rawUser.id,
      name: rawUser.name,
      username: rawUser.username,
      respectedVideos: rawUser.respected_videos || [],
      savedPosts: rawUser.saved_posts || [],
      following: rawUser.following || [],
      watchedPosts: rawUser.watched_posts || [],
      favoriteTags: rawUser.favorite_tags || {},
      favoriteCreators: rawUser.favorite_creators || {},
      favoriteCategories: rawUser.favorite_categories || {},
      preferredVideoLength: rawUser.preferred_video_length || null,
      preferredLanguage: rawUser.preferred_language || null,
      watchSignals: rawUser.watch_signals || []
    };

    // 2. Fetch safety lists
    const userSafetyData = await loadUserSafetyLists(pool, userId);
    userSafetyData.viewerId = userId;
    userSafetyData.isPrivileged = viewer.isPrivileged;

    // 3. Fetch up to 100 candidate posts with SQL safety filter
    const candidatesQuery = `
      SELECT 
        p.*,
        med.media_width,
        med.media_height,
        med.media_duration_ms,
        COALESCE(u.current_badge, 'new') AS creator_badge,
        u.id AS creator_id,
        u.name AS creator_name,
        u.name AS creator_display_name,
        u.username AS creator_username,
        u.profile_pic AS creator_avatar,
        u.identity_level AS creator_identity_level,
        u.is_protected AS creator_is_protected,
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
        ) AS viewer_vote
      FROM posts p
      LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
      LEFT JOIN LATERAL (
        SELECT m.width AS media_width, m.height AS media_height, m.duration_ms AS media_duration_ms
        FROM media m
        WHERE m.video_url = p.video_url AND p.video_url IS NOT NULL
        ORDER BY m.created_at DESC
        LIMIT 1
      ) med ON TRUE
      WHERE 1=1
        ${getSafetyWhereClause({ isPrivileged: viewer.isPrivileged })}
      ORDER BY p.created_at DESC
      LIMIT 100
    `;
    
    let candidatesResult;
    try {
      candidatesResult = await pool.query(candidatesQuery, [userId]);
    } catch (error) {
      console.error('Feed DB error:', error);
      // Return empty feed instead of 500
      return res.json({
        success: true,
        posts: [],
        pagination: { limit, offset, count: 0, hasMore: false }
      });
    }
    let candidates = candidatesResult.rows;

    // 4. Apply post-query safety filters
    candidates = filterCandidates(candidates, userSafetyData);

    if (candidates.length === 0) {
      return res.json({
        success: true,
        posts: [],
        pagination: {
          limit,
          offset,
          count: 0,
          hasMore: false
        }
      });
    }

    // Use formatPost for consistent content_type normalization and viewer-aware count hiding
    candidates = candidates.map((row) => formatPost(row, { viewerId: userId }));

    // 5. Get user velocity from Redis
    const velocity = await getVelocity(userId);
    user.velocity = velocity;

    // 6. Call rankFeedPosts
    const rankedPosts = await rankFeedPosts(candidates, user, limit, { 
      includeDebugScore: false, 
      allowRewatch: true 
    });

    // 7. Strip proprietary ranking metadata before sending to client
    const sanitizedPosts = rankedPosts.map(post => {
      const { finalScore, scoreBreakdown, velocity, baseScore, ...safePost } = post;
      return safePost;
    });

    return res.json({
      success: true,
      posts: sanitizedPosts,
      pagination: {
        limit,
        offset,
        count: sanitizedPosts.length,
        hasMore: candidates.length === 100
      }
    });
  } catch (error) {
    console.error("GET /feed error:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load feed",
      details: process.env.NODE_ENV === "development" ? error.message : undefined
    });
  }
});

// Shared helper for /api/feed/reels and /api/feed/theatre
async function handleTypedVideoFeed(req, res, feedKind) {
  applyPrivateNoStore(res);
  try {
    const pool = req.app.get("db");
    const viewer = getViewerFromReq(req);
    const userId = viewer.userId;

    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);

    const userQuery = await pool.query(`SELECT * FROM users WHERE id = $1`, [userId]);
    if (userQuery.rows.length === 0) {
      return res.status(401).json({ success: false, error: "Invalid user session" });
    }

    const rawUser = userQuery.rows[0];
    const user = {
      id: rawUser.id,
      name: rawUser.name,
      username: rawUser.username,
      respectedVideos: rawUser.respected_videos || [],
      savedPosts: rawUser.saved_posts || [],
      following: rawUser.following || [],
      watchedPosts: rawUser.watched_posts || [],
      favoriteTags: rawUser.favorite_tags || {},
      favoriteCreators: rawUser.favorite_creators || {},
      favoriteCategories: rawUser.favorite_categories || {},
      preferredVideoLength: rawUser.preferred_video_length || null,
      preferredLanguage: rawUser.preferred_language || null,
      watchSignals: rawUser.watch_signals || [],
    };

    const userSafetyData = await loadUserSafetyLists(pool, userId);
    userSafetyData.viewerId = userId;
    userSafetyData.isPrivileged = viewer.isPrivileged;

    const isReels = feedKind === "reels";
    const typeFilterClause = isReels
      ? `
        AND COALESCE(p.post_type, 'video') = 'video'
        AND p.video_url IS NOT NULL
        AND COALESCE(p.content_type, 'video') NOT IN ('long_form', 'photo', 'image', 'carousel', 'text', 'poll')
        AND NOT (COALESCE(p.content_type, '') = 'video' AND COALESCE(p.type, '') = 'home')
        AND (p.duration IS NULL OR p.duration <= 90)
        AND (med.media_duration_ms IS NULL OR med.media_duration_ms <= 90000)
        AND (
          med.media_width IS NULL
          OR med.media_height IS NULL
          OR med.media_height = 0
          OR (med.media_width::double precision / med.media_height::double precision) <= 0.8
        )
      `
      : `
        AND COALESCE(p.post_type, 'video') = 'video'
        AND p.video_url IS NOT NULL
        AND COALESCE(p.content_type, 'video') NOT IN ('reel', 'photo', 'image', 'carousel', 'text', 'poll')
        AND NOT (COALESCE(p.content_type, '') = 'video' AND COALESCE(p.type, '') = 'home')
        AND (
          p.content_type = 'long_form'
          OR (
            med.media_width IS NOT NULL
            AND med.media_height IS NOT NULL
            AND med.media_height > 0
            AND (med.media_width::double precision / med.media_height::double precision) >= 1.2
          )
        )
      `;

    const candidatesQuery = `
      SELECT 
        p.*,
        med.media_width,
        med.media_height,
        med.media_duration_ms,
        COALESCE(u.current_badge, 'new') AS creator_badge,
        u.id AS creator_id,
        u.name AS creator_name,
        u.name AS creator_display_name,
        u.username AS creator_username,
        u.profile_pic AS creator_avatar,
        u.identity_level AS creator_identity_level,
        u.is_protected AS creator_is_protected,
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
        ) AS viewer_vote
      FROM posts p
      LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
      LEFT JOIN LATERAL (
        SELECT m.width AS media_width, m.height AS media_height, m.duration_ms AS media_duration_ms
        FROM media m
        WHERE m.video_url = p.video_url AND p.video_url IS NOT NULL
        ORDER BY m.created_at DESC
        LIMIT 1
      ) med ON TRUE
      WHERE 1=1
        ${getSafetyWhereClause({ isPrivileged: viewer.isPrivileged })}
        ${typeFilterClause}
      ORDER BY p.created_at DESC
      LIMIT 100
    `;

    let candidatesResult;
    try {
      candidatesResult = await pool.query(candidatesQuery, [userId]);
    } catch (error) {
      console.error(`Feed ${feedKind} DB error:`, error);
      return res.json({
        success: true,
        posts: [],
        pagination: { limit, offset, count: 0, hasMore: false },
      });
    }

    let candidates = filterCandidates(candidatesResult.rows, userSafetyData)
      .filter((row) => (isReels ? isReelPost(row) : isTheatrePost(row)))
      .map((row) => formatPost(row, { viewerId: userId }));

    if (candidates.length === 0) {
      return res.json({
        success: true,
        posts: [],
        pagination: { limit, offset, count: 0, hasMore: false },
      });
    }

    const velocity = await getVelocity(userId);
    user.velocity = velocity;

    const rankedPosts = await rankFeedPosts(candidates, user, limit, {
      includeDebugScore: false,
      allowRewatch: true,
    });

    const sanitizedPosts = rankedPosts
      .filter((post) => (isReels ? isReelPost(post) : isTheatrePost(post)))
      .map((post) => {
        const { finalScore, scoreBreakdown, velocity: _v, baseScore, ...safePost } = post;
        return safePost;
      });

    return res.json({
      success: true,
      posts: sanitizedPosts,
      pagination: {
        limit,
        offset,
        count: sanitizedPosts.length,
        hasMore: candidates.length === 100,
      },
    });
  } catch (error) {
    console.error(`GET /feed/${feedKind} error:`, error);
    return res.status(500).json({
      success: false,
      error: "Failed to load feed",
      details: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
}

router.get("/reels", authMiddleware, (req, res) => handleTypedVideoFeed(req, res, "reels"));

router.get("/theatre", authMiddleware, (req, res) => handleTypedVideoFeed(req, res, "theatre"));

// WebSocket endpoint for realtime updates
router.get("/stream", async (req, res) => {
  res.json({
    success: true,
    message: "WebSocket endpoint for realtime feed updates",
    endpoint: "/ws/feed"
  });
});

module.exports = router;
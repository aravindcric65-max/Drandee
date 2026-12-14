const express = require("express");
const authMiddleware = require("../middleware/auth");
const {
  applyPrivateNoStore,
  getViewerFromReq,
  buildVisibilityPredicate,
} = require("../utils/visibility");

module.exports = (pool) => {
  const router = express.Router();

  // Rate limiting
  const rateLimits = {
    MAX_DISCOVER_REQUESTS_PER_MINUTE: 60,
    userRequests: new Map(),
  };

  const checkRateLimit = (userId) => {
    const now = Date.now();
    const userReqs = rateLimits.userRequests.get(userId) || [];
    const recentReqs = userReqs.filter(t => now - t < 60000);

    if (recentReqs.length >= rateLimits.MAX_DISCOVER_REQUESTS_PER_MINUTE) {
      return false;
    }

    recentReqs.push(now);
    rateLimits.userRequests.set(userId, recentReqs);
    return true;
  };

  const formatCreator = (row) => ({
    id: row.id,
    name: row.name,
    username: row.username,
    avatar: row.avatar_url,
    bio: row.bio,
    followerCount: parseInt(row.follower_count || 0, 10),
    postCount: parseInt(row.post_count || 0, 10),
    isVerified: row.is_verified,
  });

  const formatHashtag = (row) => ({
    id: row.id,
    tag: row.tag,
    postCount: row.post_count,
    velocityScore: row.velocity_score,
    trendingRank: row.trending_rank,
  });

  /*
   * GET /api/discover/hashtags - Trending hashtags
   */
  router.get("/hashtags", authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      const limit = Math.min(parseInt(req.query.limit) || 20, 50);

      // Rate limit check
      if (!checkRateLimit(userId)) {
        return res.status(429).json({
          success: false,
          error: "Too many requests. Please slow down.",
        });
      }

      const result = await pool.query(
        `SELECT
          id,
          tag,
          post_count,
          velocity_score,
          trending_rank
         FROM hashtags
         WHERE post_count > 0
         ORDER BY velocity_score DESC, post_count DESC
         LIMIT $1`,
        [limit]
      );

      return res.json({
        success: true,
        hashtags: result.rows.map(formatHashtag),
      });
    } catch (err) {
      console.error("Get trending hashtags error:", err.message);
      return res.status(500).json({
        success: false,
        error: "Server error",
      });
    }
  });

  /*
   * GET /api/discover/creators - Suggested creators
   * NOTE (Batch 5): this query aggregates the full follows/posts tables per request
   * and orders "emerging" by follower count ASC. Fix deferred, do not change here.
   */
  router.get("/creators", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const limit = Math.min(parseInt(req.query.limit) || 20, 50);
      const type = req.query.type || "emerging"; // emerging, similar, top

      // Rate limit check
      if (!checkRateLimit(userId)) {
        return res.status(429).json({
          success: false,
          error: "Too many requests. Please slow down.",
        });
      }

      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: null,
        isPrivileged: viewer.isPrivileged,
        checkPostPrivate: false,
      });

      let query;
      const params = [userId, limit];

      if (type === "emerging") {
        // Emerging creators (good engagement, smaller following)
        query = `
          SELECT
            u.id,
            u.name,
            u.username,
            u.profile_pic AS avatar_url,
            u.bio,
            u.is_verified,
            COALESCE(fc.follower_count, 0) AS follower_count,
            COALESCE(pc.post_count, 0) AS post_count
          FROM users u
          LEFT JOIN (
            SELECT following_id, COUNT(*) AS follower_count FROM follows GROUP BY following_id
          ) fc ON fc.following_id = u.id
          LEFT JOIN (
            SELECT user_id, COUNT(*) AS post_count FROM posts WHERE is_deleted = false GROUP BY user_id
          ) pc ON pc.user_id = u.id
          WHERE u.id != $1
            AND u.account_status = 'ACTIVE'
            AND ${visPredicate}
          ORDER BY COALESCE(fc.follower_count, 0) ASC
          LIMIT $2
        `;
      } else if (type === "top") {
        // Top creators (high follower count)
        query = `
          SELECT
            u.id,
            u.name,
            u.username,
            u.profile_pic AS avatar_url,
            u.bio,
            u.is_verified,
            COALESCE(fc.follower_count, 0) AS follower_count,
            COALESCE(pc.post_count, 0) AS post_count
          FROM users u
          LEFT JOIN (
            SELECT following_id, COUNT(*) AS follower_count FROM follows GROUP BY following_id
          ) fc ON fc.following_id = u.id
          LEFT JOIN (
            SELECT user_id, COUNT(*) AS post_count FROM posts WHERE is_deleted = false GROUP BY user_id
          ) pc ON pc.user_id = u.id
          WHERE u.id != $1
            AND u.account_status = 'ACTIVE'
            AND ${visPredicate}
          ORDER BY COALESCE(fc.follower_count, 0) DESC
          LIMIT $2
        `;
      } else {
        // Suggested creators
        query = `
          SELECT
            u.id,
            u.name,
            u.username,
            u.profile_pic AS avatar_url,
            u.bio,
            u.is_verified,
            COALESCE(fc.follower_count, 0) AS follower_count,
            COALESCE(pc.post_count, 0) AS post_count
          FROM users u
          LEFT JOIN (
            SELECT following_id, COUNT(*) AS follower_count FROM follows GROUP BY following_id
          ) fc ON fc.following_id = u.id
          LEFT JOIN (
            SELECT user_id, COUNT(*) AS post_count FROM posts WHERE is_deleted = false GROUP BY user_id
          ) pc ON pc.user_id = u.id
          WHERE u.id != $1
            AND u.account_status = 'ACTIVE'
            AND ${visPredicate}
          ORDER BY u.id DESC
          LIMIT $2
        `;
      }

      const result = await pool.query(query, params);

      return res.json({
        success: true,
        creators: result.rows.map(formatCreator),
        type,
      });
    } catch (err) {
      console.error("Get creators error:", err.message);
      return res.status(500).json({
        success: false,
        error: "Server error",
      });
    }
  });

  return router;
};

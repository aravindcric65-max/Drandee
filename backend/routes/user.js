const express = require("express");
const authMiddleware = require("../middleware/auth");
const { sendNotification } = require("../utils/notify");
const { NOTIFICATION_TYPES, createNotification } = require("../utils/notificationService");
const { normalizeMediaUrl } = require("../utils/mediaUrl");
const { usernameCheckLimiter, followRequestLimiter } = require("../utils/rateLimiters");
const { validateUsername, normalizeUsername, findAvailableUsernameSuggestions } = require("../utils/usernameRules");
const {
  applyPrivateNoStore,
  getViewerFromReq,
  resolveOptionalViewer,
  buildVisibilityPredicate,
  canViewerSeeUser,
  buildProtectedProfileShell,
  isMissingFollowRequestsSchemaError,
} = require("../utils/visibility");
const { formatPost, POST_SELECT_COLUMNS } = require("../models/postModel");

const router = express.Router();

module.exports = (pool, velocityTracker = null) => {
  /*
   * GET /api/user/profile
   * Own profile
   */
  router.get("/profile", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const userId = req.auth.userId;

      const result = await pool.query(
        `
        SELECT
          u.id,
          u.name,
          u.username,
          u.email,
          u.bio,
          u.profile_pic,
          u.gender,
          u.niche,
          u.birthday,
          u.phone,
          u.frame_style,
          u.city,
          u.state,
          u.country,
          u.role,
          u.is_protected,
          u.current_badge,
          u.joined_since,
          u.star_friends,
          u.identity_level,
          u.current_streak,
          u.avg_dopamine_score,
          u.current_velocity_score,
          u.peak_velocity_24h,
          u.avg_velocity_7d,
          u.total_watch_time,
          u.profile_theme,
          u.tier,
          u.is_verified,
          u.featured_posts,
          u.custom_badges,
          u.onboarding_completed,
          u.username_set,
          u.interests,

          (
            SELECT COUNT(*)
            FROM follows f
            WHERE f.following_id = u.id
          ) AS followers_count,

          (
            SELECT COUNT(*)
            FROM follows f
            WHERE f.follower_id = u.id
          ) AS following_count,

          (
            SELECT COALESCE(SUM(p.total_respects), 0)
            FROM posts p
            WHERE COALESCE(p.user_id, p.creator_id) = u.id AND p.is_deleted = false
          ) AS total_respects

        FROM users u
        WHERE u.id = $1
        `,
        [userId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "User not found",
        });
      }

      const userRow = result.rows[0];

      let realTimeVelocity = null;

      if (
        velocityTracker &&
        typeof velocityTracker.calculateVelocity === "function"
      ) {
        realTimeVelocity =
          velocityTracker.calculateVelocity(userId);
      }

      return res.json({
        success: true,
        user: formatUser(userRow),
        velocity: realTimeVelocity,
      });
    } catch (err) {
      console.error("GET /profile error:", err);
      return res.status(500).json({
        error: "Server error",
      });
    }
  });

  // POST /onboarding
  router.post("/onboarding", authMiddleware, async (req, res) => {
    const userId = req.auth.userId;
    // Guard: authMiddleware sets userId: null when the Firebase UID has no Drandee
    // row yet (firebase-login did not complete or the INSERT failed). Fail explicitly
    // so the client gets a clear 403 instead of a silent 500 from formatUser(undefined).
    if (!userId) {
      return res.status(403).json({
        success: false,
        error: 'Account not set up. Please complete registration.',
        code: 'ACCOUNT_NOT_FOUND',
      });
    }
    let { username, name, bio, profilePic, interests, complete } = req.body || {};

    try {
      const updateFields = [];
      const values = [];
      let valIdx = 1;

      if (username !== undefined) {
        const requestedNorm = normalizeUsername(username);
        const currentUserRes = await pool.query(
          "SELECT username FROM users WHERE id = $1 LIMIT 1",
          [userId]
        );
        if (!currentUserRes.rows[0]) {
          return res.status(403).json({
            success: false,
            error: 'Account not set up. Please complete registration.',
            code: 'ACCOUNT_NOT_FOUND',
          });
        }
        const currentNorm = normalizeUsername(currentUserRes.rows[0].username);
        const isUnchangedCurrent = requestedNorm !== "" && requestedNorm === currentNorm;

        if (!isUnchangedCurrent) {
          const validation = validateUsername(username);
          if (!validation.valid) {
            return res.status(400).json({
              success: false,
              code: validation.reason === "reserved" ? "RESERVED_USERNAME" : "INVALID_USERNAME",
              message: validation.error,
            });
          }
          username = validation.normalized;

          const check = await pool.query(
            "SELECT id FROM users WHERE LOWER(username) = $1 AND id != $2",
            [username, userId]
          );
          if (check.rows.length > 0) {
            return res.status(409).json({
              success: false,
              code: "USERNAME_TAKEN",
              message: "That username is already taken.",
            });
          }

          updateFields.push(`username = $${valIdx++}`);
          updateFields.push(`username_set = true`);
          values.push(username);
        }
      }

      if (typeof name === "string") {
        const cleanName = name.trim().slice(0, 50);
        if (cleanName) {
          updateFields.push(`name = $${valIdx++}`);
          values.push(cleanName);
        }
      }

      if (typeof bio === "string") {
        const cleanBio = bio.trim().slice(0, 150);
        updateFields.push(`bio = $${valIdx++}`);
        values.push(cleanBio);
      }

      if (typeof profilePic === "string") {
        const cleanPic = profilePic.trim();
        if (cleanPic && (/^https?:\/\//i.test(cleanPic) || cleanPic.startsWith("/"))) {
          updateFields.push(`profile_pic = $${valIdx++}`);
          values.push(cleanPic);
        }
      }

      if (interests !== undefined) {
        if (Array.isArray(interests)) {
          const cleanInterests = interests
            .map((item) => String(item || "").trim().slice(0, 50))
            .filter(Boolean)
            .slice(0, 20);
          updateFields.push(`interests = $${valIdx++}::jsonb`);
          values.push(JSON.stringify(cleanInterests));
        }
      }

      if (complete === true) {
        updateFields.push(`onboarding_completed = true`);
      }

      if (updateFields.length > 0) {
        updateFields.push(`updated_at = NOW()`);
        values.push(userId);
        await pool.query(
          `UPDATE users SET ${updateFields.join(", ")} WHERE id = $${valIdx}`,
          values
        );
      }

      const updated = await pool.query(`SELECT * FROM users WHERE id = $1`, [userId]);
      if (!updated.rows[0]) {
        return res.status(500).json({
          success: false,
          error: 'Account not found after update. Please try again.',
          code: 'ACCOUNT_NOT_FOUND',
        });
      }
      return res.json({ success: true, user: formatUser(updated.rows[0]) });

    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({
          success: false,
          code: "USERNAME_TAKEN",
          message: "That username is already taken.",
        });
      }
      console.error("POST /onboarding error:", err);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  // GET /check-username
  router.get("/check-username", authMiddleware, usernameCheckLimiter, async (req, res) => {
    try {
      const userId = req.auth.userId;
      // Guard: authMiddleware sets userId: null when the Firebase UID has no Drandee row.
      // Without this guard, `id != NULL` in the SQL query never matches any row,
      // causing the user's own auto-generated username to be reported as taken.
      if (!userId) {
        return res.status(403).json({
          success: false,
          available: false,
          reason: 'account_not_found',
          suggestions: [],
          error: 'Account not set up. Please complete registration.',
          code: 'ACCOUNT_NOT_FOUND',
        });
      }
      const rawUsername = req.query.username;
      const requestedNorm = normalizeUsername(rawUsername);
      if (requestedNorm) {
        const currentUserRes = await pool.query(
          "SELECT username FROM users WHERE id = $1 LIMIT 1",
          [userId]
        );
        const currentNorm = normalizeUsername(currentUserRes.rows[0]?.username);
        if (currentNorm && requestedNorm === currentNorm) {
          return res.json({ available: true, reason: "current", suggestions: [] });
        }
      }

      const validation = validateUsername(rawUsername);
      if (!validation.valid) {
        const suggestions =
          validation.reason === "reserved"
            ? await findAvailableUsernameSuggestions(pool, validation.normalized, 3)
            : [];
        return res.json({
          available: false,
          reason: validation.reason,
          error: validation.error,
          suggestions,
        });
      }

      const clean = validation.normalized;
      const check = await pool.query(
        "SELECT id FROM users WHERE LOWER(username) = $1 AND id != $2",
        [clean, userId]
      );
      if (check.rows.length > 0) {
        const suggestions = await findAvailableUsernameSuggestions(pool, clean, 3);
        return res.json({
          available: false,
          reason: 'taken',
          suggestions,
        });
      }
      return res.json({ available: true, reason: null, suggestions: [] });
    } catch (err) {
      return res.status(500).json({ available: false, reason: 'error', suggestions: [] });
    }
  });

  // PUT /api/user/location — Save approximate city & region only (never precise coordinates)
  router.put("/location", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const userId = req.auth.userId;
      if (!userId) {
        return res.status(401).json({ success: false, error: "Authentication required" });
      }
      const rawCity = req.body?.city;
      const rawState = req.body?.state;
      const clear = Boolean(req.body?.clearLocation);
      const city = clear ? null : (typeof rawCity === "string" ? rawCity.trim().slice(0, 50) : null) || null;
      const state = clear ? null : (typeof rawState === "string" ? rawState.trim().slice(0, 50) : null) || null;

      const updated = await pool.query(
        `UPDATE users
         SET city = $1, state = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING id, city, state`,
        [city, state, userId]
      );
      if (updated.rows.length === 0) {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      const row = updated.rows[0];
      return res.json({
        success: true,
        location: {
          city: row.city || "",
          state: row.state || "",
        },
      });
    } catch (err) {
      console.error("PUT /location error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  /*
   * GET /api/user/saved-posts
   * Fetch all saved non-video posts for the authenticated user
   */
  
  /*
   * GET /api/user/respected
   * Fetch all visible posts respected by the authenticated viewer
   */
  router.get("/respected", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });
      const result = await pool.query(
        `
        SELECT
          ${POST_SELECT_COLUMNS},
          med.media_width,
          med.media_height,
          u.username AS creator_username,
          u.name AS creator_display_name,
          u.profile_pic AS creator_avatar,
          u.identity_level AS creator_identity_level,
          true AS has_respected,
          EXISTS (
            SELECT 1 FROM saved_posts sp
            WHERE sp.post_id = p.id AND sp.user_id = $1
          ) AS has_saved,
          EXISTS (
            SELECT 1 FROM follows f
            WHERE f.follower_id = $1 AND f.following_id = COALESCE(p.user_id, p.creator_id)
          ) AS is_following_creator,
          (
            SELECT pv.option_index FROM post_votes pv
            WHERE pv.post_id = p.id AND pv.user_id = $1
            LIMIT 1
          ) AS viewer_vote
        FROM respects r
        JOIN posts p ON r.post_id = p.id
        LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
        LEFT JOIN LATERAL (
          SELECT m.width AS media_width, m.height AS media_height
          FROM media m
          WHERE m.video_url = p.video_url AND p.video_url IS NOT NULL
          ORDER BY m.created_at DESC
          LIMIT 1
        ) med ON TRUE
        WHERE r.user_id = $1
          AND p.is_deleted = false
          AND ${visPredicate}
        ORDER BY r.created_at DESC
        LIMIT 50
        `,
        [viewer.userId]
      );
      const posts = result.rows
        .map((row) => formatPost(row, { viewerId: viewer.userId }))
        .filter(Boolean);
      return res.json({ success: true, posts, data: posts });
    } catch (err) {
      console.error("User respected error:", err);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  /*
   * GET /api/user/respected-posts
   */
  router.get("/respected-posts", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });
      const result = await pool.query(
        `SELECT p.id, p.caption, p.image_url AS "imageUrl", p.video_url AS "videoUrl", p.content_type AS "contentType", p.type, p.total_respects AS "totalRespects", p.comment_count AS "comments", p.created_at AS "createdAt", u.username AS "creatorUsername", u.name AS "creatorName", u.profile_pic AS "creatorProfilePic"
        FROM respects r
        JOIN posts p ON r.post_id = p.id
        JOIN users u ON p.user_id = u.id
        WHERE r.user_id = $1 AND p.is_deleted = false AND (COALESCE(p.type, '') != 'video' AND COALESCE(p.content_type, '') != 'video' AND p.video_url IS NULL) AND ${visPredicate}
        ORDER BY r.created_at DESC LIMIT 50`,
        [req.auth.userId]
      );
      return res.json({ success: true, data: result.rows });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ success: false });
    }
  });

  /*
   * GET /api/user/respected-videos
   */
  router.get("/respected-videos", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });
      const result = await pool.query(
        `SELECT p.id, p.caption, p.image_url AS "imageUrl", p.video_url AS "videoUrl", p.content_type AS "contentType", p.type, p.total_respects AS "totalRespects", p.comment_count AS "comments", p.created_at AS "createdAt", u.username AS "creatorUsername", u.name AS "creatorName", u.profile_pic AS "creatorProfilePic"
        FROM respects r
        JOIN posts p ON r.post_id = p.id
        JOIN users u ON p.user_id = u.id
        WHERE r.user_id = $1 AND p.is_deleted = false AND (p.type = 'video' OR p.content_type = 'video' OR p.video_url IS NOT NULL) AND ${visPredicate}
        ORDER BY r.created_at DESC LIMIT 50`,
        [req.auth.userId]
      );
      return res.json({ success: true, data: result.rows });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ success: false });
    }
  });

  /*
   * GET /api/user/commented-posts
   */
  router.get("/commented-posts", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });
      const result = await pool.query(
        `SELECT DISTINCT p.id, p.caption, p.image_url AS "imageUrl", p.video_url AS "videoUrl", p.content_type AS "contentType", p.type, p.total_respects AS "totalRespects", p.comment_count AS "comments", p.created_at AS "createdAt", u.username AS "creatorUsername", u.name AS "creatorName", u.profile_pic AS "creatorProfilePic"
        FROM comments c
        JOIN posts p ON c.post_id = p.id
        JOIN users u ON p.user_id = u.id
        WHERE c.user_id = $1 AND p.is_deleted = false AND (COALESCE(p.type, '') != 'video' AND COALESCE(p.content_type, '') != 'video' AND p.video_url IS NULL) AND ${visPredicate}
        LIMIT 50`,
        [req.auth.userId]
      );
      return res.json({ success: true, data: result.rows });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ success: false });
    }
  });

  /*
   * GET /api/user/commented-videos
   */
  router.get("/commented-videos", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });
      const result = await pool.query(
        `SELECT DISTINCT p.id, p.caption, p.image_url AS "imageUrl", p.video_url AS "videoUrl", p.content_type AS "contentType", p.type, p.total_respects AS "totalRespects", p.comment_count AS "comments", p.created_at AS "createdAt", u.username AS "creatorUsername", u.name AS "creatorName", u.profile_pic AS "creatorProfilePic"
        FROM comments c
        JOIN posts p ON c.post_id = p.id
        JOIN users u ON p.user_id = u.id
        WHERE c.user_id = $1 AND p.is_deleted = false AND (p.type = 'video' OR p.content_type = 'video' OR p.video_url IS NOT NULL) AND ${visPredicate}
        LIMIT 50`,
        [req.auth.userId]
      );
      return res.json({ success: true, data: result.rows });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ success: false });
    }
  });

  router.get("/saved-posts", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });
      
      const result = await pool.query(
        `SELECT 
          p.id,
          p.caption,
          p.image_url AS "imageUrl",
          p.video_url AS "videoUrl",
          p.content_type AS "contentType",
          p.type,
          p.total_respects AS "totalRespects",
          p.comment_count AS "comments",
          p.created_at AS "createdAt",
          u.username AS "creatorUsername",
          u.name AS "creatorName",
          u.profile_pic AS "creatorProfilePic",
          sp.created_at AS "savedAt"
        FROM saved_posts sp
        JOIN posts p ON sp.post_id = p.id
        JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
        WHERE sp.user_id = $1 
          AND p.is_deleted = false 
          AND (p.content_type IS NULL OR p.content_type != 'video')
          AND (p.type IS NULL OR p.type != 'video')
          AND ${visPredicate}
        ORDER BY sp.created_at DESC`,
        [userId]
      );

      return res.json({
        success: true,
        data: result.rows
      });
    } catch (err) {
      console.error("GET /saved-posts error:", err);
      return res.status(500).json({
        success: false,
        error: "Failed to fetch saved posts"
      });
    }
  });

  /*
   * GET /api/user/saved-videos
   * Fetch all saved video posts for the authenticated user
   */
  router.get("/saved-videos", authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });
      
      // All saves are stored in saved_posts (has post_id + collection_name).
      // saved_reels uses reel_id (legacy column, no post_id) so we do not query it.
      const result = await pool.query(
        `SELECT 
          p.id,
          p.caption,
          p.video_url AS "videoUrl",
          p.image_url AS "imageUrl",
          p.content_type AS "contentType",
          p.type,
          p.total_respects AS "totalRespects",
          p.comment_count AS "comments",
          p.created_at AS "createdAt",
          u.username AS "creatorUsername",
          u.name AS "creatorName",
          u.profile_pic AS "creatorProfilePic",
          sp.created_at AS "savedAt",
          sp.collection_name AS "collectionName"
        FROM saved_posts sp
        JOIN posts p ON sp.post_id = p.id
        JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
        WHERE sp.user_id = $1 
          AND p.is_deleted = false 
          AND (p.content_type = 'video' OR p.type = 'video'
               OR p.video_url IS NOT NULL)
          AND ${visPredicate}
        ORDER BY sp.created_at DESC`,
        [userId]
      );

      return res.json({
        success: true,
        data: result.rows
      });
    } catch (err) {
      console.error("GET /saved-videos error:", err);
      return res.status(500).json({
        success: false,
        error: "Failed to fetch saved videos"
      });
    }
  });


  /*
   * GET /api/user/follow-requests (Owner only)
   * Must remain registered BEFORE GET /:id so "follow-requests" is not matched as :id.
   */
  router.get("/follow-requests", authMiddleware, followRequestLimiter, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const ownerId = req.auth.userId;
      if (!ownerId) {
        return res.status(401).json({ success: false, error: "Authentication required" });
      }

      const limit = getLimit(req.query.limit);
      const offset = getOffset(req.query.offset);

      const result = await pool.query(
        `SELECT
           fr.id AS request_id,
           fr.requester_id,
           fr.target_id,
           fr.status,
           fr.created_at,
           u.name,
           u.username,
           u.profile_pic AS "profilePic",
           u.is_verified AS "isVerified"
         FROM follow_requests fr
         INNER JOIN users u ON u.id = fr.requester_id
         WHERE fr.target_id = $1
           AND fr.status = 'pending'
           AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks ub
             WHERE (ub.blocker_id = $1 AND ub.blocked_id = fr.requester_id)
                OR (ub.blocker_id = fr.requester_id AND ub.blocked_id = $1)
           )
         ORDER BY fr.created_at DESC
         LIMIT $2 OFFSET $3`,
        [ownerId, limit, offset]
      );

      return res.json({
        success: true,
        requests: result.rows.map((r) => ({
          id: r.request_id,
          requesterId: r.requester_id,
          status: r.status,
          createdAt: r.created_at,
          user: {
            id: r.requester_id,
            name: r.name || "",
            username: r.username || "",
            profilePic: normalizeMediaUrl(r.profilePic),
            isVerified: Boolean(r.isVerified),
          },
        })),
        pagination: {
          limit,
          offset,
          count: result.rows.length,
        },
      });
    } catch (err) {
      if (isMissingFollowRequestsSchemaError(err)) {
        return res.status(503).json({
          success: false,
          code: "FOLLOW_REQUESTS_UNAVAILABLE",
          error: "Follow requests are temporarily unavailable.",
        });
      }
      console.error("GET /follow-requests error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  /*
   * POST /api/user/follow-requests/:id/approve (Owner only)
   */
  router.post("/follow-requests/:id/approve", authMiddleware, followRequestLimiter, async (req, res) => {
    applyPrivateNoStore(res);
    const client = await pool.connect();
    let txOpen = false;
    try {
      const ownerId = req.auth.userId;
      if (!ownerId) {
        return res.status(401).json({ success: false, error: "Authentication required" });
      }
      const requestId = parseInt(req.params.id, 10);
      const bodyTargetUserId = req.body?.targetUserId != null ? parseInt(req.body.targetUserId, 10) : null;
      if ((!Number.isInteger(requestId) || requestId <= 0) && (!Number.isInteger(bodyTargetUserId) || bodyTargetUserId <= 0)) {
        return res.status(400).json({ success: false, error: "Invalid request ID" });
      }

      await client.query("BEGIN");
      txOpen = true;

      let reqRes = Number.isInteger(requestId) && requestId > 0
        ? await client.query(
            `SELECT id, requester_id, target_id, status
             FROM follow_requests
             WHERE id = $1 AND target_id = $2
             FOR UPDATE`,
            [requestId, ownerId]
          )
        : { rows: [] };

      if (
        Number.isInteger(bodyTargetUserId) &&
        bodyTargetUserId > 0 &&
        (reqRes.rows.length === 0 || Number(reqRes.rows[0].requester_id) !== bodyTargetUserId)
      ) {
        reqRes = await client.query(
          `SELECT id, requester_id, target_id, status
           FROM follow_requests
           WHERE requester_id = $1 AND target_id = $2 AND status = 'pending'
           ORDER BY created_at DESC
           LIMIT 1
           FOR UPDATE`,
          [bodyTargetUserId, ownerId]
        );
      }

      if (reqRes.rows.length === 0 || reqRes.rows[0].status !== "pending") {
        await client.query("ROLLBACK");
        txOpen = false;
        return res.status(404).json({ success: false, error: "Follow request not found" });
      }

      const resolvedRequestId = reqRes.rows[0].id;
      const requesterId = reqRes.rows[0].requester_id;

      const blockRes = await client.query(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_id = $1 AND blocked_id = $2)
            OR (blocker_id = $2 AND blocked_id = $1)
         LIMIT 1`,
        [ownerId, requesterId]
      );
      if (blockRes.rows.length > 0) {
        await client.query(`DELETE FROM follow_requests WHERE id = $1 AND target_id = $2`, [resolvedRequestId, ownerId]);
        await client.query("COMMIT");
        txOpen = false;
        return res.status(403).json({ success: false, error: "Cannot approve blocked user" });
      }

      await client.query(
        `INSERT INTO follows (follower_id, following_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [requesterId, ownerId]
      );

      await client.query(
        `UPDATE follow_requests
         SET status = 'accepted', updated_at = NOW()
         WHERE id = $1 AND target_id = $2`,
        [resolvedRequestId, ownerId]
      );

      await client.query("COMMIT");
      txOpen = false;

      try {
        await createNotification(pool, {
          userId: requesterId,
          actorId: ownerId,
          type: NOTIFICATION_TYPES.FOLLOW_REQUEST_ACCEPTED,
          title: "Follow Request Accepted",
          message: "accepted your follow request",
        });
      } catch (_) {}

      const counts = await getFollowCounts(pool, ownerId);
      return res.json({
        success: true,
        approved: true,
        requestId: resolvedRequestId,
        requesterId,
        ...counts,
      });
    } catch (err) {
      if (txOpen) {
        try { await client.query("ROLLBACK"); } catch (_) {}
      }
      if (isMissingFollowRequestsSchemaError(err)) {
        return res.status(503).json({
          success: false,
          code: "FOLLOW_REQUESTS_UNAVAILABLE",
          error: "Follow requests are temporarily unavailable.",
        });
      }
      console.error("Approve follow request error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    } finally {
      client.release();
    }
  });

  /*
   * POST /api/user/follow-requests/:id/decline (Owner only)
   */
  router.post("/follow-requests/:id/decline", authMiddleware, followRequestLimiter, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const ownerId = req.auth.userId;
      if (!ownerId) {
        return res.status(401).json({ success: false, error: "Authentication required" });
      }
      const requestId = parseInt(req.params.id, 10);
      const bodyTargetUserId = req.body?.targetUserId != null ? parseInt(req.body.targetUserId, 10) : null;
      if ((!Number.isInteger(requestId) || requestId <= 0) && (!Number.isInteger(bodyTargetUserId) || bodyTargetUserId <= 0)) {
        return res.status(400).json({ success: false, error: "Invalid request ID" });
      }

      let upd = Number.isInteger(requestId) && requestId > 0
        ? await pool.query(
            `UPDATE follow_requests
             SET status = 'rejected', rejected_at = NOW(), updated_at = NOW()
             WHERE id = $1 AND target_id = $2 AND status = 'pending'
             RETURNING id, requester_id`,
            [requestId, ownerId]
          )
        : { rows: [] };

      if (upd.rows.length === 0 && Number.isInteger(bodyTargetUserId) && bodyTargetUserId > 0) {
        upd = await pool.query(
          `UPDATE follow_requests
           SET status = 'rejected', rejected_at = NOW(), updated_at = NOW()
           WHERE requester_id = $1 AND target_id = $2 AND status = 'pending'
           RETURNING id, requester_id`,
          [bodyTargetUserId, ownerId]
        );
      }

      if (upd.rows.length === 0) {
        return res.status(404).json({ success: false, error: "Follow request not found" });
      }

      return res.json({
        success: true,
        declined: true,
        requestId: upd.rows[0].id,
        requesterId: upd.rows[0].requester_id,
      });
    } catch (err) {
      if (isMissingFollowRequestsSchemaError(err)) {
        return res.status(503).json({
          success: false,
          code: "FOLLOW_REQUESTS_UNAVAILABLE",
          error: "Follow requests are temporarily unavailable.",
        });
      }
      console.error("Decline follow request error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  /*
   * DELETE /api/user/followers/:id (Owner removes an existing follower)
   */
  router.delete("/followers/:id", authMiddleware, followRequestLimiter, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const ownerId = req.auth.userId;
      if (!ownerId) {
        return res.status(401).json({ success: false, error: "Authentication required" });
      }
      const followerId = parseInt(req.params.id, 10);
      if (!Number.isInteger(followerId) || followerId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid follower ID" });
      }

      const delFollow = await pool.query(
        `DELETE FROM follows
         WHERE follower_id = $1 AND following_id = $2
         RETURNING follower_id`,
        [followerId, ownerId]
      );

      try {
        await pool.query(
          `DELETE FROM follow_requests
           WHERE requester_id = $1 AND target_id = $2`,
          [followerId, ownerId]
        );
      } catch (reqErr) {
        if (!isMissingFollowRequestsSchemaError(reqErr)) throw reqErr;
      }

      const counts = await getFollowCounts(pool, ownerId);
      return res.json({
        success: true,
        removed: delFollow.rows.length > 0,
        followerId,
        ...counts,
      });
    } catch (err) {
      console.error("Remove follower error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  /*
   * GET /api/user/:id/is-following
   * Returns whether the authenticated viewer follows this user.
   * Returns { isFollowing, isFollowedBy, requestPending } DTO.
   * Auth is optional — unauthenticated callers always get false.
   */
  router.get("/:id/is-following", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const targetId = parseInt(req.params.id, 10);
      if (!Number.isInteger(targetId)) {
        return res.status(400).json({ success: false, error: "Invalid user ID" });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const viewerId = viewer.userId;

      if (!viewerId) {
        return res.json({ success: true, isFollowing: false, isFollowedBy: false, requestPending: false, isOwn: false });
      }

      const isOwn = String(viewerId) === String(targetId);
      if (isOwn) {
        return res.json({ success: true, isFollowing: false, isFollowedBy: false, requestPending: false, isOwn: true });
      }

      const [followRow, reverseRow] = await Promise.all([
        pool.query("SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2 LIMIT 1", [viewerId, targetId]),
        pool.query("SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2 LIMIT 1", [targetId, viewerId]),
      ]);

      let requestPending = false;
      if (followRow.rows.length === 0) {
        try {
          const reqRow = await pool.query(
            "SELECT 1 FROM follow_requests WHERE requester_id = $1 AND target_id = $2 AND status = 'pending' LIMIT 1",
            [viewerId, targetId]
          );
          requestPending = reqRow.rows.length > 0;
        } catch (reqErr) {
          if (!isMissingFollowRequestsSchemaError(reqErr)) throw reqErr;
        }
      }

      return res.json({
        success: true,
        isFollowing: followRow.rows.length > 0,
        isFollowedBy: reverseRow.rows.length > 0,
        requestPending,
        isOwn: false,
      });
    } catch (err) {
      console.error("GET /:id/is-following error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  /*
   * GET /api/user/:id
   * Public/protected profile
   */
  router.get("/:id", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const userId = parseInt(req.params.id, 10);

      if (!Number.isInteger(userId)) {
        return res.status(400).json({
          error: "Invalid user ID",
        });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const requesterId = viewer.userId;

      const result = await pool.query(
        `
        SELECT
          u.id,
          u.name,
          u.username,
          u.bio,
          u.profile_pic,
          u.gender,
          u.niche,
          u.frame_style,
          u.role,
          u.is_protected,
          u.account_status,
          u.current_badge,
          u.joined_since,
          u.star_friends,
          u.identity_level,
          u.profile_theme,
          u.tier,
          u.is_verified,
          u.featured_posts,
          u.custom_badges,

          (
            SELECT COUNT(*)
            FROM follows f
            WHERE f.following_id = u.id
          ) AS followers_count,

          (
            SELECT COUNT(*)
            FROM follows f
            WHERE f.follower_id = u.id
          ) AS following_count,

          (
            SELECT COALESCE(SUM(p.total_respects), 0)
            FROM posts p
            WHERE COALESCE(p.user_id, p.creator_id) = u.id AND p.is_deleted = false
          ) AS total_respects

        FROM users u
        WHERE u.id = $1
          AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
        `,
        [userId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "User not found",
        });
      }

      const userRow = result.rows[0];
      const vis = await canViewerSeeUser(pool, viewer, userRow, { checkBlocks: true, checkActive: true });
      if (vis.reason === "blocked" || vis.reason === "inactive") {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      if (!vis.isOwner) {
        recordProfileVisit(pool, userRow.id, requesterId).catch(() => {});
      }

      let requestPending = false;
      if (requesterId && !vis.isOwner && !vis.isFollower && userRow.is_protected === true) {
        try {
          const reqRow = await pool.query(
            "SELECT 1 FROM follow_requests WHERE requester_id = $1 AND target_id = $2 AND status = 'pending' LIMIT 1",
            [requesterId, userId]
          );
          requestPending = reqRow.rows.length > 0;
        } catch (reqErr) {
          if (!isMissingFollowRequestsSchemaError(reqErr)) throw reqErr;
        }
      }

      const formatted = formatUser(userRow);
      if (!vis.allowed) {
        return res.json({
          success: true,
          user: buildProtectedProfileShell(formatted, {
            isFollowing: false,
            requestPending,
          }),
        });
      }

      const payloadUser = sanitizePublicUser(formatted, vis.isOwner);
      if (!vis.isOwner) {
        payloadUser.isProtected = Boolean(userRow.is_protected);
        payloadUser.isFollowing = Boolean(vis.isFollower);
        payloadUser.requestPending = Boolean(requestPending);
      }

      return res.json({
        success: true,
        user: payloadUser,
      });
    } catch (err) {
      console.error("GET /:id error:", err);
      return res.status(500).json({
        error: "Server error",
      });
    }
  });

  /*
   * POST /api/user/follow/:id
   */
  router.post("/follow/:id", authMiddleware, followRequestLimiter, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const followerId = req.auth.userId;
      const followingId = parseInt(req.params.id, 10);

      if (!Number.isInteger(followingId)) {
        return res.status(400).json({
          error: "Invalid target user ID",
        });
      }

      if (String(followerId) === String(followingId)) {
        return res.status(400).json({
          error: "Cannot follow yourself",
        });
      }

      const targetUser = await pool.query(
        `
        SELECT id, is_protected
        FROM users
        WHERE id = $1
        `,
        [followingId]
      );

      if (targetUser.rows.length === 0) {
        return res.status(404).json({
          error: "User not found",
        });
      }

      const blockRes = await pool.query(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_id = $1 AND blocked_id = $2)
            OR (blocker_id = $2 AND blocked_id = $1)
         LIMIT 1`,
        [followerId, followingId]
      );
      if (blockRes.rows.length > 0) {
        return res.status(403).json({
          success: false,
          following: false,
          requestPending: false,
          error: "Cannot follow this user",
        });
      }

      const alreadyFollowing = await pool.query(
        `SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2 LIMIT 1`,
        [followerId, followingId]
      );
      if (alreadyFollowing.rows.length > 0) {
        const counts = await getFollowCounts(pool, followingId);
        return res.json({
          success: true,
          following: true,
          requestPending: false,
          ...counts,
          velocity: null,
        });
      }

      if (targetUser.rows[0].is_protected === true) {
        try {
          const existingReq = await pool.query(
            `SELECT
               id,
               status,
               (status = 'rejected' AND COALESCE(rejected_at, updated_at) > NOW() - INTERVAL '7 days') AS in_cooldown,
               (COALESCE(rejected_at, updated_at) + INTERVAL '7 days') AS cooldown_until
             FROM follow_requests
             WHERE requester_id = $1 AND target_id = $2
             LIMIT 1`,
            [followerId, followingId]
          );

          if (existingReq.rows.length > 0 && existingReq.rows[0].in_cooldown === true) {
            return res.status(429).json({
              success: false,
              following: false,
              requestPending: false,
              code: "REQUEST_COOLDOWN",
              error: "You cannot send another follow request for 7 days after a decline.",
              retryAfter: existingReq.rows[0].cooldown_until || null,
            });
          }

          await pool.query(
            `DELETE FROM follow_requests
             WHERE requester_id = $1 AND target_id = $2 AND status <> 'pending'`,
            [followerId, followingId]
          );

          const reqInserted = await pool.query(
            `INSERT INTO follow_requests (requester_id, target_id, status)
             VALUES ($1, $2, 'pending')
             ON CONFLICT (requester_id, target_id) DO NOTHING
             RETURNING id`,
            [followerId, followingId]
          );

          if (reqInserted.rows.length > 0) {
            try {
              await createNotification(pool, {
                userId: followingId,
                actorId: followerId,
                type: NOTIFICATION_TYPES.FOLLOW_REQUEST,
                title: "Follow Request",
                message: "requested to follow you",
              });
            } catch (_) {}
          }

          const counts = await getFollowCounts(pool, followingId);
          return res.json({
            success: true,
            following: false,
            requestPending: true,
            requestId: reqInserted.rows[0]?.id || null,
            ...counts,
            velocity: null,
          });
        } catch (reqErr) {
          if (isMissingFollowRequestsSchemaError(reqErr)) {
            return res.status(503).json({
              success: false,
              following: false,
              requestPending: false,
              code: "FOLLOW_REQUESTS_UNAVAILABLE",
              error: "Follow requests are temporarily unavailable.",
            });
          }
          throw reqErr;
        }
      }

      const inserted = await pool.query(
        `
        INSERT INTO follows (follower_id, following_id)
        VALUES ($1, $2)
        ON CONFLICT DO NOTHING
        RETURNING follower_id, following_id
        `,
        [followerId, followingId]
      );

      if (
        inserted.rows.length > 0 &&
        velocityTracker &&
        typeof velocityTracker.trackAction === "function"
      ) {
        await velocityTracker.trackAction(followerId, "follow", {
          targetUserId: followingId,
        });
      }

      if (inserted.rows.length > 0) {
        await sendNotification({
          userId: followingId,
          actorId: followerId,
          type: 'follow',
          title: 'New Follower',
          message: 'started following you'
        });
      }

      const counts = await getFollowCounts(
        pool,
        followingId
      );

      let velocity = null;

      if (
        velocityTracker &&
        typeof velocityTracker.calculateVelocity === "function"
      ) {
        velocity =
          velocityTracker.calculateVelocity(followerId);
      }

      return res.json({
        success: true,
        following: inserted.rows.length > 0,
        requestPending: false,
        ...counts,
        velocity,
      });
    } catch (err) {
      console.error("Follow error:", err);
      return res.status(500).json({
        error: "Server error",
      });
    }
  });

  /*
   * DELETE /api/user/follow/:id
   * Unfollows OR cancels a pending follow request
   */
  router.delete("/follow/:id", authMiddleware, followRequestLimiter, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const followerId = req.auth.userId;
      const followingId = parseInt(req.params.id, 10);

      if (!Number.isInteger(followingId)) {
        return res.status(400).json({
          error: "Invalid target user ID",
        });
      }

      const delFollow = await pool.query(
        `
        DELETE FROM follows
        WHERE follower_id = $1
          AND following_id = $2
        RETURNING follower_id
        `,
        [followerId, followingId]
      );

      let cancelledRequest = false;
      try {
        const delReq = await pool.query(
          `DELETE FROM follow_requests
           WHERE requester_id = $1 AND target_id = $2
           RETURNING id`,
          [followerId, followingId]
        );
        cancelledRequest = delReq.rows.length > 0;
      } catch (reqErr) {
        if (!isMissingFollowRequestsSchemaError(reqErr)) throw reqErr;
        if (delFollow.rows.length === 0) {
          const targetRes = await pool.query(
            "SELECT is_protected FROM users WHERE id = $1 LIMIT 1",
            [followingId]
          );
          if (targetRes.rows[0]?.is_protected === true) {
            return res.status(503).json({
              success: false,
              code: "FOLLOW_REQUESTS_UNAVAILABLE",
              error: "Follow requests are temporarily unavailable.",
            });
          }
        }
      }

      const counts = await getFollowCounts(
        pool,
        followingId
      );

      return res.json({
        success: true,
        following: false,
        requestPending: false,
        cancelledRequest,
        ...counts,
      });
    } catch (err) {
      console.error("Unfollow error:", err);
      return res.status(500).json({
        error: "Server error",
      });
    }
  });

  /*
   * POST /api/user/mute/:creatorId
   */
  router.post("/mute/:creatorId", authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      if (!userId) return res.status(401).json({ success: false, error: "Authentication required" });
      const mutedId = parseInt(req.params.creatorId, 10);
      if (!Number.isInteger(mutedId)) return res.status(400).json({ success: false, error: "Invalid creator ID" });
      if (userId === mutedId) return res.status(400).json({ success: false, error: "Cannot mute yourself" });

      const existing = await pool.query(
        `SELECT id FROM user_mutes WHERE user_id = $1 AND muted_id = $2`,
        [userId, mutedId]
      );

      let muted;
      if (existing.rows.length > 0) {
        await pool.query(`DELETE FROM user_mutes WHERE user_id = $1 AND muted_id = $2`, [userId, mutedId]);
        muted = false;
      } else {
        await pool.query(
          `INSERT INTO user_mutes (user_id, muted_id, created_at) VALUES ($1, $2, NOW())
           ON CONFLICT (user_id, muted_id) DO NOTHING`,
          [userId, mutedId]
        );
        muted = true;
      }

      return res.json({ success: true, muted });
    } catch (err) {
      console.error("User mute error:", err);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  /*
   * GET /api/user/:id/followers
   */
  router.get("/:id/followers", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const userId = parseInt(req.params.id, 10);

      if (!Number.isInteger(userId)) {
        return res.status(400).json({
          error: "Invalid user ID",
        });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const vis = await canViewerSeeUser(pool, viewer, userId);
      if (vis.reason === "blocked" || vis.reason === "not_found" || vis.reason === "inactive") {
        return res.status(404).json({ success: false, followers: [], error: "User not found" });
      }
      if (!vis.allowed) {
        return res.status(403).json({ success: false, followers: [], error: "This account is private" });
      }

      const limit = getLimit(req.query.limit);
      const offset = getOffset(req.query.offset);

      const result = await pool.query(
        `
        SELECT
          u.id,
          u.name,
          u.username,
          u.profile_pic AS "profilePic"
        FROM follows f
        INNER JOIN users u
          ON u.id = f.follower_id
        WHERE f.following_id = $1
        ORDER BY f.created_at DESC
        LIMIT $2 OFFSET $3
        `,
        [userId, limit, offset]
      );

      return res.json({
        success: true,
        followers: result.rows,
        pagination: {
          limit,
          offset,
          count: result.rows.length,
        },
      });
    } catch (err) {
      console.error("Followers list error:", err);
      return res.status(500).json({
        error: "Server error",
      });
    }
  });

  /*
   * GET /api/user/:id/following
   */
  router.get("/:id/following", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const userId = parseInt(req.params.id, 10);

      if (!Number.isInteger(userId)) {
        return res.status(400).json({
          error: "Invalid user ID",
        });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const vis = await canViewerSeeUser(pool, viewer, userId);
      if (vis.reason === "blocked" || vis.reason === "not_found" || vis.reason === "inactive") {
        return res.status(404).json({ success: false, following: [], error: "User not found" });
      }
      if (!vis.allowed) {
        return res.status(403).json({ success: false, following: [], error: "This account is private" });
      }

      const limit = getLimit(req.query.limit);
      const offset = getOffset(req.query.offset);

      const result = await pool.query(
        `
        SELECT
          u.id,
          u.name,
          u.username,
          u.profile_pic AS "profilePic"
        FROM follows f
        INNER JOIN users u
          ON u.id = f.following_id
        WHERE f.follower_id = $1
        ORDER BY f.created_at DESC
        LIMIT $2 OFFSET $3
        `,
        [userId, limit, offset]
      );

      return res.json({
        success: true,
        following: result.rows,
        pagination: {
          limit,
          offset,
          count: result.rows.length,
        },
      });
    } catch (err) {
      console.error("Following list error:", err);
      return res.status(500).json({
        error: "Server error",
      });
    }
  });

  /*
   * GET /api/user/:id/respected
   */
  router.get("/:id/respected", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const targetUserId = parseInt(req.params.id, 10);
      if (!Number.isInteger(targetUserId)) {
        return res.status(400).json({ success: false, error: "Invalid user ID" });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const vis = await canViewerSeeUser(pool, viewer, targetUserId);
      if (vis.reason === "blocked" || vis.reason === "not_found" || vis.reason === "inactive") {
        return res.status(404).json({ success: false, posts: [], error: "User not found" });
      }
      if (!vis.allowed) {
        return res.json({ success: true, posts: [], isProtected: true });
      }

      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$2",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });

      const result = await pool.query(
        `
        SELECT
          ${POST_SELECT_COLUMNS},
          med.media_width,
          med.media_height,
          u.username AS creator_username,
          u.name AS creator_display_name,
          u.profile_pic AS creator_avatar,
          u.identity_level AS creator_identity_level,
          CASE
            WHEN $2::int IS NULL THEN false
            ELSE EXISTS (
              SELECT 1 FROM respects vr
              WHERE vr.post_id = p.id AND vr.user_id = $2::int
            )
          END AS has_respected,
          CASE
            WHEN $2::int IS NULL THEN false
            ELSE EXISTS (
              SELECT 1 FROM saved_posts sp
              WHERE sp.post_id = p.id AND sp.user_id = $2::int
            )
          END AS has_saved,
          CASE
            WHEN $2::int IS NULL THEN false
            ELSE EXISTS (
              SELECT 1 FROM follows f
              WHERE f.follower_id = $2::int AND f.following_id = COALESCE(p.user_id, p.creator_id)
            )
          END AS is_following_creator,
          CASE
            WHEN $2::int IS NULL THEN NULL
            ELSE (
              SELECT pv.option_index FROM post_votes pv
              WHERE pv.post_id = p.id AND pv.user_id = $2::int
              LIMIT 1
            )
          END AS viewer_vote
        FROM respects r
        JOIN posts p ON r.post_id = p.id
        LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
        LEFT JOIN LATERAL (
          SELECT m.width AS media_width, m.height AS media_height
          FROM media m
          WHERE m.video_url = p.video_url AND p.video_url IS NOT NULL
          ORDER BY m.created_at DESC
          LIMIT 1
        ) med ON TRUE
        WHERE r.user_id = $1
          AND p.is_deleted = false
          AND ${visPredicate}
        ORDER BY r.created_at DESC
        LIMIT 50
        `,
        [targetUserId, viewer.userId]
      );

      const posts = result.rows
        .map((row) => formatPost(row, { viewerId: viewer.userId }))
        .filter(Boolean);

      return res.json({ success: true, posts, data: posts });
    } catch (err) {
      console.error("User respected posts error:", err);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  /*
   * GET /api/user/:id/posts
   */
  router.get("/:id/posts", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const userId = parseInt(req.params.id, 10);

      if (!Number.isInteger(userId)) {
        return res.status(400).json({
          error: "Invalid user ID",
        });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$2",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });

      const [vis, result] = await Promise.all([
        canViewerSeeUser(pool, viewer, userId),
        pool.query(
          `
          SELECT
            ${POST_SELECT_COLUMNS},
            med.media_width,
            med.media_height,
            u.username AS creator_username,
            u.name AS creator_display_name,
            u.profile_pic AS creator_avatar,
            u.identity_level AS creator_identity_level,
            CASE
              WHEN $2::int IS NULL THEN false
              ELSE EXISTS (
                SELECT 1 FROM respects r
                WHERE r.post_id = p.id AND r.user_id = $2::int
              )
            END AS has_respected,
            CASE
              WHEN $2::int IS NULL THEN false
              ELSE EXISTS (
                SELECT 1 FROM saved_posts sp
                WHERE sp.post_id = p.id AND sp.user_id = $2::int
              )
            END AS has_saved,
            CASE
              WHEN $2::int IS NULL THEN false
              ELSE EXISTS (
                SELECT 1 FROM follows f
                WHERE f.follower_id = $2::int AND f.following_id = COALESCE(p.user_id, p.creator_id)
              )
            END AS is_following_creator,
            CASE
              WHEN $2::int IS NULL THEN NULL
              ELSE (
                SELECT pv.option_index FROM post_votes pv
                WHERE pv.post_id = p.id AND pv.user_id = $2::int
                LIMIT 1
              )
            END AS viewer_vote
          FROM posts p
          LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
          LEFT JOIN LATERAL (
            SELECT m.width AS media_width, m.height AS media_height
            FROM media m
            WHERE m.video_url = p.video_url AND p.video_url IS NOT NULL
            ORDER BY m.created_at DESC
            LIMIT 1
          ) med ON TRUE
          WHERE COALESCE(p.user_id, p.creator_id) = $1
            AND p.is_deleted = false
            AND ${visPredicate}
          ORDER BY p.created_at DESC
          `,
          [userId, viewer.userId]
        ),
      ]);

      if (vis.reason === "blocked" || vis.reason === "not_found" || vis.reason === "inactive") {
        return res.status(404).json({ success: false, posts: [], error: "User not found" });
      }
      if (!vis.allowed) {
        return res.json({
          success: true,
          posts: [],
          isProtected: true,
        });
      }

      const posts = result.rows
        .map((row) => formatPost(row, { viewerId: viewer.userId }))
        .filter(Boolean);

      return res.json({
        success: true,
        posts,
      });
    } catch (err) {
      console.error("User posts error:", err);
      return res.status(500).json({
        error: "Server error",
      });
    }
  });

  /*
   * Helpers
   */
  // One row per non-owner profile view (no per-day dedupe). Non-blocking on errors.
  async function recordProfileVisit(poolInstance, profileUserId, visitorUserId) {
    try {
      const targetId = Number(profileUserId);
      if (!Number.isInteger(targetId) || targetId <= 0) return;
      const parsedVisitor = visitorUserId != null ? Number(visitorUserId) : null;
      const viewerId = parsedVisitor !== null && Number.isInteger(parsedVisitor) && parsedVisitor > 0
        ? parsedVisitor
        : null;
      if (viewerId !== null && viewerId === targetId) return;

      await poolInstance.query(
        `INSERT INTO profile_visits (profile_user_id, visitor_user_id, created_at)
         VALUES ($1, $2, NOW())`,
        [targetId, viewerId]
      );
    } catch (visitErr) {
      console.warn("Profile visit log warning:", visitErr.message);
    }
  }

  async function getFollowCounts(poolInstance, userId) {
    const result = await poolInstance.query(
      `
      SELECT
        (
          SELECT COUNT(*)
          FROM follows
          WHERE following_id = $1
        ) AS followers_count,

        (
          SELECT COUNT(*)
          FROM follows
          WHERE follower_id = $1
        ) AS following_count
      `,
      [userId]
    );

    const row = result.rows[0] || {};

    return {
      followersCount: Number(row.followers_count) || 0,
      followingCount: Number(row.following_count) || 0,
    };
  }

  function getLimit(value) {
    const parsed = parseInt(value, 10) || 50;
    return Math.min(Math.max(parsed, 1), 100);
  }

  function getOffset(value) {
    const parsed = parseInt(value, 10) || 0;
    return Math.max(parsed, 0);
  }

  function parseJsonArray(value) {
    if (Array.isArray(value)) {
      return value;
    }

    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return value ? [value] : [];
      }
    }

    return [];
  }

  function formatUser(u) {
    return {
      id: u.id,
      name: u.name || "",
      username: u.username || "",
      email: u.email || "",
      bio: u.bio || "",
      profilePic: normalizeMediaUrl(u.profile_pic),
      gender: u.gender || "",
      niche: parseJsonArray(u.niche),
      birthday: u.birthday || null,
      phone: u.phone || "",
      frameStyle: u.frame_style || "gradient",
      city: u.city || "",
      state: u.state || "",
      country: u.country || "",
      role: u.role || "audience",
      isProtected: Boolean(u.is_protected),
      currentBadge: u.current_badge || null,
      joinedSince: u.joined_since || null,
      starFriends: parseJsonArray(u.star_friends),
      profileTheme: u.profile_theme || 'dark',
      tier: u.tier || 'free',
      isVerified: Boolean(u.is_verified),
      featuredPosts: parseJsonArray(u.featured_posts),
      customBadges: parseJsonArray(u.custom_badges),

      followersCount: Number(u.followers_count) || 0,
      followingCount: Number(u.following_count) || 0,
      totalRespects: Number(u.total_respects) || 0,

      identityLevel: u.identity_level || "Emerging",
      currentStreak: Number(u.current_streak) || 0,

      avgDopamineScore: Number(
        u.avg_dopamine_score || 0
      ).toFixed(1),

      currentVelocityScore: Number(
        u.current_velocity_score || 0
      ).toFixed(2),

      peakVelocity24h: Number(
        u.peak_velocity_24h || 0
      ).toFixed(2),

      avgVelocity7d: Number(
        u.avg_velocity_7d || 0
      ).toFixed(2),

      totalWatchTime: Number(
        u.total_watch_time || 0
      ),
      onboardingCompleted: Boolean(u.onboarding_completed),
      usernameSet: Boolean(u.username_set),
      interests: parseJsonArray(u.interests)
    };
  }

  // Fields that must never be exposed to other users or anonymous callers.
  // Owner (verified via Bearer token) still receives their own full profile.
  const OWNER_ONLY_FIELDS = [
    "email",
    "phone",
    "gender",
    "birthday",
    "avgDopamineScore",
    "currentVelocityScore",
    "peakVelocity24h",
    "avgVelocity7d",
    "currentStreak",
    "totalWatchTime",
  ];

  function sanitizePublicUser(user, isOwner) {
    if (!user || isOwner) return user;
    const clean = { ...user };
    for (const f of OWNER_ONLY_FIELDS) delete clean[f];
    return clean;
  }

  // Exposed for tests
  router.sanitizePublicUser = sanitizePublicUser;

  /*
   * GET /api/user/username/:username — fetch public profile by username
   * Used by /u/:username clean URLs
   */
  router.get("/username/:username", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const { username } = req.params;
      if (!username || typeof username !== 'string') {
        return res.status(400).json({ success: false, error: "Username required" });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const requesterId = viewer.userId;

      const result = await pool.query(
        `SELECT u.*,
           (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS followers_count,
           (SELECT COUNT(*) FROM follows WHERE follower_id = u.id) AS following_count,
           (SELECT COALESCE(SUM(p.total_respects),0) FROM posts p WHERE COALESCE(p.user_id, p.creator_id) = u.id AND p.is_deleted = false) AS total_respects
         FROM users u
         WHERE LOWER(u.username) = LOWER($1) AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
         LIMIT 1`,
        [username]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, error: "User not found" });
      }

      const userRow = result.rows[0];
      const vis = await canViewerSeeUser(pool, viewer, userRow, { checkBlocks: true, checkActive: true });
      if (vis.reason === "blocked" || vis.reason === "inactive") {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      if (!vis.isOwner) {
        recordProfileVisit(pool, userRow.id, requesterId).catch(() => {});
      }

      let requestPending = false;
      if (requesterId && !vis.isOwner && !vis.isFollower && userRow.is_protected === true) {
        try {
          const reqRow = await pool.query(
            "SELECT 1 FROM follow_requests WHERE requester_id = $1 AND target_id = $2 AND status = 'pending' LIMIT 1",
            [requesterId, userRow.id]
          );
          requestPending = reqRow.rows.length > 0;
        } catch (reqErr) {
          if (!isMissingFollowRequestsSchemaError(reqErr)) throw reqErr;
        }
      }

      const formatted = formatUser(userRow);
      if (!vis.allowed) {
        return res.json({
          success: true,
          user: buildProtectedProfileShell(formatted, {
            isFollowing: false,
            requestPending,
          }),
        });
      }

      const payloadUser = sanitizePublicUser(formatted, vis.isOwner);
      if (!vis.isOwner) {
        payloadUser.isProtected = Boolean(userRow.is_protected);
        payloadUser.isFollowing = Boolean(vis.isFollower);
        payloadUser.requestPending = Boolean(requestPending);
      }

      return res.json({ success: true, user: payloadUser });
    } catch (err) {
      console.error("GET /user/username/:username error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  return router;
};
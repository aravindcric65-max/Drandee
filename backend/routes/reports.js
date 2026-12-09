const express = require("express");
const authMiddleware = require("../middleware/auth");
const requireRole = require("../middleware/role");
const { reportLimiter } = require("../utils/rateLimiters");

module.exports = (pool) => {
  const router = express.Router();

  // Rate limiting map
  const rateLimits = {
    MAX_REPORT_REQUESTS_PER_MINUTE: 10,
    userRequests: new Map(),
  };

  const checkRateLimit = (userId) => {
    const now = Date.now();
    const userReqs = rateLimits.userRequests.get(userId) || [];
    const recentReqs = userReqs.filter(t => now - t < 60000);
    
    if (recentReqs.length >= rateLimits.MAX_REPORT_REQUESTS_PER_MINUTE) {
      return false;
    }
    
    recentReqs.push(now);
    rateLimits.userRequests.set(userId, recentReqs);
    return true;
  };

  /*
   * POST /api/reports/post/:postId - Report a post
   */
  router.post("/post/:postId", authMiddleware, reportLimiter, async (req, res) => {
    const client = await pool.connect();
    try {
      const reporterId = req.auth.userId;
      const postId = req.params.postId;
      const { reason, category, description } = req.body;

      if (!checkRateLimit(reporterId)) {
        return res.status(429).json({ success: false, error: "Too many reports. Please slow down." });
      }
      if (!reason) {
        return res.status(400).json({ success: false, error: "reason required" });
      }

      await client.query("BEGIN");

      // Verify post exists
      const postCheck = await client.query("SELECT id FROM posts WHERE id = $1", [postId]);
      if (postCheck.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, error: "Post not found" });
      }

      // Check for duplicate in post_reports
      const existing = await client.query(
        "SELECT id FROM post_reports WHERE reporter_id = $1 AND post_id = $2",
        [reporterId, postId]
      );

      if (existing.rows.length > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, error: "Report already submitted" });
      }

      const result = await client.query(
        "INSERT INTO post_reports (reporter_id, post_id, created_at, reason, category, description) VALUES ($1, $2, NOW(), $3, $4, $5) RETURNING id, created_at",
        [reporterId, postId, reason, category || reason, description || null]
      );

      await client.query("COMMIT");
      return res.status(201).json({
        success: true,
        report: {
          id: result.rows[0].id,
          type: "post",
          targetId: postId,
          createdAt: result.rows[0].created_at,
        },
      });
    } catch (err) {
      await client.query("ROLLBACK");
      // Handle Postgres unique constraint violation explicitly (code 23505)
      if (err.code === '23505') {
        return res.status(409).json({ success: false, error: "Report already submitted" });
      }
      console.error("Report post error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    } finally {
      client.release();
    }
  });

  /*
   * POST /api/reports/user/:userId - Report a user
   */
  router.post("/user/:userId", authMiddleware, reportLimiter, async (req, res) => {
    const client = await pool.connect();
    try {
      const reporterId = req.auth.userId;
      const targetUserId = req.params.userId;

      if (!checkRateLimit(reporterId)) {
        return res.status(429).json({ success: false, error: "Too many reports. Please slow down." });
      }
      if (targetUserId === reporterId) {
        return res.status(400).json({ success: false, error: "Cannot report yourself" });
      }

      await client.query("BEGIN");

      // Verify user exists
      const userCheck = await client.query("SELECT id FROM users WHERE id = $1", [targetUserId]);
      if (userCheck.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, error: "User not found" });
      }

      // Check for duplicate in user_reports (Note: the column is erroneously named post_id in schema)
      const existing = await client.query(
        "SELECT * FROM user_reports WHERE reporter_id = $1 AND post_id = $2",
        [reporterId, targetUserId]
      );

      if (existing.rows.length > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, error: "Report already submitted" });
      }

      await client.query(
        "INSERT INTO user_reports (reporter_id, post_id) VALUES ($1, $2)",
        [reporterId, targetUserId]
      );

      await client.query("COMMIT");
      return res.status(201).json({
        success: true,
        report: {
          type: "user",
          targetId: targetUserId
        },
      });
    } catch (err) {
      await client.query("ROLLBACK");
      if (err.code === '23505') {
        return res.status(409).json({ success: false, error: "Report already submitted" });
      }
      console.error("Report user error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    } finally {
      client.release();
    }
  });

  /*
   * POST /api/reports/reel/:reelId - Report a reel
   */
  router.post("/reel/:reelId", authMiddleware, reportLimiter, async (req, res) => {
    const client = await pool.connect();
    try {
      const reporterId = req.auth.userId;
      const reelId = req.params.reelId;
      const { reason, category, description } = req.body;

      if (!checkRateLimit(reporterId)) {
        return res.status(429).json({ success: false, error: "Too many reports. Please slow down." });
      }

      await client.query("BEGIN");

      // Verify reel exists
      const reelCheck = await client.query("SELECT id FROM reels WHERE id = $1", [reelId]);
      if (reelCheck.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, error: "Reel not found" });
      }

      // Check for duplicate in reports
      const existing = await client.query(
        "SELECT id FROM reports WHERE reporter_id = $1 AND reel_id = $2 AND status = 'pending'",
        [reporterId, reelId]
      );

      if (existing.rows.length > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, error: "Report already submitted" });
      }

      const result = await client.query(
        "INSERT INTO reports (reporter_id, reel_id, reason, category, description, status, timestamp) VALUES ($1, $2, $3, $4, $5, 'pending', NOW()) RETURNING id, timestamp",
        [reporterId, reelId, reason, category, description || null]
      );

      await client.query("COMMIT");
      return res.status(201).json({
        success: true,
        report: {
          id: result.rows[0].id,
          type: "reel",
          targetId: reelId,
          status: "pending",
          timestamp: result.rows[0].timestamp,
        },
      });
    } catch (err) {
      await client.query("ROLLBACK");
      if (err.code === '23505') {
        return res.status(409).json({ success: false, error: "Report already submitted" });
      }
      console.error("Report reel error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    } finally {
      client.release();
    }
  });

  /*
   * POST /api/reports/unified
   * Unified report endpoint. Saves to unified_reports.
   * Enqueues a notification job AFTER save (failure of mail never loses the report).
   * Reporter identity is never returned to the caller or any non-admin.
   */
  router.post('/unified', authMiddleware, reportLimiter, async (req, res) => {
    const client = await pool.connect();
    try {
      const reporterId = req.auth?.userId;
      if (!reporterId) {
        return res.status(401).json({ success: false, error: 'Authentication required' });
      }

      const { type, target_type, target_id, reason_code, free_text } = req.body;

      // --- Input validation ---
      const VALID_TYPES = ['content', 'user', 'problem', 'feedback'];
      const VALID_TARGET_TYPES = ['post', 'user', 'reel', 'app', 'other'];
      const VALID_REASON_CODES = [
        'spam', 'harassment', 'hate', 'violence', 'sexual', 'false',
        'copyright', 'impersonation', 'misinformation', 'bug',
        'suggestion', 'other'
      ];

      if (!VALID_TYPES.includes(type)) {
        return res.status(400).json({ success: false, error: 'Invalid type' });
      }
      if (!VALID_TARGET_TYPES.includes(target_type)) {
        return res.status(400).json({ success: false, error: 'Invalid target_type' });
      }
      if (!reason_code || !VALID_REASON_CODES.includes(reason_code)) {
        return res.status(400).json({ success: false, error: 'Invalid reason_code' });
      }

      // Sanitise free_text: trim, cap length, strip control chars
      const cleanText = free_text
        ? String(free_text).replace(/[\x00-\x1F\x7F]/g, ' ').trim().slice(0, 1000)
        : null;

      // Cannot report your own content
      if (target_type === 'user' && String(target_id) === String(reporterId)) {
        return res.status(400).json({ success: false, error: 'Cannot report yourself' });
      }

      // Ownership / visibility check for posts and reels
      if (target_type === 'post' || target_type === 'reel') {
        const targetId = parseInt(target_id, 10);
        if (!Number.isInteger(targetId) || targetId <= 0) {
          return res.status(400).json({ success: false, error: 'Invalid target_id' });
        }
        const exists = await client.query(
          `SELECT id FROM posts WHERE id = $1 AND is_deleted = false LIMIT 1`,
          [targetId]
        );
        if (exists.rows.length === 0) {
          return res.status(404).json({ success: false, error: 'Target not found' });
        }
        // Check the reporter hasn't been blocked from seeing this post
        const blocked = await client.query(
          `SELECT 1 FROM user_blocks
           WHERE (blocker_id = $1 AND blocked_id = (SELECT user_id FROM posts WHERE id = $2))
              OR (blocker_id = (SELECT user_id FROM posts WHERE id = $2) AND blocked_id = $1)
           LIMIT 1`,
          [reporterId, targetId]
        );
        if (blocked.rows.length > 0) {
          return res.status(403).json({ success: false, error: 'Cannot report this content' });
        }
      }

      await client.query('BEGIN');

      const result = await client.query(
        `INSERT INTO unified_reports
           (type, target_type, target_id, reason_code, free_text, reporter_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, type, target_type, reason_code, status, created_at`,
        [type, target_type, target_id ?? null, reason_code, cleanText, reporterId]
      );

      await client.query('COMMIT');

      const row = result.rows[0];

            // Enqueue notification AFTER commit -- failure must NOT affect the 201 response.
      // Guard: skip entirely if REDIS_URL is absent; use a 3s timeout so a down
      // Redis never stalls the request (ioredis maxRetriesPerRequest:null hangs forever).
      if (process.env.REDIS_URL) {
        const ENQUEUE_TIMEOUT_MS = 3000;
        try {
          const { Queue } = require('bullmq');
          const IORedis = require('ioredis');
          const conn = new IORedis(process.env.REDIS_URL, {
            maxRetriesPerRequest: 0,  // throw immediately on failure, do not hang
            enableOfflineQueue: false, // drop commands when disconnected
            lazyConnect: true,
            connectTimeout: 2000,
          });
          const reportNotifyQueue = new Queue('ReportNotify', { connection: conn });
          const payload = {
            reportId: row.id, type: row.type, target_type: row.target_type,
            reason_code: row.reason_code, status: row.status, created_at: row.created_at,
          };
          const opts = { attempts: 5, backoff: { type: 'exponential', delay: 15000 },
            removeOnComplete: { count: 200 }, removeOnFail: { count: 100 } };
          await Promise.race([
            reportNotifyQueue.add('report_notify', payload, opts),
            new Promise((_, reject) => setTimeout(() => reject(new Error('enqueue timeout')), ENQUEUE_TIMEOUT_MS)),
          ]);
          conn.disconnect();
        } catch (mailErr) {
          console.error('[report/unified] mail enqueue error (non-fatal):', mailErr.message);
        }
      }

      // Safe response — no reporter id, no internal identifiers
      return res.status(201).json({
        success: true,
        report: {
          id: row.id,
          type: row.type,
          status: row.status,
          created_at: row.created_at,
        },
      });
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      if (err.code === '23505') {
        return res.status(409).json({ success: false, error: 'Already reported' });
      }
      console.error('[report/unified] error:', err.message);
      return res.status(500).json({ success: false, error: 'Server error' });
    } finally {
      client.release();
    }
  });

  return router;
};
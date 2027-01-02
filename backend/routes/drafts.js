const express = require("express");
const authMiddleware = require("../middleware/auth");
const { validateBody } = require("../utils/validateSchema");

module.exports = (pool) => {
  const router = express.Router();

  // POST /api/drafts - Create or update a draft
  router.post("/", authMiddleware, validateBody({
    draftId: { type: "int", min: 1, nullable: true },
    mediaUrls: { type: "array", maxItems: 20, nullable: true },
    edits: { type: "object", nullable: true },
    caption: { type: "string", max: 2200, truncate: true, nullable: true },
    hashtags: { type: "array", maxItems: 30, nullable: true },
    audioId: { type: "int", min: 1, nullable: true },
    coverUrl: { type: "string", max: 2048, nullable: true },
    privacy: { type: "string", enum: ["public", "followers", "friends", "private"], nullable: true },
    settings: { type: "object", nullable: true },
  }), async (req, res) => {
    try {
      const { draftId, mediaUrls, edits, caption, hashtags, audioId, coverUrl, privacy, settings } = req.body;
      const userId = req.auth.userId;

      let result;
      if (draftId) {
        const parsedDraftId = parseInt(draftId, 10);
        if (!Number.isInteger(parsedDraftId) || parsedDraftId <= 0) {
          return res.status(400).json({ success: false, error: "Invalid draft ID" });
        }
        // Update existing draft (owner-scoped)
        result = await pool.query(
          `UPDATE drafts SET
             media_urls = $1, edits = $2, caption = $3, hashtags = $4,
             audio_id = $5, cover_url = $6, privacy = $7, settings = $8, updated_at = NOW()
           WHERE id = $9 AND user_id = $10
           RETURNING *`,
          [
            mediaUrls || [], edits || {}, caption || "", hashtags || [],
            audioId || null, coverUrl || null, privacy || 'public', settings || {},
            parsedDraftId, userId
          ]
        );
        if (result.rows.length === 0) {
          return res.status(404).json({ success: false, error: "Draft not found" });
        }
      } else {
        // Create new draft
        result = await pool.query(
          `INSERT INTO drafts (user_id, media_urls, edits, caption, hashtags, audio_id, cover_url, privacy, settings)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING *`,
          [
            userId, mediaUrls || [], edits || {}, caption || "", hashtags || [],
            audioId || null, coverUrl || null, privacy || 'public', settings || {}
          ]
        );
      }

      res.status(201).json({ success: true, draft: result.rows[0] });
    } catch (error) {
      console.error("Save draft error:", error);
      res.status(500).json({ success: false, error: "Failed to save draft" });
    }
  });

  // GET /api/drafts - Get all user's drafts
  router.get("/", authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      const result = await pool.query(
        `SELECT * FROM drafts WHERE user_id = $1 ORDER BY updated_at DESC`,
        [userId]
      );
      res.json({ success: true, drafts: result.rows });
    } catch (error) {
      console.error("Get drafts error:", error);
      res.status(500).json({ success: false, error: "Failed to load drafts" });
    }
  });

  // GET /api/drafts/:id - Get specific draft
  router.get("/:id", authMiddleware, async (req, res) => {
    try {
      const draftId = parseInt(req.params.id, 10);
      if (!Number.isInteger(draftId) || draftId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid draft ID" });
      }
      const userId = req.auth.userId;

      const result = await pool.query(
        `SELECT * FROM drafts WHERE id = $1 AND user_id = $2`,
        [draftId, userId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, error: "Draft not found" });
      }

      res.json({ success: true, draft: result.rows[0] });
    } catch (error) {
      console.error("Get draft error:", error);
      res.status(500).json({ success: false, error: "Failed to load draft" });
    }
  });

  // DELETE /api/drafts/:id - Delete draft
  router.delete("/:id", authMiddleware, async (req, res) => {
    try {
      const draftId = parseInt(req.params.id, 10);
      if (!Number.isInteger(draftId) || draftId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid draft ID" });
      }
      const userId = req.auth.userId;

      const result = await pool.query(
        `DELETE FROM drafts WHERE id = $1 AND user_id = $2 RETURNING id`,
        [draftId, userId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, error: "Draft not found or unauthorized" });
      }

      res.json({ success: true, message: "Draft deleted successfully" });
    } catch (error) {
      console.error("Delete draft error:", error);
      res.status(500).json({ success: false, error: "Failed to delete draft" });
    }
  });

  return router;
};

const express = require("express");
const authMiddleware = require("../middleware/auth");
const { resolveOptionalViewer, applyPrivateNoStore } = require("../utils/visibility");
const { canViewProfile } = require("../utils/authz");
const { isSafeHttpUrl } = require("../utils/safeUrl");
const { validateBody } = require("../utils/validateSchema");

module.exports = (pool) => {
  const router = express.Router();

  /* ─── Links ─── */

  // GET /api/profile/links/:userId - Get user links (respects protected/blocked accounts)
  router.get("/links/:userId", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const targetUserId = parseInt(req.params.userId, 10);
      if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid user ID" });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const vis = await canViewProfile(pool, viewer, targetUserId);
      if (vis.reason === "blocked" || vis.reason === "inactive") {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      if (vis.target && !vis.allowed) {
        return res.json({ success: true, links: [], isProtected: true });
      }

      const result = await pool.query(
        `SELECT id, title, url, position, is_active, clicks, created_at
         FROM user_links
         WHERE user_id = $1 AND is_active = true
         ORDER BY position ASC, created_at DESC`,
        [targetUserId]
      );
      res.json({ success: true, links: result.rows });
    } catch (err) {
      console.error("Get links error:", err.message);
      res.status(500).json({ success: false, error: "Server error" });
    }
  });

  // POST /api/profile/links - Create link
  router.post("/links", authMiddleware, validateBody({
    title: { type: "string", min: 1, max: 80, truncate: true, required: true },
    url: { type: "httpUrl", max: 500, required: true },
  }), async (req, res) => {
    try {
      const userId = req.auth.userId;
      const { title, url } = req.body;
      if (!title || !url) return res.status(400).json({ error: "Title and URL required" });
      const cleanTitle = String(title).trim().slice(0, 80);
      const cleanUrl = String(url).trim().slice(0, 500);
      if (!cleanTitle || !isSafeHttpUrl(cleanUrl)) {
        return res.status(400).json({ success: false, error: "A valid http(s) URL and title are required" });
      }

      const countRes = await pool.query(`SELECT COUNT(*) FROM user_links WHERE user_id = $1`, [userId]);
      const position = parseInt(countRes.rows[0].count, 10);
      if (position >= 3) return res.status(400).json({ success: false, error: 'Maximum 3 links allowed' });

      const result = await pool.query(
        `INSERT INTO user_links (user_id, title, url, position) VALUES ($1, $2, $3, $4) RETURNING *`,
        [userId, cleanTitle, cleanUrl, position]
      );
      res.json({ success: true, link: result.rows[0] });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  // PUT /api/profile/links/:id - Update/Reorder
  router.put("/links/:id", authMiddleware, validateBody({
    title: { type: "string", min: 1, max: 80, truncate: true },
    url: { type: "httpUrl", max: 500 },
    is_active: { type: "boolean", coerce: true },
    position: { type: "int", min: 0, max: 10 },
  }), async (req, res) => {
    try {
      const userId = req.auth.userId;
      const linkId = parseInt(req.params.id, 10);
      if (!Number.isInteger(linkId) || linkId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid link ID" });
      }
      const { title, url, is_active, position } = req.body;

      // Ensure ownership
      const check = await pool.query(`SELECT id FROM user_links WHERE id = $1 AND user_id = $2`, [linkId, userId]);
      if (check.rows.length === 0) return res.status(403).json({ error: "Unauthorized" });

      const updates = [];
      const values = [];
      let idx = 1;

      if (title !== undefined) {
        const cleanTitle = String(title).trim().slice(0, 80);
        if (!cleanTitle) return res.status(400).json({ error: "Invalid title" });
        updates.push(`title = $${idx++}`);
        values.push(cleanTitle);
      }
      if (url !== undefined) {
        const cleanUrl = String(url).trim().slice(0, 500);
        if (!isSafeHttpUrl(cleanUrl)) {
          return res.status(400).json({ success: false, error: "URL must use http or https" });
        }
        updates.push(`url = $${idx++}`);
        values.push(cleanUrl);
      }
      if (is_active !== undefined) { updates.push(`is_active = $${idx++}`); values.push(Boolean(is_active)); }
      if (position !== undefined) {
        const posInt = parseInt(position, 10);
        if (!Number.isInteger(posInt) || posInt < 0 || posInt > 10) {
          return res.status(400).json({ error: "Invalid position" });
        }
        updates.push(`position = $${idx++}`);
        values.push(posInt);
      }

      if (updates.length === 0) return res.json({ success: true });

      values.push(linkId, userId);
      const result = await pool.query(
        `UPDATE user_links SET ${updates.join(', ')} WHERE id = $${idx} AND user_id = $${idx + 1} RETURNING *`,
        values
      );
      res.json({ success: true, link: result.rows[0] });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  // DELETE /api/profile/links/:id
  router.delete("/links/:id", authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      const linkId = parseInt(req.params.id, 10);
      if (!Number.isInteger(linkId) || linkId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid link ID" });
      }
      const del = await pool.query(
        `DELETE FROM user_links WHERE id = $1 AND user_id = $2 RETURNING id`,
        [linkId, userId]
      );
      if (del.rows.length === 0) {
        return res.status(404).json({ success: false, error: "Link not found" });
      }
      res.json({ success: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  // POST /api/profile/links/:id/click - Track click
  router.post("/links/:id/click", async (req, res) => {
    try {
      const linkId = parseInt(req.params.id, 10);
      if (!Number.isInteger(linkId) || linkId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid link ID" });
      }
      await pool.query(`UPDATE user_links SET clicks = clicks + 1 WHERE id = $1`, [linkId]);
      res.json({ success: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  /* ─── Profile Customization ─── */
  
  // PUT /api/profile/theme
  router.put("/theme", authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      const { theme } = req.body;
      const validThemes = ['dark', 'midnight-blue', 'neon-purple'];
      if (!validThemes.includes(theme)) return res.status(400).json({ error: "Invalid theme" });

      await pool.query(`UPDATE users SET profile_theme = $1 WHERE id = $2`, [theme, userId]);
      res.json({ success: true, theme });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  return router;
};

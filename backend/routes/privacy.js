const express = require('express');
const router = express.Router();
const { pool } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { clearPublicCaches } = require('../utils/ttlCache');
const { applyPrivateNoStore } = require('../utils/visibility');

const CONTROL_VALUES = new Set(['EVERYONE', 'FOLLOWERS', 'NOBODY', 'NONE']);

router.get('/', authMiddleware, async (req, res) => {
  applyPrivateNoStore(res);
  try {
    const userId = req.auth.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Authentication required' });

    const result = await pool.query(
      'SELECT private_account, messaging_control, comments_control, mentions_control, tags_control, activity_visibility FROM privacy_settings WHERE user_id = $1',
      [userId]
    );

    if (result.rows.length === 0) {
      return res.json({
        success: true,
        privacy: {
          private_account: false,
          messaging_control: 'EVERYONE',
          comments_control: 'EVERYONE',
          mentions_control: 'EVERYONE',
          tags_control: 'EVERYONE',
          activity_visibility: true,
        },
      });
    }

    return res.json({ success: true, privacy: result.rows[0] });
  } catch (err) {
    console.error('Privacy fetch error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch privacy settings' });
  }
});

router.put('/', authMiddleware, async (req, res) => {
  applyPrivateNoStore(res);
  const userId = req.auth.userId;
  if (!userId) return res.status(401).json({ success: false, error: 'Authentication required' });

  const updates = [];
  const values = [];
  let paramIndex = 1;
  let syncedPrivateAccount;

  if (req.body.private_account !== undefined) {
    if (typeof req.body.private_account !== 'boolean') {
      return res.status(400).json({ error: 'private_account must be boolean' });
    }
    syncedPrivateAccount = req.body.private_account;
    updates.push(`private_account = $${paramIndex++}`);
    values.push(req.body.private_account);
  }

  if (req.body.activity_visibility !== undefined) {
    if (typeof req.body.activity_visibility !== 'boolean') {
      return res.status(400).json({ error: 'activity_visibility must be boolean' });
    }
    updates.push(`activity_visibility = $${paramIndex++}`);
    values.push(req.body.activity_visibility);
  }

  for (const field of ['messaging_control', 'comments_control', 'mentions_control', 'tags_control']) {
    if (req.body[field] !== undefined) {
      const normalized = String(req.body[field] || '').trim().toUpperCase();
      if (!CONTROL_VALUES.has(normalized)) {
        return res.status(400).json({ error: `Invalid ${field} value` });
      }
      updates.push(`${field} = $${paramIndex++}`);
      values.push(normalized);
    }
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No valid fields provided' });
  }

  values.push(userId);

  try {
    const check = await pool.query('SELECT 1 FROM privacy_settings WHERE user_id = $1', [userId]);
    if (check.rows.length === 0) {
      await pool.query('INSERT INTO privacy_settings (user_id) VALUES ($1)', [userId]);
    }

    const query = `
      UPDATE privacy_settings
      SET ${updates.join(', ')}, updated_at = NOW()
      WHERE user_id = $${paramIndex}
      RETURNING *
    `;

    const result = await pool.query(query, values);

    if (typeof syncedPrivateAccount === 'boolean') {
      await pool.query(
        'UPDATE users SET is_protected = $1, updated_at = NOW() WHERE id = $2',
        [syncedPrivateAccount, userId]
      );
      clearPublicCaches();
      req.app?.invalidateSitemapCache?.();
    }

    return res.json({ success: true, privacy: result.rows[0] });
  } catch (err) {
    console.error('Privacy update error:', err.message);
    return res.status(500).json({ error: 'Failed to update privacy settings' });
  }
});

module.exports = router;

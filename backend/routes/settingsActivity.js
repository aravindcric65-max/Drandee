'use strict';
const express = require('express');
const authMiddleware = require('../middleware/auth');
const { activityLimiter } = require('../utils/rateLimiters');
const { logger } = require('../utils/logger');

function maskIp(ip) {
  if (!ip || typeof ip !== 'string' || ip.trim() === '') return 'Unknown';
  const t = ip.trim();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(t)) {
    const parts = t.split('.');
    return `${parts[0]}.${parts[1]}.x.x`;
  }
  if (t.includes(':')) {
    const first = t.split(':')[0] || 'xxxx';
    return `${first}:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx`;
  }
  return 'Unknown';
}

function clamp(val, min, max, def) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(Math.max(n, min), max);
}

module.exports = (pool) => {
  const router = express.Router();

  // GET /api/settings/activity?type=logins|sessions|account&limit=&offset=
  router.get('/', authMiddleware, activityLimiter, async (req, res) => {
    const userId = req.auth?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }

    const type   = ['logins', 'sessions', 'account'].includes(req.query.type) ? req.query.type : 'logins';
    const limit  = clamp(req.query.limit,  1, 50, 20);
    const offset = clamp(req.query.offset, 0, 1000, 0);

    res.set('Cache-Control', 'private, no-store');

    try {
      if (type === 'logins') {
        const result = await pool.query(
          `SELECT provider, status, device, browser, platform, ip_address, created_at
           FROM login_history
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT $2 OFFSET $3`,
          [userId, limit + 1, offset]
        );
        const hasMore = result.rows.length > limit;
        const items = result.rows.slice(0, limit).map(r => ({
          provider:   r.provider   || null,
          status:     r.status     || null,
          device:     r.device     || null,
          browser:    r.browser    || null,
          platform:   r.platform   || null,
          ip:         maskIp(r.ip_address),
          createdAt:  r.created_at,
        }));
        return res.json({ success: true, type, items, nextOffset: hasMore ? offset + limit : null, hasMore });
      }

      if (type === 'sessions') {
        const result = await pool.query(
          `SELECT device, browser, platform, ip_address, last_active, created_at
           FROM auth_sessions
           WHERE user_id = $1
           ORDER BY last_active DESC
           LIMIT $2 OFFSET $3`,
          [userId, limit + 1, offset]
        );
        const hasMore = result.rows.length > limit;
        const items = result.rows.slice(0, limit).map(r => ({
          device:     r.device     || null,
          browser:    r.browser    || null,
          platform:   r.platform   || null,
          ip:         maskIp(r.ip_address),
          lastActive: r.last_active,
          createdAt:  r.created_at,
          // isCurrent omitted: token_hash is never matched in this codebase
        }));
        return res.json({ success: true, type, items, nextOffset: hasMore ? offset + limit : null, hasMore });
      }

      if (type === 'account') {
        const result = await pool.query(
          `SELECT status, scheduled_for, created_at, updated_at
           FROM account_deletion_requests
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT $2 OFFSET $3`,
          [userId, limit + 1, offset]
        );
        const hasMore = result.rows.length > limit;
        const items = result.rows.slice(0, limit).map(r => ({
          status:       r.status,
          scheduledFor: r.scheduled_for,
          createdAt:    r.created_at,
          updatedAt:    r.updated_at,
        }));
        return res.json({ success: true, type, items, nextOffset: hasMore ? offset + limit : null, hasMore });
      }
    } catch (err) {
      logger.error(
        { code: err.code, message: err.message, detail: err.detail, route: 'GET /api/settings/activity', type, userId },
        'Activity query failed'
      );
      return res.status(500).json({ success: false, error: 'Failed to load activity' });
    }
  });

  return router;
};

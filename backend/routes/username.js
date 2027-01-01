'use strict';

const express = require('express');
const { usernameAvailableLimiter } = require('../utils/rateLimiters');
const {
  validateUsername,
  normalizeUsername,
  findAvailableUsernameSuggestions,
} = require('../utils/usernameRules');
const { applyPrivateNoStore, resolveOptionalViewer } = require('../utils/visibility');

module.exports = (pool) => {
  const router = express.Router();

  /**
   * GET /api/username/available?u=<candidate>
   * Rate-limited 20 req/min/IP.
   * Returns { available: boolean, reason: 'taken'|'reserved'|'invalid'|'current'|null, suggestions }
   */
  router.get('/available', usernameAvailableLimiter, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const db = req.app?.get?.('db') || pool;
      const raw = req.query.u ?? req.query.username ?? '';
      const requestedNorm = normalizeUsername(raw);
      const viewer = await resolveOptionalViewer(req, db);
      const viewerId = viewer?.userId ?? null;

      if (viewerId && requestedNorm) {
        const curRes = await db.query(
          'SELECT username FROM users WHERE id = $1 LIMIT 1',
          [viewerId]
        );
        const curNorm = normalizeUsername(curRes.rows[0]?.username);
        if (curNorm && requestedNorm === curNorm) {
          return res.json({
            available: true,
            reason: 'current',
            normalized: requestedNorm,
            suggestions: [],
          });
        }
      }

      const validation = validateUsername(raw);
      if (!validation.valid) {
        const mappedReason = validation.reason === 'reserved' ? 'reserved' : 'invalid';
        const suggestions =
          mappedReason === 'reserved'
            ? await findAvailableUsernameSuggestions(db, validation.normalized, 3)
            : [];
        return res.json({
          available: false,
          reason: mappedReason,
          detailReason: validation.reason,
          error: validation.error,
          normalized: validation.normalized,
          suggestions,
        });
      }

      const clean = validation.normalized;
      const existing = viewerId
        ? await db.query(
            'SELECT id FROM users WHERE LOWER(username) = $1 AND id != $2 LIMIT 1',
            [clean, viewerId]
          )
        : await db.query(
            'SELECT id FROM users WHERE LOWER(username) = $1 LIMIT 1',
            [clean]
          );

      if (existing.rows.length > 0) {
        const suggestions = await findAvailableUsernameSuggestions(db, clean, 3);
        return res.json({
          available: false,
          reason: 'taken',
          error: 'Username is already taken.',
          normalized: clean,
          suggestions,
        });
      }

      return res.json({
        available: true,
        reason: null,
        normalized: clean,
        suggestions: [],
      });
    } catch (err) {
      console.error('GET /api/username/available error:', err?.message || err);
      return res.status(500).json({
        available: false,
        reason: 'error',
        error: 'Could not verify username availability right now.',
        suggestions: [],
      });
    }
  });

  return router;
};

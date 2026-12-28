'use strict';

const express = require('express');
const authMiddleware = require('../middleware/auth');
const { formatPost } = require('../models/postModel');
const { normalizeMediaUrl } = require('../utils/mediaUrl');
const {
  applyPrivateNoStore,
  getViewerFromReq,
  buildVisibilityPredicate,
} = require('../utils/visibility');

const VALID_SCOPES = new Set(['all', 'people', 'videos', 'tags', 'audio']);
const UNIFIED_RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 1000;
const SUGGEST_CACHE_TTL_MS = 5 * 60 * 1000;
const TRENDING_CACHE_TTL_MS = 10 * 60 * 1000;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Escapes HTML first, then wraps matched query tokens in <mark>...</mark> (case-insensitive).
 */
function buildHighlight(rawText, rawQuery) {
  const escapedText = escapeHtml(rawText || '');
  const cleanQuery = String(rawQuery || '').trim();
  if (!escapedText || !cleanQuery) return escapedText;

  const terms = Array.from(
    new Set(
      cleanQuery
        .split(/\s+/)
        .map((t) => t.replace(/^#+/, '').trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (terms.length === 0) return escapedText;

  const pattern = new RegExp(`(${terms.map((t) => escapeRegExp(escapeHtml(t))).join('|')})`, 'gi');
  return escapedText.replace(pattern, '<mark>$1</mark>');
}

function extractInterestsArray(userInterestsVal, tableInterestsVal) {
  const collect = new Set();
  for (const src of [userInterestsVal, tableInterestsVal]) {
    if (Array.isArray(src)) {
      for (const item of src) {
        if (typeof item === 'string' && item.trim()) {
          collect.add(item.trim().toLowerCase());
        } else if (item && typeof item === 'object' && typeof item.tag === 'string' && item.tag.trim()) {
          collect.add(item.tag.trim().toLowerCase());
        }
      }
    }
  }
  return Array.from(collect);
}

function getClientIp(req) {
  const forwarded = req.headers && req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || (req.socket && req.socket.remoteAddress) || '127.0.0.1';
}

function interleaveResults({ people, videos, tags, audio }) {
  const buckets = [people, videos, tags, audio].filter((b) => b.length > 0);
  const out = [];
  const maxLen = buckets.reduce((m, b) => Math.max(m, b.length), 0);
  for (let i = 0; i < maxLen; i += 1) {
    for (const bucket of buckets) {
      if (i < bucket.length) out.push(bucket[i]);
    }
  }
  return out;
}

module.exports = (pool) => {
  const router = express.Router();

  // In-memory 30 req/min per IP limiter for unified search endpoints (with TTL eviction)
  const ipRateMap = new Map();
  let lastPruneAt = Date.now();

  const checkIpRateLimit = (ip) => {
    const now = Date.now();
    if (now - lastPruneAt > RATE_WINDOW_MS) {
      for (const [key, entry] of ipRateMap.entries()) {
        if (now > entry.expiresAt) ipRateMap.delete(key);
      }
      lastPruneAt = now;
    }

    const existing = ipRateMap.get(ip);
    const recent = existing ? existing.timestamps.filter((t) => now - t < RATE_WINDOW_MS) : [];
    if (recent.length >= UNIFIED_RATE_LIMIT) {
      ipRateMap.set(ip, { timestamps: recent, expiresAt: now + RATE_WINDOW_MS });
      return false;
    }
    recent.push(now);
    ipRateMap.set(ip, { timestamps: recent, expiresAt: now + RATE_WINDOW_MS });
    return true;
  };

  // In-memory caches for suggest (5 min) and trending (10 min)
  const suggestCache = new Map();
  let trendingCache = null;

  // Legacy per-user rate limit map (kept for legacy sub-endpoints compatibility)
  const rateLimits = {
    MAX_SEARCH_REQUESTS_PER_MINUTE: 60,
    userRequests: new Map(),
  };

  const checkRateLimit = (userId) => {
    const now = Date.now();
    const userReqs = rateLimits.userRequests.get(userId) || [];
    const recentReqs = userReqs.filter((t) => now - t < 60000);
    if (recentReqs.length >= rateLimits.MAX_SEARCH_REQUESTS_PER_MINUTE) {
      return false;
    }
    recentReqs.push(now);
    rateLimits.userRequests.set(userId, recentReqs);
    return true;
  };

  const sanitizeQuery = (query) => {
    if (!query || typeof query !== 'string') return '';
    return query.trim().slice(0, 100);
  };

  const toPositiveInteger = (value, fallback = 0) => {
    const result = parseInt(value, 10);
    return Number.isInteger(result) && result >= 0 ? result : fallback;
  };

  /**
   * Optional auth resolver: populates viewerId & lowercased interests when a valid
   * Firebase JWT is supplied, and degrades cleanly to guest (viewerId = null) otherwise.
   */
  const resolveOptionalViewer = async (req) => {
    let viewerId = req.auth?.userId ?? null;
    let interests = [];

    const loadUserInterests = async (uid) => {
      try {
        const res = await pool.query(
          `SELECT u.interests AS user_interests, ui.interests AS table_interests
           FROM users u
           LEFT JOIN user_interests ui ON ui.user_id = u.id
           WHERE u.id = $1
           LIMIT 1`,
          [uid]
        );
        if (res.rows.length > 0) {
          interests = extractInterestsArray(res.rows[0].user_interests, res.rows[0].table_interests);
        }
      } catch (_) {
        // Optional personalization should never fail search
      }
    };

    if (viewerId != null) {
      await loadUserInterests(viewerId);
      return { viewerId, interests };
    }

    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      if (token) {
        try {
          const { getAuth } = require('../config/firebase');
          const decoded = await getAuth().verifyIdToken(token);
          if (decoded && decoded.uid) {
            const uRow = await pool.query(
              `SELECT u.id, u.account_status, u.interests AS user_interests, ui.interests AS table_interests
               FROM users u
               LEFT JOIN user_interests ui ON ui.user_id = u.id
               WHERE u.firebase_uid = $1
               LIMIT 1`,
              [decoded.uid]
            );
            if (uRow.rows.length > 0) {
              const st = uRow.rows[0].account_status;
              if (st !== 'DEACTIVATED' && st !== 'DELETED' && st !== 'SUSPENDED') {
                viewerId = uRow.rows[0].id;
                interests = extractInterestsArray(
                  uRow.rows[0].user_interests,
                  uRow.rows[0].table_interests
                );
              }
            }
          }
        } catch (_) {
          // Guest or invalid/expired token — continue unauthenticated
        }
      }
    }

    return { viewerId, interests };
  };

  async function searchPeople(q, viewerId, limit, offset) {
    const baseWhere = `
      (u.account_status IS NULL OR u.account_status = 'ACTIVE')
      AND (
        $2::int IS NULL OR (
          NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = $2::int AND ub.blocked_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM user_blocks ub2 WHERE ub2.blocker_id = u.id AND ub2.blocked_id = $2::int)
          AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.user_id = $2::int AND um.muted_id = u.id)
        )
      )
    `;

    const followerExpr = `(SELECT COUNT(*)::int FROM follows fc WHERE fc.following_id = u.id)`;
    const isFollowingExpr = `($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = $2::int AND f.following_id = u.id))`;

    const primarySql = `
      SELECT
        u.id,
        u.username,
        u.name,
        u.profile_pic,
        u.is_protected,
        u.is_verified,
        ${isFollowingExpr} AS is_following,
        (
          (
            0.55 * ts_rank_cd(u.search_vector, websearch_to_tsquery('simple'::regconfig, $1))
            + 0.25 * LN(1 + COALESCE(u.respect_score, 0) + ${followerExpr})
            + 0.15 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - COALESCE(u.last_active_at, u.joined_since, NOW())))) / 3600 / 72.0))
          )
          * (CASE WHEN ${isFollowingExpr} THEN 1.5 ELSE 1.0 END)
        ) AS score
      FROM users u
      WHERE u.search_vector @@ websearch_to_tsquery('simple'::regconfig, $1)
        AND ${baseWhere}
      ORDER BY score DESC, u.id DESC
      LIMIT $3 OFFSET $4
    `;

    const primaryRes = await pool.query(primarySql, [q, viewerId, limit + 1, offset]);
    let rows = primaryRes.rows;

    // Typo / partial-match fallback via pg_trgm similarity() + prefix/substring
    if (offset === 0 && rows.length < 5) {
      const seenIds = rows.map((r) => r.id);
      const remaining = limit + 1 - rows.length;
      const fallbackSql = `
        SELECT
          u.id,
          u.username,
          u.name,
          u.profile_pic,
          u.is_protected,
          u.is_verified,
          ${isFollowingExpr} AS is_following,
          (
            (
              0.55 * GREATEST(similarity(COALESCE(u.username, ''), $1), similarity(COALESCE(u.name, ''), $1), 0.1)
              + 0.25 * LN(1 + COALESCE(u.respect_score, 0) + ${followerExpr})
              + 0.15 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - COALESCE(u.last_active_at, u.joined_since, NOW())))) / 3600 / 72.0))
            )
            * (CASE WHEN ${isFollowingExpr} THEN 1.5 ELSE 1.0 END)
          ) AS score
        FROM users u
        WHERE (u.username % $1 OR u.username ILIKE '%' || $1 || '%' OR u.name ILIKE '%' || $1 || '%')
          AND ${baseWhere}
          AND (cardinality($4::int[]) = 0 OR NOT (u.id = ANY($4::int[])))
        ORDER BY similarity(COALESCE(u.username, ''), $1) DESC, score DESC, u.id DESC
        LIMIT $3
      `;
      const fbRes = await pool.query(fallbackSql, [q, viewerId, remaining, seenIds]);
      rows = rows.concat(fbRes.rows);
    }

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = sliced
      .map((row) => ({
        id: row.id,
        type: 'person',
        username: row.username || '',
        name: row.name || '',
        profilePic: normalizeMediaUrl(row.profile_pic),
        avatarUrl: normalizeMediaUrl(row.profile_pic),
        isFollowing: Boolean(row.is_following),
        isProtected: Boolean(row.is_protected),
        score: Number(Number(row.score || 0).toFixed(6)),
        highlight: buildHighlight(
          row.name ? `${row.name} (@${row.username || ''})` : `@${row.username || ''}`,
          q
        ),
      }))
      .sort((a, b) => b.score - a.score);

    return { items, hasMore };
  }

  async function searchVideos(q, viewerId, interests, limit, offset) {
    const cleanInterests = Array.isArray(interests) ? interests : [];
    const privacyWhere = `
      p.is_deleted = false
      AND COALESCE(p.moderation_status, 'approved') NOT IN ('removed', 'rejected', 'blocked')
      AND (p.visibility IS NULL OR p.visibility IN ('public'))
      AND (p.is_private IS NOT TRUE)
      AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
      AND (
        u.is_protected IS NOT TRUE
        OR ($2::int IS NOT NULL AND u.id = $2::int)
        OR ($2::int IS NOT NULL AND EXISTS (
          SELECT 1 FROM follows fp WHERE fp.follower_id = $2::int AND fp.following_id = u.id
        ))
      )
      AND (
        $2::int IS NULL OR (
          NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = $2::int AND ub.blocked_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM user_blocks ub2 WHERE ub2.blocker_id = u.id AND ub2.blocked_id = $2::int)
          AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.user_id = $2::int AND um.muted_id = u.id)
        )
      )
    `;

    const isFollowedExpr = `($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = $2::int AND f.following_id = COALESCE(p.creator_id, p.user_id)))`;
    const isInterestMatchExprPrimary = `(cardinality($5::text[]) > 0 AND EXISTS (SELECT 1 FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) pt WHERE LOWER(pt) = ANY($5::text[])))`;
    const isInterestMatchExprFallback = `(cardinality($4::text[]) > 0 AND EXISTS (SELECT 1 FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) pt WHERE LOWER(pt) = ANY($4::text[])))`;

    const primarySql = `
      SELECT
        p.id,
        p.thumbnail_url,
        p.image_url,
        p.video_url,
        p.caption,
        p.tags,
        p.duration_ms,
        p.duration,
        p.created_at,
        p.total_respects,
        p.comment_count,
        p.share_count,
        p.save_count,
        u.id AS creator_id,
        u.username AS creator_username,
        u.name AS creator_name,
        u.profile_pic AS creator_avatar,
        (
          (
            0.55 * ts_rank_cd(p.search_vector, websearch_to_tsquery('simple'::regconfig, $1))
            + 0.25 * LN(1 + (
                COALESCE(p.total_respects, 0)
              + 2 * COALESCE(p.comment_count, 0)
              + 3 * COALESCE(p.share_count, 0)
              + 2.5 * COALESCE(p.save_count, 0)
            ))
            + 0.15 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - p.created_at))) / 3600 / 72.0))
          )
          * (CASE WHEN ${isFollowedExpr} THEN 1.5 ELSE 1.0 END)
          * (CASE WHEN ${isInterestMatchExprPrimary} THEN 1.3 ELSE 1.0 END)
        ) AS score
      FROM posts p
      LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
      WHERE p.search_vector @@ websearch_to_tsquery('simple'::regconfig, $1)
        AND ${privacyWhere}
      ORDER BY score DESC, p.created_at DESC
      LIMIT $3 OFFSET $4
    `;

    const primaryRes = await pool.query(primarySql, [q, viewerId, limit + 1, offset, cleanInterests]);
    let rows = primaryRes.rows;

    // Typo fallback: if videos return < 5 rows, query similarity() via pg_trgm + caption/tags match
    if (offset === 0 && rows.length < 5) {
      const seenIds = rows.map((r) => r.id);
      const remaining = limit + 1 - rows.length;
      const fallbackSql = `
        SELECT
          p.id,
          p.thumbnail_url,
          p.image_url,
          p.video_url,
          p.caption,
          p.tags,
          p.duration_ms,
          p.duration,
          p.created_at,
          p.total_respects,
          p.comment_count,
          p.share_count,
          p.save_count,
          u.id AS creator_id,
          u.username AS creator_username,
          u.name AS creator_name,
          u.profile_pic AS creator_avatar,
          (
            (
              0.55 * GREATEST(similarity(COALESCE(p.caption, ''), $1), 0.1)
              + 0.25 * LN(1 + (
                  COALESCE(p.total_respects, 0)
                + 2 * COALESCE(p.comment_count, 0)
                + 3 * COALESCE(p.share_count, 0)
                + 2.5 * COALESCE(p.save_count, 0)
              ))
              + 0.15 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - p.created_at))) / 3600 / 72.0))
            )
            * (CASE WHEN ${isFollowedExpr} THEN 1.5 ELSE 1.0 END)
            * (CASE WHEN ${isInterestMatchExprFallback} THEN 1.3 ELSE 1.0 END)
          ) AS score
        FROM posts p
        LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
        WHERE (
            p.caption % $1
            OR p.caption ILIKE '%' || $1 || '%'
            OR EXISTS (
              SELECT 1 FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) pt WHERE pt ILIKE '%' || $1 || '%'
            )
          )
          AND ${privacyWhere}
          AND (cardinality($5::int[]) = 0 OR NOT (p.id = ANY($5::int[])))
        ORDER BY similarity(COALESCE(p.caption, ''), $1) DESC, score DESC, p.created_at DESC
        LIMIT $3
      `;
      const fbRes = await pool.query(fallbackSql, [q, viewerId, remaining, cleanInterests, seenIds]);
      rows = rows.concat(fbRes.rows);
    }

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = sliced
      .map((row) => ({
        id: row.id,
        type: 'video',
        thumbnailUrl: normalizeMediaUrl(row.thumbnail_url),
        thumbnail_url: normalizeMediaUrl(row.thumbnail_url),
        imageUrl: normalizeMediaUrl(row.image_url),
        thumbnail: normalizeMediaUrl(row.thumbnail_url || row.image_url),
        videoUrl: normalizeMediaUrl(row.video_url),
        caption: row.caption || '',
        tags: Array.isArray(row.tags) ? row.tags : [],
        durationMs: row.duration_ms != null ? Number(row.duration_ms) : (row.duration != null ? Number(row.duration) * 1000 : null),
        createdAt: row.created_at,
        creator: {
          id: row.creator_id,
          username: row.creator_username || '',
          avatarUrl: normalizeMediaUrl(row.creator_avatar),
        },
        respects: parseInt(row.total_respects || 0, 10),
        comments: parseInt(row.comment_count || 0, 10),
        shares: parseInt(row.share_count || 0, 10),
        saves: parseInt(row.save_count || 0, 10),
        score: Number(Number(row.score || 0).toFixed(6)),
        highlight: buildHighlight(row.caption || '', q),
      }))
      .sort((a, b) => b.score - a.score);

    return { items, hasMore };
  }

  async function searchTags(q, viewerId, limit, offset) {
    const sql = `
      SELECT
        TRIM(LEADING '#' FROM t) AS name,
        COUNT(*)::int AS post_count
      FROM posts p
      LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
      CROSS JOIN LATERAL unnest(p.tags) AS t
      WHERE t ILIKE '%' || $1 || '%'
        AND p.is_deleted = false
        AND COALESCE(p.moderation_status, 'approved') NOT IN ('removed', 'rejected', 'blocked')
        AND (p.visibility IS NULL OR p.visibility IN ('public'))
        AND (p.is_private IS NOT TRUE)
        AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
        AND (
          u.is_protected IS NOT TRUE
          OR ($2::int IS NOT NULL AND u.id = $2::int)
          OR ($2::int IS NOT NULL AND EXISTS (
            SELECT 1 FROM follows fp WHERE fp.follower_id = $2::int AND fp.following_id = u.id
          ))
        )
      GROUP BY TRIM(LEADING '#' FROM t)
      ORDER BY post_count DESC, name ASC
      LIMIT $3 OFFSET $4
    `;

    const res = await pool.query(sql, [q, viewerId, limit + 1, offset]);
    const hasMore = res.rows.length > limit;
    const sliced = hasMore ? res.rows.slice(0, limit) : res.rows;
    const items = sliced.map((row) => ({
      id: row.name,
      type: 'tag',
      name: row.name,
      postCount: parseInt(row.post_count || 0, 10),
      score: parseInt(row.post_count || 0, 10),
      highlight: buildHighlight(`#${row.name}`, q),
    }));

    return { items, hasMore };
  }

  async function searchAudio(q, limit, offset) {
    const primaryAudiosSql = `
      SELECT
        a.id,
        a.name,
        a.artist AS artist_or_creator,
        COALESCE(a.usage_count, 0)::int AS usage_count,
        a.thumbnail_url AS cover_url,
        (
          0.55 * ts_rank_cd(a.search_vector, websearch_to_tsquery('simple'::regconfig, $1))
          + 0.25 * LN(1 + COALESCE(a.usage_count, 0))
          + 0.15 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - a.created_at))) / 3600 / 72.0))
        ) AS score
      FROM audios a
      WHERE a.search_vector @@ websearch_to_tsquery('simple'::regconfig, $1)
      ORDER BY score DESC, a.usage_count DESC
      LIMIT $2 OFFSET $3
    `;

    const audiosRes = await pool.query(primaryAudiosSql, [q, limit + 1, offset]);
    let rows = audiosRes.rows;

    if (offset === 0 && rows.length === 0) {
      const audiosFallbackSql = `
        SELECT
          a.id,
          a.name,
          a.artist AS artist_or_creator,
          COALESCE(a.usage_count, 0)::int AS usage_count,
          a.thumbnail_url AS cover_url,
          (
            0.55 * GREATEST(similarity(COALESCE(a.name, ''), $1), 0.1)
            + 0.25 * LN(1 + COALESCE(a.usage_count, 0))
            + 0.15 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - a.created_at))) / 3600 / 72.0))
          ) AS score
        FROM audios a
        WHERE a.name % $1 OR a.name ILIKE '%' || $1 || '%' OR a.artist ILIKE '%' || $1 || '%'
        ORDER BY score DESC, a.usage_count DESC
        LIMIT $2
      `;
      const fbAudios = await pool.query(audiosFallbackSql, [q, limit + 1]);
      rows = fbAudios.rows;
    }

    // Fall back to secondary `audio` table only if `audios` yielded 0 matching rows
    if (rows.length === 0) {
      const secondarySql = `
        SELECT
          a.id,
          a.name,
          a.creator_name AS artist_or_creator,
          COALESCE(a.total_views, 0)::int AS usage_count,
          NULL::text AS cover_url,
          (
            0.55 * GREATEST(
              ts_rank_cd(a.search_vector, websearch_to_tsquery('simple'::regconfig, $1)),
              similarity(COALESCE(a.name, ''), $1)
            )
            + 0.25 * LN(1 + COALESCE(a.total_views, 0))
            + 0.15 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - a.created_at))) / 3600 / 72.0))
          ) AS score
        FROM audio a
        WHERE a.search_vector @@ websearch_to_tsquery('simple'::regconfig, $1)
           OR a.name % $1
           OR a.name ILIKE '%' || $1 || '%'
        ORDER BY score DESC, a.total_views DESC
        LIMIT $2 OFFSET $3
      `;
      const secRes = await pool.query(secondarySql, [q, limit + 1, offset]);
      rows = secRes.rows;
    }

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const items = sliced.map((row) => ({
      id: row.id,
      type: 'audio',
      name: row.name || '',
      artistOrCreator: row.artist_or_creator || '',
      usageCount: parseInt(row.usage_count || 0, 10),
      coverUrl: normalizeMediaUrl(row.cover_url),
      score: Number(Number(row.score || 0).toFixed(6)),
      highlight: buildHighlight(row.name || '', q),
    }));

    return { items, hasMore };
  }

  async function findDidYouMean(q) {
    try {
      const res = await pool.query(
        `SELECT term, sim FROM (
           SELECT username AS term, similarity(username, $1) AS sim
           FROM users
           WHERE username IS NOT NULL
             AND (account_status IS NULL OR account_status = 'ACTIVE')
             AND similarity(username, $1) > 0.3
           UNION ALL
           SELECT name AS term, similarity(name, $1) AS sim
           FROM audios
           WHERE name IS NOT NULL AND similarity(name, $1) > 0.3
           UNION ALL
           SELECT name AS term, similarity(name, $1) AS sim
           FROM audio
           WHERE name IS NOT NULL AND similarity(name, $1) > 0.3
         ) candidates
         ORDER BY sim DESC
         LIMIT 1`,
        [q]
      );
      return res.rows.length > 0 ? res.rows[0].term : null;
    } catch (_) {
      return null;
    }
  }

  /*
   * GET /api/search?q=&scope=all|people|videos|tags|audio&page=1&limit=20
   * Unified ranked full-text search across People, Videos, Tags, Audio.
   */
  router.get('/', async (req, res) => {
    applyPrivateNoStore(res);
    const ip = getClientIp(req);
    if (!checkIpRateLimit(ip)) {
      return res.status(429).json({
        error: 'Too many search requests. Please slow down.',
      });
    }

    const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
    const trimmed = rawQ.trim();
    if (trimmed.length < 2) {
      return res.status(400).json({
        error: 'Search query must be at least 2 characters.',
      });
    }
    const q = trimmed.slice(0, 80);

    const rawScope = typeof req.query.scope === 'string' ? req.query.scope.trim().toLowerCase() : 'all';
    const scope = VALID_SCOPES.has(rawScope) ? rawScope : 'all';

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    try {
      const { viewerId, interests } = await resolveOptionalViewer(req);

      let results = [];
      let hasMore = false;
      let emptyScopes = [];

      if (scope === 'all') {
        const [pRes, vRes, tRes, aRes] = await Promise.all([
          searchPeople(q, viewerId, 6, 0),
          searchVideos(q, viewerId, interests, 6, 0),
          searchTags(q, viewerId, 4, 0),
          searchAudio(q, 4, 0),
        ]);

        results = interleaveResults({
          people: pRes.items,
          videos: vRes.items,
          tags: tRes.items,
          audio: aRes.items,
        });

        if (results.length > 0) {
          if (pRes.items.length === 0) emptyScopes.push('people');
          if (vRes.items.length === 0) emptyScopes.push('videos');
          if (tRes.items.length === 0) emptyScopes.push('tags');
          if (aRes.items.length === 0) emptyScopes.push('audio');
        }
        hasMore = false;
      } else if (scope === 'people') {
        const pRes = await searchPeople(q, viewerId, limit, offset);
        results = pRes.items;
        hasMore = pRes.hasMore;
      } else if (scope === 'videos') {
        const vRes = await searchVideos(q, viewerId, interests, limit, offset);
        results = vRes.items;
        hasMore = vRes.hasMore;
      } else if (scope === 'tags') {
        const tRes = await searchTags(q, viewerId, limit, offset);
        results = tRes.items;
        hasMore = tRes.hasMore;
      } else if (scope === 'audio') {
        const aRes = await searchAudio(q, limit, offset);
        results = aRes.items;
        hasMore = aRes.hasMore;
      }

      const total = results.length;
      const suggestion = total === 0 ? await findDidYouMean(q) : null;

      let queryId = null;
      try {
        const logRes = await pool.query(
          `INSERT INTO search_queries (user_id, query, scope, result_count)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [viewerId, q, scope, total]
        );
        if (logRes.rows[0]?.id != null) {
          queryId = Number(logRes.rows[0].id);
        }
      } catch (_) {
        // Logging failure must never break search
      }

      return res.json({
        results,
        page,
        hasMore,
        total,
        queryId,
        suggestion,
        emptyScopes,
      });
    } catch (err) {
      console.error('Unified search error:', err.message);
      return res.status(500).json({ error: 'Search failed. Please try again.' });
    }
  });

  /*
   * GET /api/search/suggest?q=
   * Prefix autocomplete (top 8 across users, audios, audio) ordered by popularity.
   * 5-min in-memory cache per prefix. Returns [{ type, label, value }].
   */
  router.get('/suggest', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkIpRateLimit(ip)) {
      return res.status(429).json({ error: 'Too many search requests. Please slow down.' });
    }

    const q = (typeof req.query.q === 'string' ? req.query.q : '').trim().slice(0, 80);
    if (q.length < 1) {
      return res.json([]);
    }

    const cacheKey = q.toLowerCase();
    const cached = suggestCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json(cached.data);
    }

    try {
      const prefix = `${q}%`;
      const [usersRes, audiosRes, audioRes] = await Promise.all([
        pool.query(
          `SELECT u.username, u.name, COUNT(f.id)::int AS pop
           FROM users u
           LEFT JOIN follows f ON f.following_id = u.id
           WHERE (u.username ILIKE $1 OR u.name ILIKE $1)
             AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
           GROUP BY u.id, u.username, u.name
           ORDER BY pop DESC, u.id DESC
           LIMIT 8`,
          [prefix]
        ),
        pool.query(
          `SELECT name, COALESCE(usage_count, 0)::int AS pop
           FROM audios
           WHERE name ILIKE $1
           ORDER BY usage_count DESC NULLS LAST, id DESC
           LIMIT 4`,
          [prefix]
        ).catch(() => ({ rows: [] })),
        pool.query(
          `SELECT name, COALESCE(total_views, 0)::int AS pop
           FROM audio
           WHERE name ILIKE $1
           ORDER BY total_views DESC NULLS LAST, id DESC
           LIMIT 4`,
          [prefix]
        ).catch(() => ({ rows: [] })),
      ]);

      const combined = [
        ...usersRes.rows.map((r) => ({
          type: 'person',
          label: r.name ? `${r.name} (@${r.username})` : `@${r.username}`,
          value: r.username || r.name || '',
          pop: Number(r.pop || 0),
        })),
        ...audiosRes.rows.map((r) => ({
          type: 'audio',
          label: r.name,
          value: r.name,
          pop: Number(r.pop || 0),
        })),
        ...audioRes.rows.map((r) => ({
          type: 'audio',
          label: r.name,
          value: r.name,
          pop: Number(r.pop || 0),
        })),
      ]
        .filter((item) => item.value)
        .sort((a, b) => b.pop - a.pop)
        .slice(0, 8)
        .map(({ type, label, value }) => ({ type, label, value }));

      suggestCache.set(cacheKey, { data: combined, expiresAt: Date.now() + SUGGEST_CACHE_TTL_MS });
      return res.json(combined);
    } catch (err) {
      console.error('Search suggest error:', err.message);
      return res.status(500).json({ error: 'Failed to load suggestions.' });
    }
  });

  /*
   * GET /api/search/trending
   * Top 8 lower(query) from search_queries in last 7 days, count DESC.
   * 10-min cache. Returns [{ query, count }].
   */
  router.get('/trending', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkIpRateLimit(ip)) {
      return res.status(429).json({ error: 'Too many search requests. Please slow down.' });
    }

    if (trendingCache && trendingCache.expiresAt > Date.now()) {
      return res.json(trendingCache.data);
    }

    try {
      const result = await pool.query(
        `SELECT LOWER(query) AS query, COUNT(*)::int AS count
         FROM search_queries
         WHERE created_at >= NOW() - INTERVAL '7 days'
           AND query IS NOT NULL
           AND LENGTH(TRIM(query)) >= 2
         GROUP BY LOWER(query)
         ORDER BY count DESC, query ASC
         LIMIT 8`
      );

      const list = result.rows.map((row) => ({
        query: row.query,
        count: parseInt(row.count || 0, 10),
      }));

      trendingCache = { data: list, expiresAt: Date.now() + TRENDING_CACHE_TTL_MS };
      return res.json(list);
    } catch (err) {
      console.error('Trending search error:', err.message);
      return res.status(500).json({ error: 'Failed to load trending searches.' });
    }
  });

  /*
   * POST /api/search/click
   * Body { queryId, clickedId }. Fire-and-forget click tracking. No PII.
   */
  router.post('/click', (req, res) => {
    const queryId = parseInt(req.body?.queryId, 10);
    const rawClicked = req.body?.clickedId;
    const clickedId = parseInt(rawClicked, 10);

    if (!Number.isInteger(queryId) || queryId <= 0) {
      return res.status(400).json({ error: 'Valid queryId required' });
    }

    if (Number.isInteger(clickedId) && clickedId > 0) {
      pool.query(
        'UPDATE search_queries SET clicked_id = $2 WHERE id = $1',
        [queryId, clickedId]
      ).catch(() => {});
    }

    return res.status(200).json({ ok: true });
  });

  /* ============================================================================
   * Legacy sub-endpoints (kept intact for existing tests & backwards callers)
   * ============================================================================ */

  const formatUser = (row, viewer = { userId: null, isPrivileged: false }) => {
    const canSeeFull =
      row.is_protected !== true ||
      viewer.isPrivileged ||
      (viewer.userId != null && String(row.id) === String(viewer.userId)) ||
      Boolean(row.is_following);

    if (row.is_protected === true && !canSeeFull) {
      return {
        id: row.id,
        name: row.name || '',
        username: row.username || '',
        avatar: normalizeMediaUrl(row.avatar_url),
        bio: row.bio || '',
        followerCount: parseInt(row.follower_count || 0, 10),
        isProtected: true,
        isFollowing: false,
      };
    }

    return {
      id: row.id,
      name: row.name,
      username: row.username,
      avatar: normalizeMediaUrl(row.avatar_url),
      bio: row.bio,
      followerCount: parseInt(row.follower_count || 0, 10),
      isVerified: row.is_verified,
      isProtected: Boolean(row.is_protected),
      isFollowing: Boolean(row.is_following),
    };
  };

  const formatHashtag = (row) => ({
    id: row.id,
    tag: row.tag,
    postCount: row.post_count,
    trendingScore: row.trending_score,
  });

  router.get('/posts', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const query = sanitizeQuery(req.query.q);
      const limit = Math.min(toPositiveInteger(req.query.limit) || 20, 100);
      const offset = toPositiveInteger(req.query.offset) || 0;
      const type = req.query.type || 'all';
      const sortBy = req.query.sort || 'relevance';

      if (!checkRateLimit(userId)) {
        return res.status(429).json({
          success: false,
          error: 'Too many requests. Please slow down.',
        });
      }

      if (!query) {
        return res.status(400).json({
          success: false,
          error: 'Search query required',
        });
      }

      const visPredicate = buildVisibilityPredicate({
        viewerParam: '$2',
        userAlias: 'u',
        postAlias: 'p',
        isPrivileged: viewer.isPrivileged,
      });

      const params = [`%${query}%`, userId];
      let whereClause = `
        AND p.is_deleted = false
        AND ${visPredicate}
        AND NOT EXISTS (
          SELECT 1 FROM user_blocks ub
          WHERE ub.blocker_id = $2 AND ub.blocked_id = p.user_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM user_blocks ub2
          WHERE ub2.blocker_id = p.user_id AND ub2.blocked_id = $2
        )
        AND NOT EXISTS (
          SELECT 1 FROM user_mutes um
          WHERE um.user_id = $2 AND um.muted_id = p.user_id
        )
      `;

      if (type === 'video') {
        whereClause += ` AND (p.content_type = 'video' OR p.video_url IS NOT NULL)`;
      } else if (type === 'image') {
        whereClause += ` AND (p.content_type IN ('image', 'carousel') OR p.image_url IS NOT NULL) AND p.video_url IS NULL`;
      } else if (type === 'text') {
        whereClause += ` AND (p.content_type = 'text' OR (p.image_url IS NULL AND p.video_url IS NULL))`;
      }

      let orderBy = 'ts_rank DESC';
      if (sortBy === 'recent') {
        orderBy = 'p.created_at DESC';
      } else if (sortBy === 'popular') {
        orderBy = 'p.total_respects DESC';
      }

      const searchQuery = `
        SELECT
          p.id,
          p.user_id,
          u.name AS creator_name,
          u.username AS creator_username,
          u.profile_pic AS creator_avatar,
          u.identity_level AS creator_identity_level,
          p.caption,
          p.overlay_text,
          p.content_type,
          p.video_url,
          p.image_url,
          p.thumbnail_url,
          p.tags,
          p.total_respects,
          p.comment_count,
          p.share_count,
          p.save_count,
          p.watch_count,
          p.created_at,
          EXISTS (
            SELECT 1 FROM respects r
            WHERE r.post_id = p.id AND r.user_id = $2
          ) AS has_respected,
          EXISTS (
            SELECT 1 FROM saved_posts sp
            WHERE sp.post_id = p.id AND sp.user_id = $2
          ) AS has_saved,
          ts_rank_cd(
            to_tsvector('english', COALESCE(p.caption, '') || ' ' || COALESCE(p.overlay_text, '')),
            plainto_tsquery('english', $1)
          ) AS ts_rank
        FROM posts p
        INNER JOIN users u ON u.id = p.user_id
        WHERE (p.caption ILIKE $1 OR p.overlay_text ILIKE $1 OR p.tags::text ILIKE $1)
          ${whereClause}
        ORDER BY ${orderBy}
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `;

      params.push(limit, offset);

      const result = await pool.query(searchQuery, params);

      pool.query(
        `INSERT INTO search_queries (user_id, query, result_count, created_at)
         VALUES ($1, $2, $3, NOW())`,
        [userId, query, result.rows.length]
      ).catch(() => {});

      return res.json({
        success: true,
        posts: result.rows.map(formatPost),
        pagination: {
          limit,
          offset,
          count: result.rows.length,
          hasMore: result.rows.length === limit,
        },
        query,
        type,
        sortBy,
      });
    } catch (err) {
      console.error('Search posts error:', err.message);
      return res.status(500).json({
        success: false,
        error: 'Server error',
      });
    }
  });

  router.get('/users', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const query = sanitizeQuery(req.query.q);
      const limit = Math.min(toPositiveInteger(req.query.limit) || 20, 100);
      const offset = toPositiveInteger(req.query.offset) || 0;

      if (!checkRateLimit(userId)) {
        return res.status(429).json({
          success: false,
          error: 'Too many requests. Please slow down.',
        });
      }

      if (!query) {
        return res.status(400).json({
          success: false,
          error: 'Search query required',
        });
      }

      const result = await pool.query(
        `SELECT
          id,
          name,
          username,
          profile_pic AS avatar_url,
          bio,
          is_verified,
          is_protected,
          EXISTS (
            SELECT 1 FROM follows f_priv
            WHERE f_priv.follower_id = $2 AND f_priv.following_id = users.id
          ) AS is_following
         FROM users
         WHERE (name ILIKE $1 OR username ILIKE $1)
           AND id != $2
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks ub
             WHERE ub.blocker_id = $2 AND ub.blocked_id = users.id
           )
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks ub2
             WHERE ub2.blocker_id = users.id AND ub2.blocked_id = $2
           )
           AND NOT EXISTS (
             SELECT 1 FROM user_mutes um
             WHERE um.user_id = $2 AND um.muted_id = users.id
           )
         ORDER BY id DESC
         LIMIT $3 OFFSET $4`,
        [`%${query}%`, userId, limit, offset]
      );

      return res.json({
        success: true,
        users: result.rows.map((row) => formatUser(row, viewer)),
        pagination: {
          limit,
          offset,
          count: result.rows.length,
          hasMore: result.rows.length === limit,
        },
        query,
      });
    } catch (err) {
      console.error('Search users error:', err.message);
      return res.status(500).json({
        success: false,
        error: 'Server error',
      });
    }
  });

  router.get('/hashtags', authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      const query = sanitizeQuery(req.query.q);
      const limit = Math.min(toPositiveInteger(req.query.limit) || 20, 100);
      const offset = toPositiveInteger(req.query.offset) || 0;

      if (!checkRateLimit(userId)) {
        return res.status(429).json({
          success: false,
          error: 'Too many requests. Please slow down.',
        });
      }

      if (!query) {
        return res.status(400).json({
          success: false,
          error: 'Search query required',
        });
      }

      const result = await pool.query(
        `SELECT
          id,
          tag,
          post_count,
          trending_score
         FROM hashtags
         WHERE tag ILIKE $1
         ORDER BY trending_score DESC, post_count DESC
         LIMIT $2 OFFSET $3`,
        [`%${query}%`, limit, offset]
      );

      return res.json({
        success: true,
        hashtags: result.rows.map(formatHashtag),
        pagination: {
          limit,
          offset,
          count: result.rows.length,
          hasMore: result.rows.length === limit,
        },
        query,
      });
    } catch (err) {
      console.error('Search hashtags error:', err.message);
      return res.status(500).json({
        success: false,
        error: 'Server error',
      });
    }
  });

  router.get('/suggestions', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const userId = req.auth.userId;
      const query = sanitizeQuery(req.query.q);
      const limit = Math.min(toPositiveInteger(req.query.limit) || 10, 20);

      if (!checkRateLimit(userId)) {
        return res.status(429).json({
          success: false,
          error: 'Too many requests. Please slow down.',
        });
      }

      if (!query || query.length < 2) {
        return res.json({
          success: true,
          suggestions: [],
          query,
        });
      }

      const [users, hashtags, recent] = await Promise.all([
        pool.query(
          `SELECT name, username, profile_pic AS avatar_url, 'user' AS type
           FROM users
           WHERE (name ILIKE $1 OR username ILIKE $1)
           ORDER BY id DESC
           LIMIT $2`,
          [`${query}%`, limit]
        ),
        pool.query(
          `SELECT tag, 'hashtag' AS type
           FROM hashtags
           WHERE tag ILIKE $1
           ORDER BY trending_score DESC
           LIMIT $2`,
          [`${query}%`, limit]
        ).catch(() => ({ rows: [] })),
        pool.query(
          `SELECT query AS text, 'recent' AS type
           FROM search_queries
           WHERE user_id = $1 AND query ILIKE $2
           ORDER BY created_at DESC
           LIMIT $3`,
          [userId, `${query}%`, limit]
        ).catch(() => ({ rows: [] })),
      ]);

      const suggestions = [
        ...users.rows.map((row) => ({
          type: 'user',
          text: row.name,
          subtext: `@${row.username}`,
          avatar: row.avatar_url,
        })),
        ...hashtags.rows.map((row) => ({
          type: 'hashtag',
          text: `#${row.tag}`,
          subtext: 'Hashtag',
        })),
        ...recent.rows.map((row) => ({
          type: 'recent',
          text: row.text,
          subtext: 'Recent search',
        })),
      ].slice(0, limit);

      return res.json({
        success: true,
        suggestions,
        query,
      });
    } catch (err) {
      console.error('Search suggestions error:', err.message);
      return res.status(500).json({
        success: false,
        error: 'Server error',
      });
    }
  });

  router.post('/log', authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      const { query, resultCount, clickedPostId } = req.body;

      if (!query) {
        return res.status(400).json({
          success: false,
          error: 'query required',
        });
      }

      pool.query(
        `INSERT INTO search_queries (
          user_id,
          query,
          result_count,
          clicked_id,
          created_at
        )
        VALUES ($1, $2, $3, $4, NOW())`,
        [userId, query, resultCount || 0, clickedPostId || null]
      ).catch(() => {});

      return res.json({ success: true });
    } catch (err) {
      console.error('Search log error:', err.message);
      return res.status(500).json({
        success: false,
        error: 'Server error',
      });
    }
  });

  return router;
};

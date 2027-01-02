'use strict';

const express = require('express');
const authMiddleware = require('../middleware/auth');
const { formatPost, POST_SELECT_COLUMNS } = require('../models/postModel');
const { normalizeMediaUrl } = require('../utils/mediaUrl');
const {
  applyPrivateNoStore,
  resolveOptionalViewer,
  getViewerFromReq,
  buildVisibilityPredicate,
} = require('../utils/visibility');
const {
  parseSearchQueryOperators,
  resolveTabTypeConflict,
} = require('../utils/searchOperators');
const { validateBody, clampLimit, clampOffset } = require('../utils/validateSchema');

const VALID_TABS = new Set(['all', 'reels', 'theatre', 'photos', 'text', 'people', 'tags']);
const TAB_ALIASES = {
  videos: 'reels',
};
const VALID_SORTS = new Set(['relevance', 'new', 'top']);
const VALID_DATES = new Set(['any', 'day', '24h', 'week', 'month', 'year']);
const VALID_DURATIONS = new Set(['any', 'short', 'medium', 'long']);

const SEARCH_RATE_LIMIT = 30;
const SUGGEST_RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60 * 1000;
const SUGGEST_CACHE_TTL_MS = 60 * 1000;
const TRENDING_CACHE_TTL_MS = 60 * 1000;

function preserveScriptQuery(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 80);
}

function normalizeSearchQuery(raw) {
  return preserveScriptQuery(raw).toLowerCase();
}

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
 * Escapes HTML first, then wraps matched query tokens in <mark>...</mark>.
 * Safe for Tamil, Hindi, English, and mixed-script inputs.
 */
function buildHighlight(rawText, rawQuery) {
  const escapedText = escapeHtml(rawText || '');
  const cleanQuery = preserveScriptQuery(rawQuery);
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

  const pattern = new RegExp(`(${terms.map((t) => escapeRegExp(escapeHtml(t))).join('|')})`, 'giu');
  return escapedText.replace(pattern, '<mark>$1</mark>');
}

function encodeCursor(score, id) {
  if (id == null || !Number.isFinite(Number(score)) || !Number.isInteger(Number(id))) return null;
  return Buffer.from(JSON.stringify({ score: Number(score), id: Number(id) }), 'utf8').toString('base64');
}

function decodeCursor(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    if (
      parsed &&
      typeof parsed === 'object' &&
      Number.isFinite(Number(parsed.score)) &&
      Number.isInteger(Number(parsed.id))
    ) {
      return { score: Number(parsed.score), id: Number(parsed.id) };
    }
  } catch {
    // ignore invalid cursor
  }
  return null;
}

function hasWebsearchOperators(q) {
  return /"|\sOR\s|(?:^|\s)-\S/.test(String(q || ''));
}

function getClientIp(req) {
  const forwarded = req.headers && req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || (req.socket && req.socket.remoteAddress) || '127.0.0.1';
}

function buildDateWhere(dateFilter) {
  const parts = String(dateFilter || 'any')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && s !== 'any');
  if (parts.length === 0) return '';
  if (parts.includes('year')) return `AND p.created_at >= NOW() - INTERVAL '365 days'`;
  if (parts.includes('month')) return `AND p.created_at >= NOW() - INTERVAL '30 days'`;
  if (parts.includes('week')) return `AND p.created_at >= NOW() - INTERVAL '7 days'`;
  if (parts.includes('day') || parts.includes('24h')) {
    return `AND p.created_at >= NOW() - INTERVAL '24 hours'`;
  }
  return '';
}

function buildDurationWhere(durationFilter) {
  const durSecExpr = `COALESCE(NULLIF(p.duration, 0), ROUND(COALESCE(p.duration_ms, med.media_duration_ms, 0) / 1000.0))`;
  const parts = String(durationFilter || 'any')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && s !== 'any');
  if (parts.length === 0) return '';
  const clauses = [];
  if (parts.includes('short')) clauses.push(`(${durSecExpr} > 0 AND ${durSecExpr} < 60)`);
  if (parts.includes('medium')) clauses.push(`(${durSecExpr} >= 60 AND ${durSecExpr} <= 180)`);
  if (parts.includes('long')) clauses.push(`(${durSecExpr} > 180)`);
  if (clauses.length === 0) return '';
  return `AND (${clauses.join(' OR ')})`;
}

function buildPostTabWhere(tab) {
  if (tab === 'reels') {
    return `AND LOWER(COALESCE(p.content_type, '')) = 'reel'`;
  }
  if (tab === 'theatre') {
    return `AND LOWER(COALESCE(p.content_type, '')) = 'long_form'`;
  }
  if (tab === 'photos') {
    return `AND (LOWER(COALESCE(p.content_type, '')) IN ('photo', 'image', 'carousel') OR (p.content_type IS NULL AND LOWER(COALESCE(p.post_type, '')) = 'photo'))`;
  }
  if (tab === 'text') {
    return `AND (LOWER(COALESCE(p.content_type, '')) IN ('text', 'poll') OR LOWER(COALESCE(p.post_type, '')) IN ('text', 'poll'))`;
  }
  return '';
}

module.exports = (pool) => {
  const router = express.Router();

  const createRateChecker = (maxReq) => {
    const map = new Map();
    let lastPruneAt = Date.now();
    return (ip) => {
      const now = Date.now();
      if (now - lastPruneAt > RATE_WINDOW_MS) {
        for (const [k, v] of map.entries()) {
          if (now > v.expiresAt) map.delete(k);
        }
        lastPruneAt = now;
      }
      const existing = map.get(ip);
      const recent = existing ? existing.timestamps.filter((t) => now - t < RATE_WINDOW_MS) : [];
      if (recent.length >= maxReq) {
        map.set(ip, { timestamps: recent, expiresAt: now + RATE_WINDOW_MS });
        return false;
      }
      recent.push(now);
      map.set(ip, { timestamps: recent, expiresAt: now + RATE_WINDOW_MS });
      return true;
    };
  };

  const checkSearchIpLimit = createRateChecker(SEARCH_RATE_LIMIT);
  const checkSuggestIpLimit = createRateChecker(SUGGEST_RATE_LIMIT);

  const suggestCache = new Map();
  let trendingCache = null;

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

  const sanitizeQuery = (query) => preserveScriptQuery(query).slice(0, 100);
  const toPositiveInteger = (value, fallback = 0) => {
    const result = parseInt(value, 10);
    return Number.isInteger(result) && result >= 0 ? result : fallback;
  };

  const buildPostVisibilityWhere = (viewerParam = '$2') => {
    const visPredicate = buildVisibilityPredicate({
      viewerParam,
      userAlias: 'u',
      postAlias: 'p',
      isPrivileged: false,
      checkPostPrivate: true,
    });
    return `
      p.is_deleted = false
      AND COALESCE(p.moderation_status, 'approved') NOT IN ('removed', 'rejected', 'blocked')
      AND (p.status IS NULL OR LOWER(p.status) = 'ready')
      AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
      AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
      AND (
        p.visibility IS NULL
        OR LOWER(p.visibility) = 'public'
        OR (
          ${viewerParam}::int IS NOT NULL
          AND (
            COALESCE(p.creator_id, p.user_id) = ${viewerParam}::int
            OR (
              LOWER(p.visibility) = 'friends'
              AND EXISTS (
                SELECT 1 FROM follows fp
                WHERE fp.follower_id = ${viewerParam}::int
                  AND fp.following_id = COALESCE(p.creator_id, p.user_id)
              )
            )
          )
        )
      )
      AND ${visPredicate}
      AND NOT EXISTS (
        SELECT 1 FROM media md
        WHERE md.video_url = p.video_url
          AND p.video_url IS NOT NULL
          AND md.deleted_at IS NOT NULL
      )
      AND (
        ${viewerParam}::int IS NULL OR (
          NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = ${viewerParam}::int AND ub.blocked_id = COALESCE(p.creator_id, p.user_id))
          AND NOT EXISTS (SELECT 1 FROM user_blocks ub2 WHERE ub2.blocker_id = COALESCE(p.creator_id, p.user_id) AND ub2.blocked_id = ${viewerParam}::int)
          AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.user_id = ${viewerParam}::int AND um.muted_id = COALESCE(p.creator_id, p.user_id))
        )
      )
    `;
  };

  async function searchPosts(q, viewerId, { tab, sort, date, duration, limit, cursorObj, operators = {}, authorId = null }) {
    const cleanTab = TAB_ALIASES[tab] || (VALID_TABS.has(tab) ? tab : 'all');
    const cleanSort = VALID_SORTS.has(sort) ? sort : 'relevance';
    const cleanDate = String(date || 'any');
    const cleanDuration = String(duration || 'any');

    const opType = operators.type || null;
    const effectiveTypeTab =
      opType === 'reel' ? 'reels'
      : opType === 'long_form' ? 'theatre'
      : opType === 'photo' ? 'photos'
      : opType === 'text' ? 'text'
      : cleanTab;

    const textQuery = preserveScriptQuery(q);
    const hasTextQuery = textQuery.length > 0;
    const normQ = normalizeSearchQuery(textQuery);
    const useStrictWebsearch = hasWebsearchOperators(textQuery);
    const privacyWhere = buildPostVisibilityWhere('$2');
    const tabWhere = buildPostTabWhere(effectiveTypeTab);
    const dateWhere = buildDateWhere(cleanDate);
    const durationWhere = buildDurationWhere(cleanDuration);

    const tsvExpr = `COALESCE(p.search_tsv, to_tsvector('simple'::regconfig, COALESCE(p.caption, '') || ' ' || COALESCE(p.text_body, '')))`;
    const tsqueryExpr = `websearch_to_tsquery('simple'::regconfig, $1)`;
    const relevanceExpr = hasTextQuery
      ? `
      (
        0.6 * ts_rank(${tsvExpr}, ${tsqueryExpr})
        + 0.2 * GREATEST(
            similarity(lower(COALESCE(p.caption, '') || ' ' || COALESCE(p.text_body, '')), $3),
            0.0
          )
        + 0.1 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - COALESCE(p.created_at, NOW())))) / 86400.0 / 30.0))
        + 0.1 * LEAST(1.0, (COALESCE(p.total_respects, 0) + COALESCE(p.comment_count, 0))::double precision / 100.0)
      )::double precision
    `
      : `(
        0.8
        + 0.1 * (1.0 / (1.0 + GREATEST(0, EXTRACT(EPOCH FROM (NOW() - COALESCE(p.created_at, NOW())))) / 86400.0 / 30.0))
        + 0.1 * LEAST(1.0, (COALESCE(p.total_respects, 0) + COALESCE(p.comment_count, 0))::double precision / 100.0)
      )::double precision`;

    const sortExpr =
      cleanSort === 'new'
        ? `EXTRACT(EPOCH FROM COALESCE(p.created_at, NOW()))::double precision`
        : cleanSort === 'top'
        ? `(COALESCE(p.total_respects, 0) + COALESCE(p.comment_count, 0))::double precision`
        : relevanceExpr;

    // Match predicate: language-agnostic tsvector OR trigram/substring fallback (and empty tsquery safe)
    const matchWhere = !hasTextQuery
      ? 'TRUE'
      : useStrictWebsearch
      ? `(
          (${tsqueryExpr} <> ''::tsquery AND ${tsvExpr} @@ ${tsqueryExpr})
          OR (${tsqueryExpr} = ''::tsquery AND (
            lower(COALESCE(p.caption, '')) LIKE '%' || $3 || '%'
            OR lower(COALESCE(p.text_body, '')) LIKE '%' || $3 || '%'
          ))
        )`
      : `(
          (${tsqueryExpr} <> ''::tsquery AND ${tsvExpr} @@ ${tsqueryExpr})
          OR lower(COALESCE(p.caption, '')) % $3
          OR lower(COALESCE(p.text_body, '')) % $3
          OR lower(COALESCE(p.caption, '')) LIKE '%' || $3 || '%'
          OR lower(COALESCE(p.text_body, '')) LIKE '%' || $3 || '%'
          OR EXISTS (
            SELECT 1 FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) pt
            WHERE lower(TRIM(LEADING '#' FROM pt)) LIKE '%' || $3 || '%'
          )
        )`;

    const params = [textQuery, viewerId, normQ, limit + 1];
    let operatorWhere = '';
    if (authorId != null) {
      params.push(authorId);
      operatorWhere += ` AND COALESCE(p.creator_id, p.user_id) = $${params.length}`;
    }
    if (Array.isArray(operators.tags) && operators.tags.length > 0) {
      for (const opTag of operators.tags) {
        params.push(String(opTag).toLowerCase());
        operatorWhere += ` AND EXISTS (SELECT 1 FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) opt WHERE lower(TRIM(LEADING '#' FROM opt)) = $${params.length})`;
      }
    }
    if (operators.before) {
      params.push(`${operators.before}T23:59:59.999Z`);
      operatorWhere += ` AND p.created_at <= $${params.length}::timestamptz`;
    }
    if (operators.after) {
      params.push(`${operators.after}T00:00:00.000Z`);
      operatorWhere += ` AND p.created_at >= $${params.length}::timestamptz`;
    }
    const durSecExpr = `COALESCE(NULLIF(p.duration, 0), ROUND(COALESCE(p.duration_ms, med.media_duration_ms, 0) / 1000.0))`;
    if (operators.min != null) {
      params.push(operators.min);
      operatorWhere += ` AND ${durSecExpr} >= $${params.length} AND (LOWER(COALESCE(p.content_type, '')) IN ('reel', 'long_form', 'video'))`;
    }
    if (operators.max != null) {
      params.push(operators.max);
      operatorWhere += ` AND ${durSecExpr} > 0 AND ${durSecExpr} <= $${params.length} AND (LOWER(COALESCE(p.content_type, '')) IN ('reel', 'long_form', 'video'))`;
    }

    let cursorWhere = '';
    if (cursorObj) {
      params.push(cursorObj.score, cursorObj.id);
      const scoreIdx = params.length - 1;
      const idIdx = params.length;
      cursorWhere = `AND (sort_score < $${scoreIdx} OR (sort_score = $${scoreIdx} AND id < $${idIdx}))`;
    }

    const sql = `
      WITH ranked_posts AS (
        SELECT
          ${POST_SELECT_COLUMNS},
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
            SELECT 1 FROM respects r WHERE r.post_id = p.id AND ($2::int IS NOT NULL AND r.user_id = $2::int)
          ) AS has_respected,
          EXISTS (
            SELECT 1 FROM saved_posts sp WHERE sp.post_id = p.id AND ($2::int IS NOT NULL AND sp.user_id = $2::int)
          ) AS has_saved,
          (${sortExpr}) AS sort_score
        FROM posts p
        LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
        LEFT JOIN LATERAL (
          SELECT m.width AS media_width, m.height AS media_height, m.duration_ms AS media_duration_ms
          FROM media m
          WHERE m.video_url = p.video_url AND p.video_url IS NOT NULL AND m.deleted_at IS NULL
          ORDER BY m.created_at DESC
          LIMIT 1
        ) med ON TRUE
        WHERE ${matchWhere}
          AND ${privacyWhere}
          ${tabWhere}
          ${dateWhere}
          ${durationWhere}
          ${operatorWhere}
      )
      SELECT *
      FROM ranked_posts
      WHERE 1=1
        ${cursorWhere}
      ORDER BY sort_score DESC, id DESC
      LIMIT $4
    `;

    const res = await pool.query(sql, params);
    const hasMore = res.rows.length > limit;
    const sliced = hasMore ? res.rows.slice(0, limit) : res.rows;
    const posts = sliced.map((row) => {
      const formatted = formatPost(row, { viewerId }) || {};
      const sortScore = Number(Number(row.sort_score ?? 0).toFixed(6));
      return {
        ...formatted,
        respects: formatted.totalRespects ?? parseInt(row.total_respects || 0, 10),
        comments: formatted.comments ?? parseInt(row.comment_count || 0, 10),
        highlight: buildHighlight(formatted.caption || formatted.text_body || '', q),
        score: sortScore,
      };
    });

    const lastRow = sliced[sliced.length - 1];
    const nextCursor =
      hasMore && lastRow ? encodeCursor(Number(lastRow.sort_score ?? 0), Number(lastRow.id)) : null;

    return { posts, nextCursor, hasMore };
  }

  async function searchPeople(q, viewerId, { limit, cursorObj }) {
    const normQ = normalizeSearchQuery(q);
    const isFollowingExpr = `($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = $2::int AND f.following_id = u.id))`;
    const followerExpr = `(SELECT COUNT(*)::int FROM follows fc WHERE fc.following_id = u.id)`;
    const baseWhere = `
      (u.account_status IS NULL OR u.account_status = 'ACTIVE')
      AND (
        u.is_protected IS NOT TRUE
        OR ($2::int IS NOT NULL AND (u.id = $2::int OR ${isFollowingExpr}))
      )
      AND (
        $2::int IS NULL OR (
          NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = $2::int AND ub.blocked_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM user_blocks ub2 WHERE ub2.blocker_id = u.id AND ub2.blocked_id = $2::int)
          AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.user_id = $2::int AND um.muted_id = u.id)
        )
      )
    `;

    const scoreExpr = `
      (
        0.5 * CASE
          WHEN lower(COALESCE(u.username, '')) LIKE $3 || '%' THEN 1.0
          WHEN lower(COALESCE(u.name, '')) LIKE $3 || '%' THEN 0.85
          ELSE 0.0
        END
        + 0.35 * GREATEST(
          similarity(lower(COALESCE(u.username, '')), $3),
          similarity(lower(COALESCE(u.name, '')), $3)
        )
        + 0.15 * LEAST(1.0, LN(1 + COALESCE(u.respect_score, 0) + ${followerExpr}) / 10.0)
      )::double precision
    `;

    const params = [q, viewerId, normQ, limit + 1];
    let cursorWhere = '';
    if (cursorObj) {
      params.push(cursorObj.score, cursorObj.id);
      cursorWhere = `AND (sort_score < $5 OR (sort_score = $5 AND id < $6))`;
    }

    const sql = `
      WITH ranked_people AS (
        SELECT
          u.id,
          u.username,
          u.name,
          u.profile_pic,
          u.is_protected,
          u.is_verified,
          ${isFollowingExpr} AS is_following,
          (${scoreExpr}) AS sort_score
        FROM users u
        WHERE (
            (websearch_to_tsquery('simple'::regconfig, $1) <> ''::tsquery AND u.search_vector @@ websearch_to_tsquery('simple'::regconfig, $1))
            OR lower(COALESCE(u.username, '')) LIKE '%' || $3 || '%'
            OR lower(COALESCE(u.name, '')) LIKE '%' || $3 || '%'
            OR similarity(lower(COALESCE(u.username, '')), $3) >= 0.25
            OR similarity(lower(COALESCE(u.name, '')), $3) >= 0.25
          )
          AND ${baseWhere}
      )
      SELECT *
      FROM ranked_people
      WHERE 1=1
        ${cursorWhere}
      ORDER BY sort_score DESC, id DESC
      LIMIT $4
    `;

    const res = await pool.query(sql, params);
    const hasMore = res.rows.length > limit;
    const sliced = hasMore ? res.rows.slice(0, limit) : res.rows;
    const people = sliced.map((row) => ({
      id: row.id,
      type: 'person',
      username: row.username || '',
      displayName: row.name || '',
      name: row.name || '',
      avatar: normalizeMediaUrl(row.profile_pic),
      avatarUrl: normalizeMediaUrl(row.profile_pic),
      profilePic: normalizeMediaUrl(row.profile_pic),
      verified: Boolean(row.is_verified),
      isVerified: Boolean(row.is_verified),
      isProtected: Boolean(row.is_protected),
      isFollowing: Boolean(row.is_following),
      score: Number(Number(row.sort_score ?? 0).toFixed(6)),
      highlight: buildHighlight(
        row.name ? `${row.name} (@${row.username || ''})` : `@${row.username || ''}`,
        q
      ),
    }));

    const lastRow = sliced[sliced.length - 1];
    const nextCursor =
      hasMore && lastRow ? encodeCursor(Number(lastRow.sort_score ?? 0), Number(lastRow.id)) : null;

    return { people, nextCursor, hasMore };
  }

  async function searchTags(q, viewerId, { limit, offset = 0 }) {
    const normQ = normalizeSearchQuery(q).replace(/^#+/, '');
    const privacyWhere = buildPostVisibilityWhere('$2');
    const sql = `
      SELECT
        TRIM(LEADING '#' FROM pt) AS name,
        COUNT(*)::int AS count
      FROM posts p
      LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
      CROSS JOIN LATERAL unnest(p.tags) AS pt
      WHERE lower(TRIM(LEADING '#' FROM pt)) LIKE '%' || $1 || '%'
        AND ${privacyWhere}
      GROUP BY TRIM(LEADING '#' FROM pt)
      ORDER BY (lower(TRIM(LEADING '#' FROM pt)) LIKE $1 || '%') DESC, count DESC, name ASC
      LIMIT $3 OFFSET $4
    `;
    const res = await pool.query(sql, [normQ, viewerId, limit + 1, offset]);
    const hasMore = res.rows.length > limit;
    const sliced = hasMore ? res.rows.slice(0, limit) : res.rows;
    const tags = sliced.map((row) => ({
      id: row.name,
      type: 'tag',
      name: row.name,
      count: parseInt(row.count || 0, 10),
      postCount: parseInt(row.count || 0, 10),
      highlight: buildHighlight(`#${row.name}`, q),
    }));
    return { tags, hasMore };
  }

  async function findDidYouMean(q, viewerId) {
    const normQ = normalizeSearchQuery(q);
    if (normQ.length < 2) return null;
    try {
      const res = await pool.query(
        `SELECT term, kind, sim FROM (
           SELECT u.username AS term, 'person' AS kind, similarity(lower(u.username), $1) AS sim
           FROM users u
           WHERE u.username IS NOT NULL
             AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
             AND u.is_protected IS NOT TRUE
             AND (
               $2::int IS NULL OR (
                 NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = $2::int AND ub.blocked_id = u.id)
                 AND NOT EXISTS (SELECT 1 FROM user_blocks ub2 WHERE ub2.blocker_id = u.id AND ub2.blocked_id = $2::int)
               )
             )
             AND similarity(lower(u.username), $1) > 0.4
           UNION ALL
           SELECT t.name AS term, 'tag' AS kind, similarity(lower(t.name), $1) AS sim
           FROM (
             SELECT DISTINCT TRIM(LEADING '#' FROM pt) AS name
             FROM posts p
             CROSS JOIN LATERAL unnest(COALESCE(p.tags, ARRAY[]::text[])) AS pt
             WHERE p.is_deleted = false AND (p.is_private IS NOT TRUE)
             LIMIT 500
           ) t
           WHERE similarity(lower(t.name), $1) > 0.4
         ) candidates
         ORDER BY sim DESC, length(term) ASC
         LIMIT 1`,
        [normQ, viewerId]
      );
      if (res.rows.length > 0 && Number(res.rows[0].sim || 0) > 0.4) {
        return res.rows[0].term;
      }
      return null;
    } catch {
      return null;
    }
  }

  /*
   * GET /api/search/suggest?q=&limit=8
   * Auth optional. Rate limit 60/min per IP. Cache 60s per normalized q.
   * Returns { q, people:[{id,username,displayName,avatar,verified}], tags:[{name,count}], queries:[string] }
   */
  router.get('/suggest', async (req, res) => {
    applyPrivateNoStore(res);
    const ip = getClientIp(req);
    if (!checkSuggestIpLimit(ip)) {
      return res.status(429).json({ error: 'Too many search suggestions requests. Please slow down.' });
    }

    const q = preserveScriptQuery(req.query.q);
    const normQ = normalizeSearchQuery(q);
    if (q.length < 2) {
      return res.status(200).json({ q, people: [], tags: [], queries: [] });
    }

    const maxLimit = Math.min(15, Math.max(1, parseInt(req.query.limit, 10) || 8));
    const viewer = await resolveOptionalViewer(req, pool);
    const viewerId = viewer?.userId ?? null;

    const cachedBase = suggestCache.get(normQ);
    let baseData = cachedBase && cachedBase.expiresAt > Date.now() ? cachedBase.data : null;

    try {
      if (!baseData) {
        const cleanTagPrefix = normQ.replace(/^#+/, '');
        const [peopleRes, tagsRes, popRes] = await Promise.all([
          pool.query(
            `SELECT
               u.id,
               u.username,
               u.name,
               u.profile_pic,
               u.is_verified,
               (lower(COALESCE(u.username, '')) LIKE $1 || '%') AS is_prefix,
               GREATEST(
                 similarity(lower(COALESCE(u.username, '')), $1),
                 similarity(lower(COALESCE(u.name, '')), $1)
               ) AS sim
             FROM users u
             WHERE (u.account_status IS NULL OR u.account_status = 'ACTIVE')
               AND u.is_protected IS NOT TRUE
               AND (
                 lower(COALESCE(u.username, '')) LIKE $1 || '%'
                 OR lower(COALESCE(u.name, '')) LIKE $1 || '%'
                 OR similarity(lower(COALESCE(u.username, '')), $1) >= 0.3
                 OR similarity(lower(COALESCE(u.name, '')), $1) >= 0.3
               )
             ORDER BY is_prefix DESC, sim DESC, u.id DESC
             LIMIT 6`,
            [normQ]
          ),
          pool.query(
            `SELECT
               TRIM(LEADING '#' FROM pt) AS name,
               COUNT(*)::int AS count
             FROM posts p
             LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
             CROSS JOIN LATERAL unnest(p.tags) AS pt
             WHERE lower(TRIM(LEADING '#' FROM pt)) LIKE $1 || '%'
               AND p.is_deleted = false
               AND COALESCE(p.moderation_status, 'approved') NOT IN ('removed', 'rejected', 'blocked')
               AND (p.status IS NULL OR LOWER(p.status) = 'ready')
               AND (p.visibility IS NULL OR LOWER(p.visibility) = 'public')
               AND (p.is_private IS NOT TRUE)
               AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
               AND (u.is_protected IS NOT TRUE)
             GROUP BY TRIM(LEADING '#' FROM pt)
             ORDER BY count DESC, name ASC
             LIMIT 3`,
            [cleanTagPrefix]
          ).catch(() => ({ rows: [] })),
          pool.query(
            `SELECT MIN(q) AS term, COUNT(*)::int AS cnt
             FROM search_log
             WHERE normalized_q LIKE '%' || $1 || '%'
               AND created_at >= NOW() - INTERVAL '30 days'
             GROUP BY normalized_q
             ORDER BY cnt DESC, term ASC
             LIMIT 4`,
            [normQ]
          ).catch(() => ({ rows: [] })),
        ]);

        baseData = {
          people: peopleRes.rows.map((r) => ({
            id: r.id,
            username: r.username || '',
            displayName: r.name || '',
            avatar: normalizeMediaUrl(r.profile_pic),
            verified: Boolean(r.is_verified),
          })),
          tags: tagsRes.rows.slice(0, 3).map((r) => ({
            name: r.name,
            count: parseInt(r.count || 0, 10),
          })),
          popularQueries: popRes.rows.map((r) => r.term).filter(Boolean),
        };
        suggestCache.set(normQ, { data: baseData, expiresAt: Date.now() + SUGGEST_CACHE_TTL_MS });
      }

      let people = baseData.people;
      let userRecent = [];
      if (viewerId != null) {
        const [blkRes, recRes] = await Promise.all([
          pool.query(
            `SELECT blocked_id AS uid FROM user_blocks WHERE blocker_id = $1
             UNION
             SELECT blocker_id AS uid FROM user_blocks WHERE blocked_id = $1
             UNION
             SELECT muted_id AS uid FROM user_mutes WHERE user_id = $1`,
            [viewerId]
          ).catch(() => ({ rows: [] })),
          pool.query(
            `SELECT DISTINCT q
             FROM user_recent_searches
             WHERE user_id = $1 AND normalized_q LIKE '%' || $2 || '%'
             ORDER BY q ASC
             LIMIT 2`,
            [viewerId, normQ]
          ).catch(() => ({ rows: [] })),
        ]);
        const blockedSet = new Set(blkRes.rows.map((r) => String(r.uid)));
        people = people.filter((p) => !blockedSet.has(String(p.id)));
        userRecent = recRes.rows.map((r) => r.q).filter(Boolean);
      }

      const seenQ = new Set();
      const queries = [];
      for (const item of [...userRecent, ...(baseData.popularQueries || [])]) {
        const key = String(item || '').trim().toLowerCase();
        if (!key || seenQ.has(key)) continue;
        seenQ.add(key);
        queries.push(String(item).trim());
        if (queries.length >= 2) break;
      }

      return res.status(200).json({
        q,
        people: people.slice(0, Math.min(3, maxLimit)),
        tags: baseData.tags.slice(0, Math.min(3, maxLimit)),
        queries: queries.slice(0, 2),
      });
    } catch (err) {
      console.error('Search suggest error:', err.message);
      return res.status(500).json({ error: 'Failed to load suggestions.' });
    }
  });

  /*
   * GET /api/search/recent (auth) - last 10 searches for this user
   */
  router.get('/recent', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const result = await pool.query(
        `SELECT q, normalized_q, updated_at
         FROM user_recent_searches
         WHERE user_id = $1
         ORDER BY updated_at DESC, id DESC
         LIMIT 10`,
        [userId]
      );
      return res.json({
        recent: result.rows.map((r) => r.q),
        items: result.rows,
      });
    } catch (err) {
      console.error('GET /search/recent error:', err.message);
      return res.status(500).json({ error: 'Failed to load recent searches.' });
    }
  });

  /*
   * POST /api/search/recent (auth) - { q } upsert, dedupe case-insensitively, cap 10
   */
  router.post('/recent', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const q = preserveScriptQuery(req.body?.q);
      const normQ = normalizeSearchQuery(q);
      if (!q || normQ.length < 1) {
        return res.status(400).json({ error: 'Valid search query required.' });
      }

      await pool.query(
        `INSERT INTO user_recent_searches (user_id, q, normalized_q, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (user_id, normalized_q)
         DO UPDATE SET q = EXCLUDED.q, updated_at = NOW()`,
        [userId, q, normQ]
      );

      await pool.query(
        `DELETE FROM user_recent_searches
         WHERE user_id = $1
           AND id NOT IN (
             SELECT id FROM user_recent_searches
             WHERE user_id = $1
             ORDER BY updated_at DESC, id DESC
             LIMIT 10
           )`,
        [userId]
      );

      const listRes = await pool.query(
        `SELECT q, normalized_q, updated_at
         FROM user_recent_searches
         WHERE user_id = $1
         ORDER BY updated_at DESC, id DESC
         LIMIT 10`,
        [userId]
      );

      return res.json({
        ok: true,
        recent: listRes.rows.map((r) => r.q),
        items: listRes.rows,
      });
    } catch (err) {
      console.error('POST /search/recent error:', err.message);
      return res.status(500).json({ error: 'Failed to save recent search.' });
    }
  });

  /*
   * DELETE /api/search/recent (auth) - clear all or single ?q=
   */
  router.delete('/recent', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const targetNorm = normalizeSearchQuery(req.query?.q);
      if (targetNorm) {
        await pool.query(
          `DELETE FROM user_recent_searches WHERE user_id = $1 AND normalized_q = $2`,
          [userId, targetNorm]
        );
      } else {
        await pool.query(`DELETE FROM user_recent_searches WHERE user_id = $1`, [userId]);
      }

      const listRes = await pool.query(
        `SELECT q, normalized_q, updated_at
         FROM user_recent_searches
         WHERE user_id = $1
         ORDER BY updated_at DESC, id DESC
         LIMIT 10`,
        [userId]
      );

      return res.json({
        ok: true,
        recent: listRes.rows.map((r) => r.q),
        items: listRes.rows,
      });
    } catch (err) {
      console.error('DELETE /search/recent error:', err.message);
      return res.status(500).json({ error: 'Failed to clear recent searches.' });
    }
  });

  /*
   * GET /api/search/trending - top 10 search terms in last 7 days from search_log (no PII)
   */
  router.get('/trending', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkSuggestIpLimit(ip)) {
      return res.status(429).json({ error: 'Too many search requests. Please slow down.' });
    }

    if (trendingCache && trendingCache.expiresAt > Date.now()) {
      return res.json({ trending: trendingCache.data });
    }

    try {
      const result = await pool.query(
        `SELECT MIN(q) AS q, normalized_q, COUNT(*)::int AS count
         FROM search_log
         WHERE created_at >= NOW() - INTERVAL '7 days'
           AND q IS NOT NULL
           AND LENGTH(TRIM(q)) >= 2
         GROUP BY normalized_q
         ORDER BY count DESC, normalized_q ASC
         LIMIT 10`
      );

      const list = result.rows.map((row) => ({
        q: row.q,
        query: row.q,
        count: parseInt(row.count || 0, 10),
      }));

      trendingCache = { data: list, expiresAt: Date.now() + TRENDING_CACHE_TTL_MS };
      return res.json({ trending: list });
    } catch (err) {
      console.error('Trending search error:', err.message);
      return res.status(500).json({ error: 'Failed to load trending searches.' });
    }
  });

  /*
   * S3 Saved Searches: GET / POST / PATCH / DELETE /api/search/saved (auth)
   * Cap 25 per user. Label defaults to query text q when omitted.
   */
  router.get('/saved', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const result = await pool.query(
        `SELECT id, label, query, created_at
         FROM saved_searches
         WHERE user_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT 25`,
        [userId]
      );
      return res.json({ saved: result.rows });
    } catch (err) {
      console.error('GET /search/saved error:', err.message);
      return res.status(500).json({ error: 'Failed to load saved searches.' });
    }
  });

  router.post('/saved', authMiddleware, validateBody({
    q: { type: 'string', max: 200 },
    label: { type: 'string', max: 80 },
    tab: { type: 'string', max: 20 },
    sort: { type: 'string', max: 20 },
    date: { type: 'string', max: 40 },
    duration: { type: 'string', max: 40 },
    query: { type: 'object' },
  }), async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const rawQ = preserveScriptQuery(req.body?.q || req.body?.query?.q);
      if (!rawQ) {
        return res.status(400).json({ error: 'Search query is required to save.' });
      }
      const rawLabel = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 80) : '';
      const label = rawLabel || rawQ;

      const queryObj = {
        q: rawQ,
        tab: TAB_ALIASES[req.body?.tab] || (VALID_TABS.has(req.body?.tab) ? req.body.tab : 'all'),
        sort: VALID_SORTS.has(req.body?.sort) ? req.body.sort : 'relevance',
        date: String(req.body?.date || 'any').slice(0, 40),
        duration: String(req.body?.duration || 'any').slice(0, 40),
      };

      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM saved_searches WHERE user_id = $1`,
        [userId]
      );
      if (parseInt(countRes.rows[0]?.cnt || 0, 10) >= 25) {
        return res.status(400).json({
          error: 'Saved search limit of 25 reached. Delete an older saved search first.',
        });
      }

      const ins = await pool.query(
        `INSERT INTO saved_searches (user_id, label, query, created_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         RETURNING id, label, query, created_at`,
        [userId, label, JSON.stringify(queryObj)]
      );

      return res.status(201).json({ ok: true, saved: ins.rows[0] });
    } catch (err) {
      console.error('POST /search/saved error:', err.message);
      return res.status(500).json({ error: 'Failed to save search.' });
    }
  });

  router.patch('/saved/:id', authMiddleware, validateBody({
    label: { type: 'string', min: 1, max: 80, required: true },
  }), async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const savedId = parseInt(req.params.id, 10);
      const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 80) : '';
      if (!Number.isInteger(savedId) || savedId <= 0 || !label) {
        return res.status(400).json({ error: 'Valid saved search id and label required.' });
      }
      const upd = await pool.query(
        `UPDATE saved_searches
         SET label = $1
         WHERE id = $2 AND user_id = $3
         RETURNING id, label, query, created_at`,
        [label, savedId, userId]
      );
      if (upd.rows.length === 0) {
        return res.status(404).json({ error: 'Saved search not found.' });
      }
      return res.json({ ok: true, saved: upd.rows[0] });
    } catch (err) {
      console.error('PATCH /search/saved error:', err.message);
      return res.status(500).json({ error: 'Failed to rename saved search.' });
    }
  });

  router.delete('/saved/:id', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const savedId = parseInt(req.params.id, 10);
      if (!Number.isInteger(savedId) || savedId <= 0) {
        return res.status(400).json({ error: 'Valid saved search id required.' });
      }
      const del = await pool.query(
        `DELETE FROM saved_searches WHERE id = $1 AND user_id = $2 RETURNING id`,
        [savedId, userId]
      );
      if (del.rows.length === 0) {
        return res.status(404).json({ error: 'Saved search not found.' });
      }
      return res.json({ ok: true, deletedId: savedId });
    } catch (err) {
      console.error('DELETE /search/saved error:', err.message);
      return res.status(500).json({ error: 'Failed to delete saved search.' });
    }
  });

  /*
   * GET /api/search?q=&tab=&sort=&date=&duration=&cursor=&limit=
   * Auth optional. Rate limit 30/min per IP.
   */
  router.get('/', async (req, res) => {
    applyPrivateNoStore(res);
    const ip = getClientIp(req);
    if (!checkSearchIpLimit(ip)) {
      return res.status(429).json({
        error: 'Too many search requests. Please slow down.',
      });
    }

    const q = preserveScriptQuery(req.query.q);
    const parsedOps = parseSearchQueryOperators(q);
    if (parsedOps.error) {
      return res.status(400).json({ error: parsedOps.error });
    }
    const textQuery = preserveScriptQuery(parsedOps.textQuery || '');
    if (!parsedOps.hasOperators && q.length < 2) {
      return res.status(400).json({
        error: 'Search query must be at least 2 characters.',
      });
    }

    const rawTab = String(req.query.tab || req.query.scope || 'all').trim().toLowerCase();
    const mappedTab = TAB_ALIASES[rawTab] || rawTab;
    const requestedTab = VALID_TABS.has(mappedTab) ? mappedTab : 'all';

    const { effectiveTab: tab, tabNote, switchedTab } = resolveTabTypeConflict(
      requestedTab,
      parsedOps.operators.type
    );

    const rawSort = String(req.query.sort || 'relevance').trim().toLowerCase();
    const sort = VALID_SORTS.has(rawSort) ? rawSort : 'relevance';

    const rawDate = String(req.query.date || 'any').trim().toLowerCase();
    const dateParts = rawDate.split(',').map((s) => s.trim()).filter((s) => VALID_DATES.has(s) && s !== 'any');
    const date = dateParts.length > 0 ? dateParts.join(',') : 'any';

    const rawDuration = String(req.query.duration || 'any').trim().toLowerCase();
    const durationParts = rawDuration.split(',').map((s) => s.trim()).filter((s) => VALID_DURATIONS.has(s) && s !== 'any');
    const duration = durationParts.length > 0 ? durationParts.join(',') : 'any';

    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const cursorObj = decodeCursor(req.query.cursor);

    try {
      const viewer = await resolveOptionalViewer(req, pool);
      const viewerId = viewer?.userId ?? null;

      let authorId = null;
      if (parsedOps.operators.from) {
        const userLookup = await pool.query(
          `SELECT id, username, is_protected, account_status FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
          [parsedOps.operators.from]
        );
        if (
          userLookup.rows.length === 0 ||
          (userLookup.rows[0].account_status && userLookup.rows[0].account_status !== 'ACTIVE')
        ) {
          return res.status(400).json({
            error: `Unknown author "@${parsedOps.operators.from}" in from: operator.`,
          });
        }
        authorId = userLookup.rows[0].id;
      }

      let posts = [];
      let people = [];
      let tags = [];
      let nextCursor = null;

      if (tab === 'all') {
        const [pPostRes, pPeopleRes, pTagsRes] = await Promise.all([
          searchPosts(textQuery, viewerId, {
            tab: 'all',
            sort,
            date,
            duration,
            limit,
            cursorObj,
            operators: parsedOps.operators,
            authorId,
          }),
          cursorObj || parsedOps.hasOperators || textQuery.length < 2
            ? Promise.resolve({ people: [] })
            : searchPeople(textQuery, viewerId, { limit: 5, cursorObj: null }),
          cursorObj || parsedOps.hasOperators || textQuery.length < 2
            ? Promise.resolve({ tags: [] })
            : searchTags(textQuery, viewerId, { limit: 5, offset: 0 }),
        ]);
        posts = pPostRes.posts;
        people = pPeopleRes.people;
        tags = pTagsRes.tags;
        nextCursor = pPostRes.nextCursor;
      } else if (tab === 'people') {
        const peopleQuery = textQuery || parsedOps.operators.from || '';
        const pPeopleRes = peopleQuery
          ? await searchPeople(peopleQuery, viewerId, { limit, cursorObj })
          : { people: [], nextCursor: null };
        people = pPeopleRes.people;
        nextCursor = pPeopleRes.nextCursor;
      } else if (tab === 'tags') {
        const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
        const tagQuery = textQuery || parsedOps.operators.tags[0] || '';
        const tRes = tagQuery
          ? await searchTags(tagQuery, viewerId, { limit, offset: (pageNum - 1) * limit })
          : { tags: [], hasMore: false };
        tags = tRes.tags;
        nextCursor = tRes.hasMore ? encodeCursor(tags.length, pageNum + 1) : null;
      } else {
        const pPostRes = await searchPosts(textQuery, viewerId, {
          tab,
          sort,
          date,
          duration,
          limit,
          cursorObj,
          operators: parsedOps.operators,
          authorId,
        });
        posts = pPostRes.posts;
        nextCursor = pPostRes.nextCursor;
      }

      const total = posts.length + people.length + tags.length;
      const didYouMean =
        total === 0 && !cursorObj && textQuery.length >= 2 && !parsedOps.hasOperators
          ? await findDidYouMean(textQuery, viewerId)
          : null;

      if (!cursorObj) {
        const normQ = normalizeSearchQuery(q);
        pool.query(
          `INSERT INTO search_log (user_id, q, normalized_q, created_at)
           VALUES ($1, $2, $3, NOW())`,
          [viewerId, q, normQ]
        ).catch(() => {});
      }

      return res.json({
        q,
        textQuery,
        tab,
        requestedTab,
        tabNote,
        switchedTab,
        parsedOperators: parsedOps.chips,
        sort,
        date,
        duration,
        total,
        nextCursor,
        posts,
        people,
        tags,
        didYouMean,
        suggestion: didYouMean,
      });
    } catch (err) {
      console.error('Search error:', err.message);
      return res.status(500).json({ error: 'Search failed. Please try again.' });
    }
  });

  /*
   * POST /api/search/click (telemetry-safe no-PII click tracking)
   */
  router.post('/click', (_req, res) => {
    return res.status(200).json({ ok: true });
  });

  /* ============================================================================
   * Legacy sub-endpoints (kept for backwards compatibility)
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

  router.get('/posts', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const query = sanitizeQuery(req.query.q);
      const limit = clampLimit(req.query.limit, 20, 50);
      const offset = clampOffset(req.query.offset);
      const type = req.query.type || 'all';
      const sortBy = req.query.sort || 'relevance';

      if (!checkRateLimit(userId)) {
        return res.status(429).json({ success: false, error: 'Too many requests. Please slow down.' });
      }
      if (!query) {
        return res.status(400).json({ success: false, error: 'Search query required' });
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
        AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = $2 AND ub.blocked_id = p.user_id)
        AND NOT EXISTS (SELECT 1 FROM user_blocks ub2 WHERE ub2.blocker_id = p.user_id AND ub2.blocked_id = $2)
        AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.user_id = $2 AND um.muted_id = p.user_id)
      `;

      if (type === 'video') {
        whereClause += ` AND (p.content_type IN ('video', 'reel', 'long_form') OR p.video_url IS NOT NULL)`;
      } else if (type === 'image') {
        whereClause += ` AND (p.content_type IN ('image', 'carousel', 'photo') OR p.image_url IS NOT NULL) AND p.video_url IS NULL`;
      } else if (type === 'text') {
        whereClause += ` AND (p.content_type IN ('text', 'poll') OR (p.image_url IS NULL AND p.video_url IS NULL))`;
      }

      let orderBy = 'ts_rank DESC';
      if (sortBy === 'recent') orderBy = 'p.created_at DESC';
      else if (sortBy === 'popular') orderBy = 'p.total_respects DESC';

      const searchQuery = `
        SELECT
          p.id, p.user_id, u.name AS creator_name, u.username AS creator_username,
          u.profile_pic AS creator_avatar, u.identity_level AS creator_identity_level,
          p.caption, p.overlay_text, p.content_type, p.video_url, p.image_url,
          p.thumbnail_url, p.tags, p.total_respects, p.comment_count,
          p.share_count, p.save_count, p.watch_count, p.created_at,
          EXISTS (SELECT 1 FROM respects r WHERE r.post_id = p.id AND r.user_id = $2) AS has_respected,
          EXISTS (SELECT 1 FROM saved_posts sp WHERE sp.post_id = p.id AND sp.user_id = $2) AS has_saved,
          ts_rank_cd(to_tsvector('simple', COALESCE(p.caption, '') || ' ' || COALESCE(p.text_body, '')), plainto_tsquery('simple', $1)) AS ts_rank
        FROM posts p
        INNER JOIN users u ON u.id = p.user_id
        WHERE (p.caption ILIKE $1 OR p.text_body ILIKE $1 OR p.tags::text ILIKE $1)
          ${whereClause}
        ORDER BY ${orderBy}
        LIMIT $3 OFFSET $4
      `;

      params.push(limit, offset);
      const result = await pool.query(searchQuery, params);
      return res.json({
        success: true,
        posts: result.rows.map(formatPost),
        pagination: { limit, offset, count: result.rows.length, hasMore: result.rows.length === limit },
        query,
        type,
        sortBy,
      });
    } catch (err) {
      console.error('Search posts error:', err.message);
      return res.status(500).json({ success: false, error: 'Server error' });
    }
  });

  router.get('/users', authMiddleware, async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const query = sanitizeQuery(req.query.q);
      const limit = clampLimit(req.query.limit, 20, 50);
      const offset = clampOffset(req.query.offset);

      if (!checkRateLimit(userId)) {
        return res.status(429).json({ success: false, error: 'Too many requests. Please slow down.' });
      }
      if (!query) {
        return res.status(400).json({ success: false, error: 'Search query required' });
      }

      const result = await pool.query(
        `SELECT id, name, username, profile_pic AS avatar_url, bio, is_verified, is_protected,
                EXISTS (SELECT 1 FROM follows f_priv WHERE f_priv.follower_id = $2 AND f_priv.following_id = users.id) AS is_following
         FROM users
         WHERE (name ILIKE $1 OR username ILIKE $1)
           AND id != $2
           AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = $2 AND ub.blocked_id = users.id)
           AND NOT EXISTS (SELECT 1 FROM user_blocks ub2 WHERE ub2.blocker_id = users.id AND ub2.blocked_id = $2)
           AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.user_id = $2 AND um.muted_id = users.id)
         ORDER BY id DESC
         LIMIT $3 OFFSET $4`,
        [`%${query}%`, userId, limit, offset]
      );

      return res.json({
        success: true,
        users: result.rows.map((row) => formatUser(row, viewer)),
        pagination: { limit, offset, count: result.rows.length, hasMore: result.rows.length === limit },
        query,
      });
    } catch (err) {
      console.error('Search users error:', err.message);
      return res.status(500).json({ success: false, error: 'Server error' });
    }
  });

  return router;
};

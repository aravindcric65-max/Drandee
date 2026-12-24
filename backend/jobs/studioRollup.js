'use strict';

/**
 * Drandee Studio Daily Rollup Job (Idempotent CLI / Scheduled Worker)
 *
 * Aggregates raw engagement & profile visit tables into:
 *   - daily_post_stats
 *   - daily_creator_stats
 *
 * Rank Score Formula (weighted sum per creator per stat_date):
 *   rank_score = (respects * 3) + (views * 1) + (profile_visits * 2)
 *   - respects:       weight 3 (strongest creator quality signal)
 *   - profile_visits: weight 2 (high creator intent signal)
 *   - views:          weight 1 (baseline reach signal)
 *
 * Usage (CLI only; no public HTTP routes):
 *   node jobs/studioRollup.js [YYYY-MM-DD]
 *   npm run rollup:studio -- 2026-12-24
 */

const RANK_WEIGHTS = Object.freeze({
  respects: 3,
  views: 1,
  profile_visits: 2,
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function getYesterdayDateString(now = new Date()) {
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return yesterday.toISOString().slice(0, 10);
}

function resolveTargetDate(inputDate, now = new Date()) {
  if (!inputDate) return getYesterdayDateString(now);
  const trimmed = String(inputDate).trim();
  if (!DATE_RE.test(trimmed)) {
    throw new Error(`Invalid target date "${trimmed}". Expected YYYY-MM-DD.`);
  }
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new Error(`Invalid calendar date "${trimmed}".`);
  }
  return trimmed;
}

function parseCliDateArg(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--date' && argv[i + 1]) {
      return argv[i + 1];
    }
    if (arg.startsWith('--date=')) {
      return arg.slice('--date='.length);
    }
    if (!arg.startsWith('-')) {
      return arg;
    }
  }
  return null;
}

const POST_ROLLUP_SQL = `
  WITH post_views AS (
    SELECT post_id, COUNT(*)::bigint AS views
    FROM watch_sessions
    WHERE created_at::date = $1::date
    GROUP BY post_id
  ),
  post_respects AS (
    SELECT post_id, COUNT(*)::bigint AS respects
    FROM respects
    WHERE created_at::date = $1::date
    GROUP BY post_id
  ),
  post_shares AS (
    SELECT post_id, COUNT(*)::bigint AS shares
    FROM shares
    WHERE created_at::date = $1::date
    GROUP BY post_id
  ),
  post_saves AS (
    SELECT post_id, COUNT(*)::bigint AS saves
    FROM saved_posts
    WHERE created_at::date = $1::date
    GROUP BY post_id
  ),
  combined AS (
    SELECT
      p.id AS post_id,
      $1::date AS stat_date,
      COALESCE(pv.views, 0)::bigint AS views,
      COALESCE(pr.respects, 0)::bigint AS respects,
      COALESCE(ps.shares, 0)::bigint AS shares,
      COALESCE(psa.saves, 0)::bigint AS saves
    FROM posts p
    LEFT JOIN post_views pv ON pv.post_id = p.id
    LEFT JOIN post_respects pr ON pr.post_id = p.id
    LEFT JOIN post_shares ps ON ps.post_id = p.id
    LEFT JOIN post_saves psa ON psa.post_id = p.id
    WHERE p.is_deleted = false
      AND (
        pv.views IS NOT NULL
        OR pr.respects IS NOT NULL
        OR ps.shares IS NOT NULL
        OR psa.saves IS NOT NULL
      )
  )
  INSERT INTO daily_post_stats (
    post_id,
    stat_date,
    views,
    respects,
    shares,
    saves,
    updated_at
  )
  SELECT
    post_id,
    stat_date,
    views,
    respects,
    shares,
    saves,
    NOW()
  FROM combined
  ON CONFLICT (post_id, stat_date) DO UPDATE SET
    views = EXCLUDED.views,
    respects = EXCLUDED.respects,
    shares = EXCLUDED.shares,
    saves = EXCLUDED.saves,
    updated_at = NOW()
`;

function buildCreatorRollupSql({ includeProfileVisits = true } = {}) {
  const visitsCte = includeProfileVisits
    ? `
  creator_visits AS (
    SELECT
      pv.profile_user_id AS creator_id,
      COUNT(*)::bigint AS profile_visits
    FROM profile_visits pv
    WHERE pv.created_at::date = $1::date
    GROUP BY pv.profile_user_id
  ),`
    : `
  creator_visits AS (
    SELECT NULL::integer AS creator_id, 0::bigint AS profile_visits WHERE false
  ),`;

  return `
  WITH creator_views AS (
    SELECT
      COALESCE(p.creator_id, p.user_id) AS creator_id,
      COUNT(*)::bigint AS views
    FROM watch_sessions ws
    INNER JOIN posts p ON p.id = ws.post_id
    WHERE ws.created_at::date = $1::date
      AND p.is_deleted = false
      AND COALESCE(p.creator_id, p.user_id) IS NOT NULL
    GROUP BY COALESCE(p.creator_id, p.user_id)
  ),
  creator_respects AS (
    SELECT
      COALESCE(p.creator_id, p.user_id) AS creator_id,
      COUNT(*)::bigint AS respects,
      COUNT(DISTINCT r.user_id)::integer AS unique_respecters
    FROM respects r
    INNER JOIN posts p ON p.id = r.post_id
    WHERE r.created_at::date = $1::date
      AND p.is_deleted = false
      AND COALESCE(p.creator_id, p.user_id) IS NOT NULL
    GROUP BY COALESCE(p.creator_id, p.user_id)
  ),${visitsCte}
  combined AS (
    SELECT
      u.id AS creator_id,
      $1::date AS stat_date,
      COALESCE(cv.views, 0)::bigint AS views,
      COALESCE(cr.respects, 0)::bigint AS respects,
      COALESCE(cvi.profile_visits, 0)::bigint AS profile_visits,
      COALESCE(cr.unique_respecters, 0)::integer AS unique_respecters,
      (
        COALESCE(cr.respects, 0) * ${RANK_WEIGHTS.respects} +
        COALESCE(cv.views, 0) * ${RANK_WEIGHTS.views} +
        COALESCE(cvi.profile_visits, 0) * ${RANK_WEIGHTS.profile_visits}
      )::numeric(10,2) AS rank_score
    FROM users u
    LEFT JOIN creator_views cv ON cv.creator_id = u.id
    LEFT JOIN creator_respects cr ON cr.creator_id = u.id
    LEFT JOIN creator_visits cvi ON cvi.creator_id = u.id
    WHERE cv.creator_id IS NOT NULL
       OR cr.creator_id IS NOT NULL
       OR cvi.creator_id IS NOT NULL
  )
  INSERT INTO daily_creator_stats (
    creator_id,
    stat_date,
    views,
    respects,
    profile_visits,
    unique_respecters,
    rank_score,
    updated_at
  )
  SELECT
    creator_id,
    stat_date,
    views,
    respects,
    profile_visits,
    unique_respecters,
    rank_score,
    NOW()
  FROM combined
  ON CONFLICT (creator_id, stat_date) DO UPDATE SET
    views = EXCLUDED.views,
    respects = EXCLUDED.respects,
    profile_visits = EXCLUDED.profile_visits,
    unique_respecters = EXCLUDED.unique_respecters,
    rank_score = EXCLUDED.rank_score,
    updated_at = NOW()
`;
}

const CREATOR_ROLLUP_SQL = buildCreatorRollupSql({ includeProfileVisits: true });
const CREATOR_ROLLUP_SQL_NO_VISITS = buildCreatorRollupSql({ includeProfileVisits: false });

async function runStudioRollup({ pool, targetDate = null, logger = console } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new Error('Database pool is required');
  }

  const statDate = resolveTargetDate(targetDate);
  const summary = {
    statDate,
    weights: RANK_WEIGHTS,
    postStatsRows: 0,
    creatorStatsRows: 0,
    errors: [],
  };

  try {
    const postRes = await pool.query(POST_ROLLUP_SQL, [statDate]);
    summary.postStatsRows = Number(postRes?.rowCount) || 0;
  } catch (err) {
    logger.error(`[studioRollup] daily_post_stats failed for ${statDate}:`, err.message);
    summary.errors.push({ step: 'daily_post_stats', message: err.message });
  }

  try {
    const creatorRes = await pool.query(CREATOR_ROLLUP_SQL, [statDate]);
    summary.creatorStatsRows = Number(creatorRes?.rowCount) || 0;
  } catch (err) {
    if (err?.code === '42P01' && /profile_visits/i.test(err.message || '')) {
      logger.warn(`[studioRollup] profile_visits table missing; falling back to 0 visits for ${statDate}`);
      try {
        const fallbackRes = await pool.query(CREATOR_ROLLUP_SQL_NO_VISITS, [statDate]);
        summary.creatorStatsRows = Number(fallbackRes?.rowCount) || 0;
      } catch (fallbackErr) {
        logger.error(`[studioRollup] daily_creator_stats fallback failed for ${statDate}:`, fallbackErr.message);
        summary.errors.push({ step: 'daily_creator_stats', message: fallbackErr.message });
      }
    } else {
      logger.error(`[studioRollup] daily_creator_stats failed for ${statDate}:`, err.message);
      summary.errors.push({ step: 'daily_creator_stats', message: err.message });
    }
  }

  return summary;
}

if (require.main === module) {
  require('dotenv').config();
  const { pool } = require('../config/database');
  const cliDate = parseCliDateArg();

  runStudioRollup({ pool, targetDate: cliDate })
    .then(async (summary) => {
      console.log('[studioRollup] Completed:', JSON.stringify(summary));
      await pool.end().catch(() => {});
      process.exit(summary.errors.length > 0 ? 1 : 0);
    })
    .catch(async (err) => {
      console.error('[studioRollup] Fatal error:', err.message);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}

module.exports = {
  RANK_WEIGHTS,
  POST_ROLLUP_SQL,
  CREATOR_ROLLUP_SQL,
  CREATOR_ROLLUP_SQL_NO_VISITS,
  getYesterdayDateString,
  resolveTargetDate,
  parseCliDateArg,
  runStudioRollup,
};

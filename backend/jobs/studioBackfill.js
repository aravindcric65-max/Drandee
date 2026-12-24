'use strict';

/**
 * Drandee Studio Historical Backfill Job (Idempotent CLI / One-Off Seeder)
 *
 * Seeds daily_post_stats and daily_creator_stats from existing aggregate
 * columns on posts (watch_count, total_respects, share_count, save_count)
 * grouped by each post's creation date so the Studio dashboard is populated
 * on first load without double-counting on repeated runs.
 *
 * Uses GREATEST(...) on conflict so re-running never inflates or downgrades
 * existing daily rollup metrics.
 *
 * Usage (CLI only; no public HTTP routes):
 *   node jobs/studioBackfill.js
 *   npm run backfill:studio
 */

const { RANK_WEIGHTS } = require('./studioRollup');

const POST_BACKFILL_SQL = `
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
    p.id AS post_id,
    COALESCE(p.created_at::date, CURRENT_DATE) AS stat_date,
    COALESCE(p.watch_count, 0)::bigint AS views,
    COALESCE(p.total_respects, 0)::bigint AS respects,
    COALESCE(p.share_count, 0)::bigint AS shares,
    COALESCE(p.save_count, 0)::bigint AS saves,
    NOW()
  FROM posts p
  WHERE p.is_deleted = false
    AND COALESCE(p.creator_id, p.user_id) IS NOT NULL
    AND (
      COALESCE(p.watch_count, 0) > 0
      OR COALESCE(p.total_respects, 0) > 0
      OR COALESCE(p.share_count, 0) > 0
      OR COALESCE(p.save_count, 0) > 0
    )
  ON CONFLICT (post_id, stat_date) DO UPDATE SET
    views = GREATEST(daily_post_stats.views, EXCLUDED.views),
    respects = GREATEST(daily_post_stats.respects, EXCLUDED.respects),
    shares = GREATEST(daily_post_stats.shares, EXCLUDED.shares),
    saves = GREATEST(daily_post_stats.saves, EXCLUDED.saves),
    updated_at = NOW()
`;

const CREATOR_BACKFILL_SQL = `
  WITH creator_post_totals AS (
    SELECT
      COALESCE(p.creator_id, p.user_id) AS creator_id,
      COALESCE(p.created_at::date, CURRENT_DATE) AS stat_date,
      SUM(COALESCE(p.watch_count, 0))::bigint AS views,
      SUM(COALESCE(p.total_respects, 0))::bigint AS respects
    FROM posts p
    INNER JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
    WHERE p.is_deleted = false
      AND (
        COALESCE(p.watch_count, 0) > 0
        OR COALESCE(p.total_respects, 0) > 0
      )
    GROUP BY COALESCE(p.creator_id, p.user_id), COALESCE(p.created_at::date, CURRENT_DATE)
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
    0::bigint AS profile_visits,
    0::integer AS unique_respecters,
    (
      respects * ${RANK_WEIGHTS.respects} +
      views * ${RANK_WEIGHTS.views}
    )::numeric(10,2) AS rank_score,
    NOW()
  FROM creator_post_totals
  ON CONFLICT (creator_id, stat_date) DO UPDATE SET
    views = GREATEST(daily_creator_stats.views, EXCLUDED.views),
    respects = GREATEST(daily_creator_stats.respects, EXCLUDED.respects),
    rank_score = GREATEST(daily_creator_stats.rank_score, EXCLUDED.rank_score),
    updated_at = NOW()
`;

async function runStudioBackfill({ pool, logger = console } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new Error('Database pool is required');
  }

  const summary = {
    postStatsRows: 0,
    creatorStatsRows: 0,
    errors: [],
  };

  try {
    const postRes = await pool.query(POST_BACKFILL_SQL);
    summary.postStatsRows = Number(postRes?.rowCount) || 0;
  } catch (err) {
    logger.error('[studioBackfill] daily_post_stats backfill failed:', err.message);
    summary.errors.push({ step: 'daily_post_stats', message: err.message });
  }

  try {
    const creatorRes = await pool.query(CREATOR_BACKFILL_SQL);
    summary.creatorStatsRows = Number(creatorRes?.rowCount) || 0;
  } catch (err) {
    logger.error('[studioBackfill] daily_creator_stats backfill failed:', err.message);
    summary.errors.push({ step: 'daily_creator_stats', message: err.message });
  }

  return summary;
}

if (require.main === module) {
  require('dotenv').config();
  const { pool } = require('../config/database');

  runStudioBackfill({ pool })
    .then(async (summary) => {
      console.log('[studioBackfill] Completed:', JSON.stringify(summary));
      await pool.end().catch(() => {});
      process.exit(summary.errors.length > 0 ? 1 : 0);
    })
    .catch(async (err) => {
      console.error('[studioBackfill] Fatal error:', err.message);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}

module.exports = {
  POST_BACKFILL_SQL,
  CREATOR_BACKFILL_SQL,
  runStudioBackfill,
};

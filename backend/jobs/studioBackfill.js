'use strict';

/**
 * Drandee Studio Historical Backfill Job (Idempotent CLI / One-Off Seeder)
 *
 * Discovers target table columns from information_schema.columns at runtime
 * so the upsert omits optional columns (such as updated_at) if not present yet.
 *
 * Seeds daily_post_stats and daily_creator_stats from existing aggregate
 * columns on posts (watch_count, total_respects, share_count, save_count)
 * grouped by each post's creation date so the Studio dashboard is populated
 * on first load without double-counting on repeated runs.
 *
 * Usage (CLI only; no public HTTP routes):
 *   node jobs/studioBackfill.js
 *   npm run backfill:studio
 */

const { RANK_WEIGHTS, getTableColumns, buildUpsertSpec } = require('./studioRollup');

function buildPostBackfillSql(availableCols) {
  const { insertCols, selectExprs, setClauses } = buildUpsertSpec({
    keyCols: ['post_id', 'stat_date'],
    metricCols: ['views', 'respects', 'shares', 'saves'],
    availableCols,
    tableName: 'daily_post_stats',
    conflictMode: 'greatest',
  });

  return `
  WITH combined AS (
    SELECT
      p.id AS post_id,
      COALESCE(p.created_at::date, CURRENT_DATE) AS stat_date,
      COALESCE(p.watch_count, 0)::bigint AS views,
      COALESCE(p.total_respects, 0)::bigint AS respects,
      COALESCE(p.share_count, 0)::bigint AS shares,
      COALESCE(p.save_count, 0)::bigint AS saves
    FROM posts p
    WHERE p.is_deleted = false
      AND COALESCE(p.creator_id, p.user_id) IS NOT NULL
      AND (
        COALESCE(p.watch_count, 0) > 0
        OR COALESCE(p.total_respects, 0) > 0
        OR COALESCE(p.share_count, 0) > 0
        OR COALESCE(p.save_count, 0) > 0
      )
  )
  INSERT INTO daily_post_stats (
    ${insertCols.join(',\n    ')}
  )
  SELECT
    ${selectExprs.join(',\n    ')}
  FROM combined
  ON CONFLICT (post_id, stat_date) DO UPDATE SET
    ${setClauses.join(',\n    ')}
`;
}

function buildCreatorBackfillSql(availableCols) {
  const { insertCols, selectExprs, setClauses } = buildUpsertSpec({
    keyCols: ['creator_id', 'stat_date'],
    metricCols: ['views', 'respects', 'profile_visits', 'unique_respecters', 'rank_score'],
    updateMetricCols: ['views', 'respects', 'rank_score'],
    availableCols,
    tableName: 'daily_creator_stats',
    conflictMode: 'greatest',
  });

  return `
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
  ),
  combined AS (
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
      )::numeric(10,2) AS rank_score
    FROM creator_post_totals
  )
  INSERT INTO daily_creator_stats (
    ${insertCols.join(',\n    ')}
  )
  SELECT
    ${selectExprs.join(',\n    ')}
  FROM combined
  ON CONFLICT (creator_id, stat_date) DO UPDATE SET
    ${setClauses.join(',\n    ')}
`;
}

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
    const postCols = await getTableColumns(pool, 'daily_post_stats');
    const postSql = buildPostBackfillSql(postCols);
    const postRes = await pool.query(postSql);
    summary.postStatsRows = Number(postRes?.rowCount) || 0;
  } catch (err) {
    logger.error('[studioBackfill] daily_post_stats backfill failed:', err.message);
    summary.errors.push({ step: 'daily_post_stats', message: err.message });
  }

  try {
    const creatorCols = await getTableColumns(pool, 'daily_creator_stats');
    const creatorSql = buildCreatorBackfillSql(creatorCols);
    const creatorRes = await pool.query(creatorSql);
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
  buildPostBackfillSql,
  buildCreatorBackfillSql,
  runStudioBackfill,
};

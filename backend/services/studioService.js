/**
 * Drandee Studio Service
 * Business logic for creator analytics and dashboard
 * 
 * Uses actual schema columns:
 * - daily_creator_stats: creator_id, stat_date, views, respects, profile_visits, unique_respecters, rank_score
 * - posts: id, creator_id, user_id, caption, thumbnail_url, total_respects, share_count, save_count, is_deleted
 * - daily_post_stats: post_id, stat_date, views, respects, shares, saves
 * - tiers: name, min_score, sort_order
 * 
 * All divisions (ratio, change%) computed in JS with zero-guards, never in SQL.
 */

const { pool } = require('../config/database');
const NodeCache = require('node-cache');

// Cache summary data for 5 minutes
const summaryCache = new NodeCache({ stdTTL: 300 });

/**
 * Get tier configuration from tiers table
 * Returns array sorted by min_score ASC: [{ name, min_score, sort_order }]
 */
async function getTiers() {
  const cached = summaryCache.get('tiers');
  if (cached) return cached;

  const result = await pool.query(
    `SELECT name, min_score, sort_order 
     FROM tiers 
     ORDER BY min_score ASC`
  );

  const tiers = result.rows;
  summaryCache.set('tiers', tiers, 3600); // 1 hour
  return tiers;
}

/**
 * Calculate current tier based on rank_score
 * Returns: { current: { name, min_score, sort_order }, next: {...} | null, progress: number, respectsToNext: number }
 */
function calculateTier(rankScore, tiers) {
  if (!tiers || tiers.length === 0) {
    return { current: null, next: null, progress: 0, respectsToNext: 0 };
  }

  // Tiers are sorted by min_score ASC (low to high)
  
  // Find current tier: highest tier with min_score <= rank_score
  let currentTier = tiers[0]; // Start with lowest tier (Newcomer)
  for (let i = 0; i < tiers.length; i++) {
    if (rankScore >= tiers[i].min_score) {
      currentTier = tiers[i];
    } else {
      break; // Stop when we find a tier we don't qualify for
    }
  }

  // Find next tier: lowest tier with min_score > rank_score
  let nextTier = null;
  for (let i = 0; i < tiers.length; i++) {
    if (tiers[i].min_score > rankScore) {
      nextTier = tiers[i];
      break; // Take the first (lowest) tier above our score
    }
  }

  // Calculate progress to next tier (guard against division by zero)
  let progress = 1.0; // 100% if at max tier
  let respectsToNext = 0;
  
  if (nextTier) {
    const range = nextTier.min_score - currentTier.min_score;
    const earned = rankScore - currentTier.min_score;
    progress = range > 0 ? Math.min(1.0, Math.max(0, earned / range)) : 1.0;
    respectsToNext = Math.max(0, nextTier.min_score - rankScore);
  }

  return {
    current: currentTier,
    next: nextTier,
    progress: progress * 100, // Convert to percentage for frontend
    respectsToNext,
  };
}

/**
 * Get summary stats for authenticated creator
 * Returns: { 
 *   rank: rank_score, 
 *   tier: { current, next, progress, respectsToNext },
 *   points: rank_score,
 *   totalRespects, totalViews, profileVisits, respectToViewRatio,
 *   monthlyGrowth: { respects, views, profileVisits, ratio }
 * }
 */
async function getSummary(creatorId) {
  const cacheKey = `summary_${creatorId}`;
  const cached = summaryCache.get(cacheKey);
  if (cached) return cached;

  // Get latest rank_score and total_respects
  // TEMPORARY: rank_score defaults to 0.00, so we check if it's > 0
  // When real rank_score formula is supplied, this will use that value
  // For now: score = rank_score (if > 0) ?? total_respects ?? 0
  const rankResult = await pool.query(
    `SELECT 
       rank_score,
       (SELECT COALESCE(SUM(respects), 0) FROM daily_creator_stats WHERE creator_id = $1) AS total_respects
     FROM daily_creator_stats
     WHERE creator_id = $1
     ORDER BY stat_date DESC
     LIMIT 1`,
    [creatorId]
  );

  // TEMPORARY score calculation until rank_score formula is provided
  // rank_score is stored as 0.00 by default, so check if > 0
  let score = 0;
  if (rankResult.rows.length > 0) {
    const row = rankResult.rows[0];
    score = Number(row.rank_score) > 0
      ? Number(row.rank_score)
      : Number(row.total_respects || 0);
  }

  // Get tiers and calculate tier info
  const tiers = await getTiers();
  const tier = calculateTier(score, tiers);

  // Current period: last 30 days
  const currentEndDate = new Date();
  const currentStartDate = new Date();
  currentStartDate.setDate(currentStartDate.getDate() - 30);

  const currentPeriodResult = await pool.query(
    `SELECT
      COALESCE(SUM(views), 0) AS views,
      COALESCE(SUM(respects), 0) AS respects,
      COALESCE(SUM(profile_visits), 0) AS profile_visits,
      COALESCE(SUM(unique_respecters), 0) AS unique_respecters
     FROM daily_creator_stats
     WHERE creator_id = $1 
       AND stat_date BETWEEN $2::date AND $3::date`,
    [creatorId, currentStartDate.toISOString().split('T')[0], currentEndDate.toISOString().split('T')[0]]
  );

  // Previous period: 31-60 days ago
  const previousEndDate = new Date(currentStartDate);
  previousEndDate.setDate(previousEndDate.getDate() - 1);
  const previousStartDate = new Date(previousEndDate);
  previousStartDate.setDate(previousStartDate.getDate() - 30);

  const previousPeriodResult = await pool.query(
    `SELECT
      COALESCE(SUM(views), 0) AS views,
      COALESCE(SUM(respects), 0) AS respects,
      COALESCE(SUM(profile_visits), 0) AS profile_visits,
      COALESCE(SUM(unique_respecters), 0) AS unique_respecters
     FROM daily_creator_stats
     WHERE creator_id = $1 
       AND stat_date BETWEEN $2::date AND $3::date`,
    [creatorId, previousStartDate.toISOString().split('T')[0], previousEndDate.toISOString().split('T')[0]]
  );

  const current = currentPeriodResult.rows[0] || { views: 0, respects: 0, profile_visits: 0, unique_respecters: 0 };
  const previous = previousPeriodResult.rows[0] || { views: 0, respects: 0, profile_visits: 0, unique_respecters: 0 };

  // Convert strings to numbers
  const currentViews = parseInt(current.views) || 0;
  const currentRespects = parseInt(current.respects) || 0;
  const currentProfileVisits = parseInt(current.profile_visits) || 0;
  const previousViews = parseInt(previous.views) || 0;
  const previousRespects = parseInt(previous.respects) || 0;
  const previousProfileVisits = parseInt(previous.profile_visits) || 0;

  // Determine if creator has any data
  const hasData = score > 0 || currentViews > 0 || currentRespects > 0 || currentProfileVisits > 0;

  // Calculate ratio (guard against division by zero)
  const respectToViewRatio = currentViews > 0 ? (currentRespects / currentViews) * 100 : null;

  // Calculate change percentages (null if previous = 0)
  const respectsChange = previousRespects > 0 
    ? ((currentRespects - previousRespects) / previousRespects) * 100
    : null;
  
  const viewsChange = previousViews > 0 
    ? ((currentViews - previousViews) / previousViews) * 100
    : null;
  
  const profileVisitsChange = previousProfileVisits > 0 
    ? ((currentProfileVisits - previousProfileVisits) / previousProfileVisits) * 100
    : null;

  // Calculate ratio change (null if either period has 0 views)
  let ratioChange = null;
  if (currentViews > 0 && previousViews > 0) {
    const currentRatio = (currentRespects / currentViews) * 100;
    const previousRatio = (previousRespects / previousViews) * 100;
    ratioChange = previousRatio > 0 ? ((currentRatio - previousRatio) / previousRatio) * 100 : null;
  }

  const summary = {
    rank: score,
    tier,
    points: score,
    totalRespects: currentRespects,
    totalViews: currentViews,
    profileVisits: currentProfileVisits,
    respectToViewRatio: respectToViewRatio,
    hasData: hasData, // Flag to indicate if creator has any stats data
    monthlyGrowth: {
      respects: respectsChange,
      views: viewsChange,
      profileVisits: profileVisitsChange,
      ratio: ratioChange,
    },
  };

  summaryCache.set(cacheKey, summary);
  return summary;
}

/**
 * Get 30-day growth trends
 * Returns: [{ date, views, respects }]
 */
async function getGrowth(creatorId) {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 30);

  const result = await pool.query(
    `SELECT 
      stat_date::text AS date,
      COALESCE(views, 0) AS views,
      COALESCE(respects, 0) AS respects
     FROM daily_creator_stats
     WHERE creator_id = $1
       AND stat_date BETWEEN $2::date AND $3::date
     ORDER BY stat_date ASC`,
    [creatorId, startDate.toISOString().split('T')[0], endDate.toISOString().split('T')[0]]
  );

  return result.rows;
}

/**
 * Get top 10 posts by respects (last 30 days)
 * Returns: [{ id, title, thumbnail_url, views, respects, created_at, ratio, spotlight }]
 */
async function getTopPosts(creatorId) {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 30);

  const result = await pool.query(
    `SELECT
      p.id,
      p.caption AS title,
      p.thumbnail_url,
      COALESCE(SUM(d.views), 0) AS views,
      COALESCE(SUM(d.respects), 0) AS respects,
      p.created_at
     FROM posts p
     LEFT JOIN daily_post_stats d
       ON d.post_id = p.id AND d.stat_date BETWEEN $2::date AND $3::date
     WHERE COALESCE(p.creator_id, p.user_id) = $1 AND p.is_deleted = false
     GROUP BY p.id, p.caption, p.thumbnail_url, p.created_at
     ORDER BY respects DESC
     LIMIT 10`,
    [creatorId, startDate.toISOString().split('T')[0], endDate.toISOString().split('T')[0]]
  );

  // Calculate ratio in JS (guard against division by zero)
  return result.rows.map(post => {
    const views = parseInt(post.views) || 0;
    const respects = parseInt(post.respects) || 0;
    const ratio = views > 0 ? (respects / views) * 100 : null;

    return {
      id: post.id,
      title: post.title,
      thumbnail_url: post.thumbnail_url,
      views,
      respects,
      created_at: post.created_at,
      ratio,
      spotlight: false, // TODO: Implement spotlight logic with app_config thresholds
    };
  });
}

module.exports = {
  getSummary,
  getGrowth,
  getTopPosts,
};

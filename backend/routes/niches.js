'use strict';

const express = require('express');
const { calculateNicheScore, getNicheStrengthTier, parseNicheValues } = require('../utils/nicheScore');
const { formatPost, POST_SELECT_COLUMNS } = require('../models/postModel');

const DEFAULT_NICHES = [
  'Tech', 'AI', 'Photography', 'Music', 'Comedy',
  'Education', 'Gaming', 'Travel', 'Food', 'Fitness',
];

const CACHE_TTL_MS = 60 * 1000;
let memoryCache = { data: null, expiresAt: 0 };

function invalidateNicheScoreCache() {
  memoryCache = { data: null, expiresAt: 0 };
}

async function computeNicheScores(pool) {
  const usersRes = await pool.query(
    `SELECT id, niche
     FROM users
     WHERE (is_protected = false OR is_protected IS NULL)
       AND (account_status IS NULL OR account_status = 'ACTIVE')
       AND niche IS NOT NULL`
  );

  const postsRes = await pool.query(
    `SELECT
       p.id,
       COALESCE(p.user_id, p.creator_id) AS creator_id,
       p.category,
       p.tags,
       COALESCE(p.total_respects, 0) AS respects,
       COALESCE(p.comment_count, 0) AS comments,
       COALESCE(p.share_count, 0) AS shares,
       COALESCE(p.save_count, 0) AS saves,
       u.niche AS creator_niche
     FROM posts p
     LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
     WHERE p.is_deleted = false
       AND p.is_private = false
       AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
       AND (u.is_protected = false OR u.is_protected IS NULL)
       AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')`
  );

  const buckets = new Map();
  const ensureBucket = (name) => {
    const key = String(name || '').trim().toLowerCase();
    if (!key) return null;
    if (!buckets.has(key)) {
      buckets.set(key, {
        niche: String(name || '').trim(),
        creatorIds: new Set(),
        postIds: new Set(),
        totalEngagement: 0,
      });
    }
    return buckets.get(key);
  };

  for (const row of usersRes.rows || []) {
    for (const rawNiche of parseNicheValues(row.niche)) {
      const bucket = ensureBucket(rawNiche);
      if (bucket) bucket.creatorIds.add(String(row.id));
    }
  }

  for (const post of postsRes.rows || []) {
    const postEngagement =
      Number(post.respects || 0) +
      Number(post.comments || 0) +
      Number(post.shares || 0) +
      Number(post.saves || 0);

    const tags = Array.isArray(post.tags) ? post.tags : parseNicheValues(post.tags);
    const categories = [
      ...parseNicheValues(post.category),
      ...parseNicheValues(post.creator_niche),
      ...tags.filter((t) => DEFAULT_NICHES.some((n) => n.toLowerCase() === String(t).toLowerCase())),
    ];

    const seenKeysForPost = new Set();
    for (const label of categories) {
      const bucket = ensureBucket(label);
      if (!bucket) continue;
      const key = bucket.niche.toLowerCase();
      if (seenKeysForPost.has(key)) continue;
      seenKeysForPost.add(key);
      if (!bucket.postIds.has(post.id)) {
        bucket.postIds.add(post.id);
        bucket.totalEngagement += postEngagement;
      }
      if (post.creator_id) bucket.creatorIds.add(String(post.creator_id));
    }
  }

  const results = Array.from(buckets.values()).map((b) => {
    const creatorCount = b.creatorIds.size;
    const contentVolume = b.postIds.size;
    const avgEngagement = contentVolume > 0 ? Number((b.totalEngagement / contentVolume).toFixed(2)) : 0;
    const strengthScore = calculateNicheScore({ creatorCount, avgEngagement, contentVolume });
    return {
      niche: b.niche,
      slug: b.niche.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      creatorCount,
      avgEngagement,
      contentVolume,
      strengthScore,
      tier: getNicheStrengthTier(strengthScore),
    };
  });

  results.sort((a, b) => b.strengthScore - a.strengthScore || b.contentVolume - a.contentVolume);

  // Best-effort persist into niche_scores table if provisioned (fail-open otherwise)
  try {
    for (const item of results.slice(0, 100)) {
      await pool.query(
        `INSERT INTO niche_scores (niche, creator_count, avg_engagement, content_volume, strength_score, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (niche) DO UPDATE SET
           creator_count = EXCLUDED.creator_count,
           avg_engagement = EXCLUDED.avg_engagement,
           content_volume = EXCLUDED.content_volume,
           strength_score = EXCLUDED.strength_score,
           updated_at = NOW()`,
        [item.niche, item.creatorCount, item.avgEngagement, item.contentVolume, item.strengthScore]
      );
    }
  } catch (_) {
    // Table may not yet be applied on this environment — live computation still succeeds
  }

  return results;
}

module.exports = (pool) => {
  const router = express.Router();

  router.get('/scores', async (req, res) => {
    try {
      const db = req.app.get('db') || pool;
      if (memoryCache.data && Date.now() < memoryCache.expiresAt && db === pool) {
        return res.json({
          success: true,
          formula: '(creator_count * 0.3) + (avg_engagement * 0.4) + (content_volume * 0.3)',
          niches: memoryCache.data,
          cached: true,
        });
      }
      const niches = await computeNicheScores(db);
      if (db === pool) {
        memoryCache = { data: niches, expiresAt: Date.now() + CACHE_TTL_MS };
      }
      res.setHeader('Cache-Control', 'public, max-age=60');
      return res.json({
        success: true,
        formula: '(creator_count * 0.3) + (avg_engagement * 0.4) + (content_volume * 0.3)',
        niches,
      });
    } catch (err) {
      console.error('[niches] scores error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to compute niche scores' });
    }
  });

  router.get('/:niche', async (req, res) => {
    try {
      const db = req.app.get('db') || pool;
      const target = String(req.params.niche || '').trim().toLowerCase();
      if (!target) return res.status(400).json({ success: false, error: 'Niche is required' });

      const allScores = await computeNicheScores(db);
      const match = allScores.find(
        (n) => n.niche.toLowerCase() === target || n.slug === target
      );

      const creatorsRes = await db.query(
        `SELECT id, username, name, bio, profile_pic, niche, identity_level, is_verified
         FROM users
         WHERE (is_protected = false OR is_protected IS NULL)
           AND (account_status IS NULL OR account_status = 'ACTIVE')
           AND LOWER(COALESCE(niche::text, '')) LIKE $1
         ORDER BY respects DESC NULLS LAST, id DESC
         LIMIT 12`,
        [`%${target}%`]
      );

      const postsRes = await db.query(
        `SELECT ${POST_SELECT_COLUMNS}, u.username AS creator_username, u.name AS creator_display_name, u.profile_pic AS creator_avatar, u.identity_level AS creator_identity_level
         FROM posts p
         JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
         WHERE p.is_deleted = false
           AND p.is_private = false
           AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
           AND (u.is_protected = false OR u.is_protected IS NULL)
           AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
           AND (LOWER(COALESCE(p.category, '')) = $1 OR LOWER(COALESCE(u.niche::text, '')) LIKE $2 OR $1 = ANY(p.tags))
         ORDER BY COALESCE(p.total_respects, 0) DESC, p.created_at DESC
         LIMIT 20`,
        [target, `%${target}%`]
      );

      return res.json({
        success: true,
        niche: match || {
          niche: req.params.niche,
          slug: target,
          creatorCount: creatorsRes.rows.length,
          avgEngagement: 0,
          contentVolume: postsRes.rows.length,
          strengthScore: calculateNicheScore({ creatorCount: creatorsRes.rows.length, avgEngagement: 0, contentVolume: postsRes.rows.length }),
          tier: 'Emerging',
        },
        creators: creatorsRes.rows,
        posts: postsRes.rows.map(formatPost),
      });
    } catch (err) {
      console.error('[niches] detail error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to load niche details' });
    }
  });

  return router;
};

module.exports.computeNicheScores = computeNicheScores;
module.exports.invalidateNicheScoreCache = invalidateNicheScoreCache;

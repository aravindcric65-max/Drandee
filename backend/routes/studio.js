/**
 * Drandee Studio API Routes
 * Provides analytics endpoints for creator dashboard
 * 
 * Endpoints:
 * - GET /api/studio/summary - Current rank, tier progress, monthly stats
 * - GET /api/studio/growth - 30-day growth trends
 * - GET /api/studio/top-posts - Top 10 posts by engagement
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const studioService = require('../services/studioService');

/**
 * GET /api/studio/summary
 * Returns current rank, tier info, and monthly aggregates
 * Response: { rank, tier, points, totalRespects, totalViews, profileVisits, respectToViewRatio, monthlyGrowth }
 */
router.get('/summary', authMiddleware, async (req, res) => {
  try {
    const creatorId = req.auth?.userId ?? req.user?.id ?? req.user?.user_id;
    if (!creatorId) {
      return res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
    }
    const summary = await studioService.getSummary(creatorId);
    
    return res.json(summary);
  } catch (error) {
    console.error('GET /api/studio/summary error:', error);
    return res.status(500).json({ 
      error: 'failed_to_fetch_summary',
      message: error.message 
    });
  }
});

/**
 * GET /api/studio/growth
 * Returns 30-day growth data for charts
 * Response: { growth: [{ date, views, respects }] }
 */
router.get('/growth', authMiddleware, async (req, res) => {
  try {
    const creatorId = req.auth?.userId ?? req.user?.id ?? req.user?.user_id;
    if (!creatorId) {
      return res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
    }
    const growth = await studioService.getGrowth(creatorId);
    
    return res.json({ growth });
  } catch (error) {
    console.error('GET /api/studio/growth error:', error);
    return res.status(500).json({ 
      error: 'failed_to_fetch_growth',
      message: error.message 
    });
  }
});

/**
 * GET /api/studio/top-posts
 * Returns top 10 posts by respects (last 30 days)
 * Response: { posts: [{ id, title, thumbnail_url, views, respects, created_at, ratio, spotlight }] }
 */
router.get('/top-posts', authMiddleware, async (req, res) => {
  try {
    const creatorId = req.auth?.userId ?? req.user?.id ?? req.user?.user_id;
    if (!creatorId) {
      return res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
    }
    const posts = await studioService.getTopPosts(creatorId);
    
    return res.json({ posts });
  } catch (error) {
    console.error('GET /api/studio/top-posts error:', error);
    return res.status(500).json({ 
      error: 'failed_to_fetch_top_posts',
      message: error.message 
    });
  }
});

module.exports = router;

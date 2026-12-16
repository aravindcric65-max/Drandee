'use strict';

const express = require('express');
const authMiddleware = require('../middleware/auth');
const { normalizeMediaUrl } = require('../utils/mediaUrl');
const { audioReadLimiter } = require('../utils/rateLimiters');

const AUDIO_LIBRARY = [
  {
    id: 9991,
    name: 'Lofi Chill Beat',
    artist: 'Drandee Sounds',
    duration: 145,
    language: 'en',
    thumbnail_url: 'https://images.unsplash.com/photo-1516280440502-85949d97a5ce?w=200&h=200&fit=crop',
    audio_url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
    usage_count: 1540,
  },
  {
    id: 9992,
    name: 'Kuthu Fire (Tamil)',
    artist: 'Drandee Beats',
    duration: 120,
    language: 'ta',
    thumbnail_url: 'https://images.unsplash.com/photo-1518609878373-06d740f60d8b?w=200&h=200&fit=crop',
    audio_url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
    usage_count: 980,
  },
  {
    id: 9993,
    name: 'Cinematic Epic',
    artist: 'Drandee Orchestral',
    duration: 180,
    language: 'en',
    thumbnail_url: 'https://images.unsplash.com/photo-1478737270239-2f02b77fc618?w=200&h=200&fit=crop',
    audio_url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3',
    usage_count: 850,
  },
  {
    id: 9994,
    name: 'Electronic Dance',
    artist: 'Drandee EDM',
    duration: 200,
    language: 'en',
    thumbnail_url: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=200&h=200&fit=crop',
    audio_url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3',
    usage_count: 520,
  },
  {
    id: 9995,
    name: 'Melody Love (Tamil)',
    artist: 'Drandee Strings',
    duration: 180,
    language: 'ta',
    thumbnail_url: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=200&h=200&fit=crop',
    audio_url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3',
    usage_count: 320,
  },
];

function isPublicCreator(row) {
  return (
    row.is_deleted !== true &&
    row.is_private !== true &&
    (!row.moderation_status || row.moderation_status === 'approved') &&
    row.creator_is_protected !== true &&
    (row.creator_account_status == null || row.creator_account_status === 'ACTIVE')
  );
}

function buildPublicVisibilityClause(viewerParamSql = null) {
  let clause = `
    AND (p.is_deleted IS NOT TRUE)
    AND (p.is_private IS NOT TRUE)
    AND (p.moderation_status IS NULL OR p.moderation_status = 'approved')
    AND (p.rights_status = 'licensed' OR p.rights_status IS NULL)
    AND (p.rights_expires_at IS NULL OR p.rights_expires_at > NOW())
    AND u.id IS NOT NULL
    AND (u.is_protected IS NOT TRUE)
    AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
  `;

  if (viewerParamSql) {
    clause += `
      AND NOT EXISTS (
        SELECT 1 FROM user_blocks ub
        WHERE (ub.blocker_id = ${viewerParamSql} AND ub.blocked_id = COALESCE(p.user_id, p.creator_id))
           OR (ub.blocker_id = COALESCE(p.user_id, p.creator_id) AND ub.blocked_id = ${viewerParamSql})
      )
      AND NOT EXISTS (
        SELECT 1 FROM user_mutes um
        WHERE um.user_id = ${viewerParamSql} AND um.muted_id = COALESCE(p.user_id, p.creator_id)
      )
    `;
  }

  return clause;
}

// Public reel DTO — excludes internal creator user_id / creator_id and Firebase UIDs.
function formatPublicAudioReel(row, audioMeta = null) {
  const thumb =
    normalizeMediaUrl(row.thumbnail_url) ||
    normalizeMediaUrl(row.image_url) ||
    null;
  const videoUrl = normalizeMediaUrl(row.video_url);
  const views = Number(row.watch_count ?? row.view_count ?? row.views ?? 0) || 0;
  const respects = Number(row.total_respects ?? row.respects ?? 0) || 0;
  const isVerified =
    row.creator_identity_level === 'Icon' ||
    row.creator_identity_level === 'Legend';

  return {
    id: row.id,
    type: 'video',
    contentType: row.content_type || 'video',
    videoUrl,
    thumbnailUrl: thumb,
    thumbnail: thumb,
    imageUrl: normalizeMediaUrl(row.image_url),
    caption: row.caption || '',
    duration: Number(row.duration || 0) || 0,
    views,
    watchCount: views,
    respects,
    totalRespects: respects,
    comments: Number(row.comment_count ?? 0) || 0,
    shares: Number(row.share_count ?? 0) || 0,
    saves: Number(row.save_count ?? 0) || 0,
    createdAt: row.created_at,
    creatorUsername: row.creator_username || null,
    creatorName: row.creator_display_name || row.creator_name || null,
    creator: {
      username: row.creator_username || null,
      displayName: row.creator_display_name || row.creator_name || null,
      avatarUrl: normalizeMediaUrl(row.creator_avatar),
      isVerified,
    },
    audioId: row.audio_id || audioMeta?.id || null,
    audioName: audioMeta?.title || row.audio_name || null,
    audioCreator: audioMeta?.creatorUsername || row.creator_username || null,
    stats: {
      respects,
      comments: Number(row.comment_count ?? 0) || 0,
      shares: Number(row.share_count ?? 0) || 0,
      saves: Number(row.save_count ?? 0) || 0,
      views,
    },
    content: {
      videoUrl,
      thumbnailUrl: thumb,
      caption: row.caption || '',
    },
  };
}

function formatPublicAudioMeta(audioRow, statsRow = {}) {
  if (!audioRow) return null;
  const creatorHidden =
    audioRow.creator_is_protected === true ||
    (audioRow.creator_account_status != null && audioRow.creator_account_status !== 'ACTIVE');
  const isVerified =
    !creatorHidden &&
    (audioRow.creator_identity_level === 'Icon' ||
      audioRow.creator_identity_level === 'Legend');

  return {
    id: audioRow.id,
    title: audioRow.name || null,
    artist: audioRow.artist || null,
    isOriginal: Boolean(audioRow.is_original),
    duration: Number(audioRow.duration || 0) || 0,
    audioUrl: normalizeMediaUrl(audioRow.audio_url),
    thumbnailUrl: normalizeMediaUrl(audioRow.thumbnail_url),
    creatorUsername: creatorHidden ? null : audioRow.creator_username || null,
    creatorDisplayName: creatorHidden ? null : audioRow.creator_display_name || null,
    creatorAvatarUrl: creatorHidden ? null : normalizeMediaUrl(audioRow.creator_avatar),
    creatorIsVerified: isVerified,
    totalReels: Number(statsRow.total_reels ?? 0) || 0,
    totalViews: Number(statsRow.total_views ?? 0) || 0,
    totalRespects: Number(statsRow.total_respects ?? 0) || 0,
  };
}

function clampPagination(query = {}) {
  const rawLimit = parseInt(query.limit, 10);
  const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 30) : 12;
  const rawPage = parseInt(query.page, 10);
  const page = Number.isInteger(rawPage) ? Math.max(rawPage, 1) : 1;
  const rawOffset = parseInt(query.offset, 10);
  const offset = Number.isInteger(rawOffset)
    ? Math.min(Math.max(rawOffset, 0), 1000)
    : Math.min((page - 1) * limit, 1000);
  return { page, limit, offset };
}

module.exports = (pool) => {
  const router = express.Router();
  const { trackAction } = require('../utils/engagementVelocity');

  const optionalAuth = async (req, _res, next) => {
    let userId = req.auth?.userId ?? null;
    if (userId == null) {
      const authHeader = req.headers?.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          const { getAuth } = require('../config/firebase');
          const decoded = await getAuth().verifyIdToken(authHeader.split(' ')[1]);
          if (decoded && decoded.uid) {
            const uRow = await pool.query(
              'SELECT id FROM users WHERE firebase_uid = $1 LIMIT 1',
              [decoded.uid]
            );
            if (uRow.rows.length > 0) userId = uRow.rows[0].id;
          }
        } catch (_) {
          // Guest or expired token — return only public rows
        }
      }
    }
    req.auth = { ...(req.auth || {}), userId };
    next();
  };

  async function queryAudioAndReels(audioId, viewerId, { page, limit, offset }) {
    // posts.audio_id does not exist in the production schema.
    // Audio grouping is disabled until a posts→audios link column is added.
    return null;
  }

  // GET /api/audio/library - Get all audios
  router.get('/library', audioReadLimiter, async (_req, res) => {
    try {
      const result = await pool.query(
        `SELECT id, name, artist, audio_url, duration, thumbnail_url, is_original, usage_count, created_at
         FROM audios
         ORDER BY usage_count DESC, created_at DESC
         LIMIT 50`
      );
      return res.json({ success: true, audios: result.rows });
    } catch (error) {
      console.error('Audio library error:', error.message);
      return res.status(500).json({ success: false, error: 'Failed to load audio library' });
    }
  });

  // GET /api/audio/trending - Get trending audios
  router.get('/trending', audioReadLimiter, async (req, res) => {
    try {
      const { query = '', language } = req.query;
      let filtered = AUDIO_LIBRARY;

      if (language) {
        const langCode = String(language).toLowerCase().substring(0, 2);
        const userLangSongs = filtered.filter((a) => a.language === langCode);
        const otherLangSongs = filtered.filter((a) => a.language !== langCode);
        filtered = [...userLangSongs, ...otherLangSongs];
      }

      if (String(query).trim()) {
        const q = String(query).toLowerCase().trim();
        filtered = filtered.filter(
          (a) => a.name.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
        );
      }

      return res.json({ success: true, audios: filtered });
    } catch (error) {
      console.error('Trending audio error:', error.message);
      return res.status(500).json({ success: false, error: 'Failed to load trending audios' });
    }
  });

  // GET /api/audio/search?q=... - Must remain registered BEFORE /:id
  router.get('/search', audioReadLimiter, async (req, res) => {
    try {
      const query = String(req.query.q || '').trim().slice(0, 100);
      const result = await pool.query(
        `SELECT id, name, artist, audio_url, duration, thumbnail_url, is_original, usage_count, created_at
         FROM audios
         WHERE name ILIKE $1 OR artist ILIKE $1
         ORDER BY usage_count DESC
         LIMIT 20`,
        [`%${query}%`]
      );
      return res.json({ success: true, audios: result.rows });
    } catch (error) {
      console.error('Audio search error:', error.message);
      return res.status(500).json({ success: false, error: 'Failed to search audios' });
    }
  });

  // GET /api/audio/post/:postId - Read-only audio view for an individual post / original audio
  // When a post uses its own sound (no linked audio row), returns only that visible post without fabricating groupings.
  router.get('/post/:postId', audioReadLimiter, optionalAuth, async (req, res) => {
    try {
      const postId = parseInt(req.params.postId, 10);
      if (!Number.isInteger(postId) || postId <= 0) {
        return res.status(400).json({ success: false, code: 'INVALID_POST_ID', error: 'Invalid post ID' });
      }

      const viewerId = req.auth?.userId ?? null;
      const hasViewer = viewerId != null;

      // LEFT JOIN so a missing/deleted user row still returns the post row.
      // We do NOT use buildPublicVisibilityClause here — it includes
      // AND (u.is_protected IS NOT TRUE) which blocks protected-creator posts
      // for all viewers, including the owner and approved followers.
      const postRes = await pool.query(
        `SELECT
           p.id, p.type, p.content_type, p.caption,
           p.video_url, p.image_url, p.thumbnail_url, p.duration,
           p.is_deleted, p.is_private, p.moderation_status,
           p.rights_status, p.rights_expires_at,
           p.total_respects, p.comment_count, p.share_count, p.save_count, p.watch_count,
           p.created_at,
           COALESCE(p.user_id, p.creator_id) AS post_owner_id,
           u.username AS creator_username,
           u.name AS creator_display_name,
           u.profile_pic AS creator_avatar,
           u.identity_level AS creator_identity_level,
           u.is_protected AS creator_is_protected,
           u.account_status AS creator_account_status
         FROM posts p
         LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
         WHERE p.id = $1
         LIMIT 1`,
        [postId]
      );

      if (postRes.rows.length === 0) {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
      }

      const row = postRes.rows[0];

      // ── Hard stops (always hidden regardless of viewer) ──────────────────
      if (row.is_deleted === true) {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
      }
      if (row.moderation_status && row.moderation_status !== 'approved') {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
      }
      if (row.rights_status && row.rights_status !== 'licensed') {
        const expiry = row.rights_expires_at ? new Date(row.rights_expires_at) : null;
        if (!expiry || expiry > new Date()) {
          return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
        }
      }
      // Creator account must be ACTIVE (null means creator row missing — treat as public)
      if (row.creator_account_status != null && row.creator_account_status !== 'ACTIVE') {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
      }

      // ── Protected creator: owner or follower can see; strangers cannot ───
      const postOwnerId = row.post_owner_id;
      const isOwner = hasViewer && String(viewerId) === String(postOwnerId);
      if (row.creator_is_protected === true && !isOwner) {
        // Check follow relationship — same pattern as hashtags.js
        const followCheck = hasViewer
          ? await pool.query(
              `SELECT 1 FROM follows
               WHERE follower_id = $1 AND following_id = $2
               LIMIT 1`,
              [viewerId, postOwnerId]
            )
          : { rows: [] };
        if (followCheck.rows.length === 0) {
          return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
        }
      }

      // ── Private post: only owner can see ────────────────────────────────
      if (row.is_private === true && !isOwner) {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
      }

      // ── Block check (only when viewer is known) ──────────────────────────
      if (hasViewer && !isOwner) {
        const blockCheck = await pool.query(
          `SELECT 1 FROM user_blocks
           WHERE (blocker_id = $1 AND blocked_id = $2)
              OR (blocker_id = $2 AND blocked_id = $1)
           LIMIT 1`,
          [viewerId, postOwnerId]
        );
        if (blockCheck.rows.length > 0) {
          return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
        }
      }

      const views = Number(row.watch_count ?? 0) || 0;
      const respects = Number(row.total_respects ?? 0) || 0;
      const audioMeta = {
        id: null,
        postId: row.id,
        title: null,
        artist: null,
        isOriginal: true,
        duration: Number(row.duration || 0) || 0,
        audioUrl: null,
        thumbnailUrl: normalizeMediaUrl(row.thumbnail_url || row.image_url),
        creatorUsername: row.creator_username || null,
        creatorDisplayName: row.creator_display_name || null,
        creatorAvatarUrl: normalizeMediaUrl(row.creator_avatar),
        creatorIsVerified:
          row.creator_identity_level === 'Icon' ||
          row.creator_identity_level === 'Legend',
        totalReels: 1,
        totalViews: views,
        totalRespects: respects,
      };

      return res.json({
        success: true,
        audio: audioMeta,
        totalReels: 1,
        totalViews: views,
        totalRespects: respects,
        reels: [formatPublicAudioReel(row, audioMeta)],
        pagination: {
          page: 1,
          limit: 12,
          offset: 0,
          totalCount: 1,
          hasMore: false,
        },
      });
    } catch (error) {
      console.error('Post audio lookup error:', error.message);
      return res.status(500).json({ success: false, error: 'Failed to load original audio details' });
    }
  });

  // GET /api/audio/:id/reels - Paginated public reels using this audio
  router.get('/:id/reels', audioReadLimiter, optionalAuth, async (req, res) => {
    try {
      const audioId = parseInt(req.params.id, 10);
      if (!Number.isInteger(audioId) || audioId <= 0) {
        return res.status(400).json({ success: false, code: 'INVALID_AUDIO_ID', error: 'Invalid audio ID' });
      }

      const viewerId = req.auth?.userId ?? null;
      const paging = clampPagination(req.query);
      const data = await queryAudioAndReels(audioId, viewerId, paging);

      if (!data) {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio not found' });
      }

      if (viewerId && data.reels.length > 0) {
        Promise.all(
          data.reels.map((reel) =>
            trackAction(viewerId, 'impression', {
              postId: reel.id,
              source: 'audio_feed',
              audioId,
            })
          )
        ).catch(() => {});
      }

      return res.json({ success: true, ...data });
    } catch (error) {
      console.error('Audio reels error:', error.message);
      return res.status(500).json({ success: false, error: 'Failed to load reels' });
    }
  });

  // GET /api/audio/:id - Get public audio details with real DB reel count
  router.get('/:id', audioReadLimiter, optionalAuth, async (req, res) => {
    try {
      const audioId = parseInt(req.params.id, 10);
      if (!Number.isInteger(audioId) || audioId <= 0) {
        return res.status(400).json({ success: false, code: 'INVALID_AUDIO_ID', error: 'Invalid audio ID' });
      }

      const viewerId = req.auth?.userId ?? null;
      const data = await queryAudioAndReels(audioId, viewerId, { page: 1, limit: 1, offset: 0 });

      if (!data) {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio not found' });
      }

      return res.json({
        success: true,
        audio: data.audio,
      });
    } catch (error) {
      console.error('Audio details error:', error.message);
      return res.status(500).json({ success: false, error: 'Failed to load audio details' });
    }
  });

  // POST /api/audio/upload - Upload new audio (auth required)
  router.post('/upload', authMiddleware, async (req, res) => {
    try {
      const { name, artist, audio_url, duration, thumbnail_url } = req.body;
      const userId = req.auth.userId;

      if (!name || !audio_url) {
        return res.status(400).json({
          success: false,
          error: 'Name and audio_url are required',
        });
      }

      const result = await pool.query(
        `INSERT INTO audios (name, artist, audio_url, duration, thumbnail_url, user_id, is_original)
         VALUES ($1, $2, $3, $4, $5, $6, true)
         RETURNING id, name, artist, audio_url, duration, thumbnail_url, is_original, usage_count, created_at`,
        [name, artist || '', audio_url, duration || 0, thumbnail_url || '', userId]
      );

      return res.status(201).json({
        success: true,
        audio: result.rows[0],
      });
    } catch (error) {
      console.error('Audio upload error:', error.message);
      return res.status(500).json({
        success: false,
        error: 'Failed to upload audio',
      });
    }
  });

  return router;
};

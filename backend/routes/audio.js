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
    row.creator_deleted !== true &&
    row.creator_is_protected !== true &&
    (!row.creator_account_status || row.creator_account_status !== 'BANNED')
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
    AND (u.is_deleted IS NOT TRUE)
    AND (u.is_protected IS NOT TRUE)
    AND (u.account_status IS NULL OR u.account_status != 'BANNED')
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
    audioRow.creator_deleted === true ||
    audioRow.creator_is_protected === true ||
    audioRow.creator_account_status === 'BANNED';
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
    const audioRes = await pool.query(
      `SELECT
         a.id, a.name, a.artist, a.audio_url, a.duration, a.thumbnail_url, a.is_original, a.created_at,
         u.username AS creator_username,
         u.name AS creator_display_name,
         u.profile_pic AS creator_avatar,
         u.identity_level AS creator_identity_level,
         u.is_protected AS creator_is_protected,
         u.is_deleted AS creator_deleted,
         u.account_status AS creator_account_status
       FROM audios a
       LEFT JOIN users u ON a.user_id = u.id
       WHERE a.id = $1
       LIMIT 1`,
      [audioId]
    );

    const hasViewer = viewerId != null;
    const baseParams = hasViewer ? [audioId, viewerId] : [audioId];
    const visClause = buildPublicVisibilityClause(hasViewer ? '$2' : null);

    const statsRes = await pool.query(
      `SELECT
         COUNT(*)::int AS total_reels,
         COALESCE(SUM(COALESCE(p.watch_count, 0)), 0)::bigint AS total_views,
         COALESCE(SUM(COALESCE(p.total_respects, 0)), 0)::bigint AS total_respects
       FROM posts p
       JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
       WHERE p.audio_id = $1
       ${visClause}`,
      baseParams
    );

    const limitParam = hasViewer ? '$3' : '$2';
    const offsetParam = hasViewer ? '$4' : '$3';
    const reelsRes = await pool.query(
      `SELECT
         p.id, p.audio_id, p.type, p.content_type, p.caption,
         p.video_url, p.image_url, p.thumbnail_url, p.duration,
         p.total_respects, p.comment_count, p.share_count, p.save_count, p.watch_count,
         p.created_at,
         u.username AS creator_username,
         u.name AS creator_display_name,
         u.profile_pic AS creator_avatar,
         u.identity_level AS creator_identity_level
       FROM posts p
       JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
       WHERE p.audio_id = $1
       ${visClause}
       ORDER BY COALESCE(p.total_respects, 0) DESC, p.created_at DESC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      [...baseParams, limit, offset]
    );

    const audioRow = audioRes.rows[0] || null;
    const statsRow = statsRes.rows[0] || { total_reels: 0, total_views: 0, total_respects: 0 };

    if (!audioRow && reelsRes.rows.length === 0) {
      return null;
    }

    const audioMeta = audioRow
      ? formatPublicAudioMeta(audioRow, statsRow)
      : {
          id: audioId,
          title: null,
          artist: null,
          isOriginal: true,
          duration: 0,
          audioUrl: null,
          thumbnailUrl: normalizeMediaUrl(reelsRes.rows[0]?.thumbnail_url),
          creatorUsername: reelsRes.rows[0]?.creator_username || null,
          creatorDisplayName: reelsRes.rows[0]?.creator_display_name || null,
          creatorAvatarUrl: normalizeMediaUrl(reelsRes.rows[0]?.creator_avatar),
          creatorIsVerified:
            reelsRes.rows[0]?.creator_identity_level === 'Icon' ||
            reelsRes.rows[0]?.creator_identity_level === 'Legend',
          totalReels: Number(statsRow.total_reels || 0),
          totalViews: Number(statsRow.total_views || 0),
          totalRespects: Number(statsRow.total_respects || 0),
        };

    const formattedReels = reelsRes.rows.map((r) => formatPublicAudioReel(r, audioMeta));

    return {
      audio: audioMeta,
      reels: formattedReels,
      totalReels: Number(statsRow.total_reels || 0),
      totalCount: Number(statsRow.total_reels || 0),
      totalViews: Number(statsRow.total_views || 0),
      totalRespects: Number(statsRow.total_respects || 0),
      pagination: {
        page,
        limit,
        offset,
        totalCount: Number(statsRow.total_reels || 0),
        hasMore: offset + formattedReels.length < Number(statsRow.total_reels || 0),
      },
    };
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
  // When p.audio_id is null (post uses its own sound), returns only that visible post without fabricating groupings.
  router.get('/post/:postId', audioReadLimiter, optionalAuth, async (req, res) => {
    try {
      const postId = parseInt(req.params.postId, 10);
      if (!Number.isInteger(postId) || postId <= 0) {
        return res.status(400).json({ success: false, code: 'INVALID_POST_ID', error: 'Invalid post ID' });
      }

      const viewerId = req.auth?.userId ?? null;
      const hasViewer = viewerId != null;
      const params = hasViewer ? [postId, viewerId] : [postId];
      const visClause = buildPublicVisibilityClause(hasViewer ? '$2' : null);

      const postRes = await pool.query(
        `SELECT
           p.id, p.audio_id, p.type, p.content_type, p.caption,
           p.video_url, p.image_url, p.thumbnail_url, p.duration,
           p.is_deleted, p.is_private, p.moderation_status,
           p.total_respects, p.comment_count, p.share_count, p.save_count, p.watch_count,
           p.created_at,
           u.username AS creator_username,
           u.name AS creator_display_name,
           u.profile_pic AS creator_avatar,
           u.identity_level AS creator_identity_level,
           u.is_protected AS creator_is_protected,
           u.is_deleted AS creator_deleted,
           u.account_status AS creator_account_status
         FROM posts p
         JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
         WHERE p.id = $1
         ${visClause}
         LIMIT 1`,
        params
      );

      if (postRes.rows.length === 0) {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
      }

      const row = postRes.rows[0];
      if (!isPublicCreator(row)) {
        return res.status(404).json({ success: false, code: 'AUDIO_NOT_FOUND', error: 'Audio is unavailable' });
      }

      if (Number.isInteger(Number(row.audio_id)) && Number(row.audio_id) > 0) {
        const paging = clampPagination(req.query);
        const grouped = await queryAudioAndReels(Number(row.audio_id), viewerId, paging);
        if (grouped) {
          return res.json({ success: true, ...grouped });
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

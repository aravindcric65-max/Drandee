/**
 * routes/sharePreview.js
 * Public share-preview route: GET /v/:id
 *
 * Serves crawler-friendly HTML with Open Graph + Twitter Card metadata
 * for social media link previews. No instant redirect — crawlers see full
 * content. Real browsers get a user-controlled "Open in Drandee" link plus
 * a referrer-conditional JS redirect.
 *
 * No authentication required (crawlers cannot authenticate).
 * Visibility rules: only public, non-deleted, approved posts from
 * non-protected, non-banned accounts are previewable.
 */

const express = require('express');
const { normalizeMediaUrl } = require('../utils/mediaUrl');
const {
  buildCanonical,
  CRAWLER_HEADER_HTML,
  CRAWLER_FOOTER_HTML,
} = require('../utils/seoPrerender');
const { getSiteUrl } = require('../config/site');
const { TTLCache } = require('../utils/ttlCache');

const sharePreviewCache = new TTLCache({ maxEntries: 200, defaultTtlMs: 45000 });



function isProdEnv() {
  return process.env.NODE_ENV === 'production';
}

// ── HTML escaping for attribute and text contexts ──────────────────
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
    .replace(/[\r\n\t]/g, ' '); // strip newlines/control chars
}

const SR_ONLY_STYLE =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0';

// ── Plain-text heading helper (<= maxLen chars, no emojis) ─────────
function buildPlainHeading(text, maxLen = 150) {
  if (!text) return '';
  const stripped = String(text)
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return '';
  if (stripped.length <= maxLen) return stripped;
  const limit = Math.max(1, maxLen - 1);
  const slice = stripped.substring(0, limit);
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace > limit * 0.6) return slice.substring(0, lastSpace) + '…';
  return slice + '…';
}

// ── Truncate on word boundary at ~150 chars ─────────────────────────
function truncateCaption(text, maxLen = 150) {
  if (!text) return '';
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.substring(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace > maxLen * 0.6) return slice.substring(0, lastSpace) + '…';
  return slice + '…';
}

// ── Determine content type label for fallback description ───────────
function contentTypeDescription(row) {
  const ct = row.content_type || row.type;
  if (ct === 'video' || ct === 'reel') return 'Watch this reel on Drandee';
  if (ct === 'text' || ct === 'discussion') return 'Read this post on Drandee';
  if (ct === 'carousel') return 'See this photo collection on Drandee';
  return 'See this photo on Drandee';
}

// ── Pick the best thumbnail URL ─────────────────────────────────────
function pickThumbnail(row) {
  // Priority: thumbnail_url → image_url → first carousel image
  let url = row.thumbnail_url || row.image_url;
  if (!url && row.content?.images) {
    const first = Array.isArray(row.content.images) ? row.content.images[0] : null;
    url = first?.url || first;
  }
  return url ? normalizeMediaUrl(url) : null;
}

// ── Build the full HTML document ────────────────────────────────────
function buildPreviewHTML({ title, description, heading, imageUrl, ogUrl, ogType, twitterCard, twitterCreator, videoUrl, jsonLd, robots, noscriptContent }) {
  const eTitle = escapeHtml(title);
  const eHeading = escapeHtml(buildPlainHeading(heading || title, 150) || 'Drandee');
  const eDesc = escapeHtml(description);
  const eImage = escapeHtml(imageUrl || '');
  const eUrl = ogUrl ? escapeHtml(ogUrl) : '';
  const eVideo = videoUrl ? escapeHtml(videoUrl) : null;
  const eTwCreator = twitterCreator ? escapeHtml(twitterCreator) : null;
  const robotsContent = isProdEnv() ? (robots || 'index,follow') : 'noindex,nofollow';
  const jsonLdStr = jsonLd ? JSON.stringify(jsonLd).replace(/</g, '\\u003c') : null;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${eTitle}</title>
  <meta name="description" content="${eDesc}">
  <meta name="robots" content="${robotsContent}">
  ${eUrl ? `<link rel="canonical" href="${eUrl}">` : ''}
  <meta property="og:title" content="${eTitle}">
  <meta property="og:description" content="${eDesc}">
  <meta property="og:image" content="${eImage}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${eTitle}">
  ${eUrl ? `<meta property="og:url" content="${eUrl}">` : ''}
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:site_name" content="Drandee">
  ${eVideo ? `<meta property="og:video" content="${eVideo}">` : ''}
  <meta name="twitter:card" content="${escapeHtml(twitterCard)}">
  <meta name="twitter:site" content="@drandeeapp">
  ${eTwCreator ? `<meta name="twitter:creator" content="${eTwCreator}">` : ''}
  <meta name="twitter:title" content="${eTitle}">
  <meta name="twitter:description" content="${eDesc}">
  <meta name="twitter:image" content="${eImage}">
  <meta name="twitter:image:alt" content="${eTitle}">
  ${jsonLdStr ? `<script type="application/ld+json">${jsonLdStr}</script>` : ''}
</head>
<body style="background:#0f0f13;color:#fff;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box">
  <div style="${SR_ONLY_STYLE}">${CRAWLER_HEADER_HTML}</div>
  <h1 style="${SR_ONLY_STYLE}">${eHeading}</h1>
  <a href="/" style="text-decoration:none;margin-bottom:24px">
    <span style="font-size:24px;font-weight:900;color:#fff;letter-spacing:-0.5px">Drandee</span>
  </a>
  ${noscriptContent || ''}
  <a href="${eUrl || '/explore'}" style="margin-top:16px;padding:12px 24px;background:#FF073A;color:#fff;border-radius:12px;text-decoration:none;font-weight:600;font-size:14px">${eUrl ? 'Open in Drandee' : 'Explore Drandee'}</a>
  <div style="${SR_ONLY_STYLE}">${CRAWLER_FOOTER_HTML}</div>
  <noscript>${noscriptContent || `<p><a href="${eUrl || '/'}">${eTitle}</a></p>`}</noscript>
  <script>
    // Redirect real browsers to the in-app view only if they came from a share link
    // (not if they were sent here by a crawler or direct navigation)
    (function(){
      var ref = document.referrer;
      var isShare = ref.includes('facebook') || ref.includes('twitter') || ref.includes('x.com') ||
                    ref.includes('whatsapp') || ref.includes('telegram') || ref.includes('instagram') ||
                    ref.includes('t.co') || ref.includes('l.instagram') ||
                    window.location.search.includes('from=share');
      if (isShare) {
        var m = window.location.pathname.match(/^\/v\/(\d+)/);
        if (m) window.location.replace('/reels?postId=' + m[1]);
      }
    })();
  </script>
</body>
</html>`;
}

const V_ID_PARAM_RE = /^(\d+)(?:-[^/]+)?$/;

// ── Generic fallback page ────────────────────────────────────────────
function genericPreview(statusCode, canonicalPath = '/v') {
  const baseUrl = getSiteUrl();
  const isNotFound = statusCode === 404;
  const title = isNotFound ? 'Post not found | Drandee' : 'Drandee';
  const heading = isNotFound ? 'Not Found' : 'Drandee \u2014 Discover Talent. Not Just Followers.';
  const desc = isNotFound
    ? 'This post does not exist or has been removed on Drandee.'
    : 'Share your moment on Drandee \u2014 a social platform for creators.';
  const image = `${baseUrl}/og-image.png`;
  const url = isNotFound ? null : buildCanonical(canonicalPath || '/v', baseUrl);
  const homeUrl = buildCanonical('/', baseUrl);
  const html = buildPreviewHTML({
    title,
    heading,
    description: desc,
    imageUrl: image,
    ogUrl: url,
    ogType: 'website',
    twitterCard: 'summary_large_image',
    videoUrl: null,
    robots: 'noindex,nofollow',
    jsonLd: null,
    noscriptContent: isNotFound
      ? `<p>The post you are looking for does not exist or has been removed.</p><p><a href="/explore" style="color:#FF073A">Explore Drandee</a> &middot; <a href="/" style="color:#FF073A">Go home</a></p>`
      : `<p>Visit <a href="${homeUrl}" style="color:#FF073A">${homeUrl}</a> to explore Drandee.</p>`,
  });
  return { html, statusCode };
}

// ── Route handler ───────────────────────────────────────────────────
module.exports = (pool, redisClient) => {
  const router = express.Router();
  router.get('/:id', async (req, res, next) => {
    try {
      const baseUrl = getSiteUrl();
      const rawId = String(req.params.id || '').trim();
      const idMatch = rawId.match(V_ID_PARAM_RE);
      const postId = idMatch ? parseInt(idMatch[1], 10) : NaN;

      // Strict leading numeric ID validation (supports /v/:id and /v/:id-:slug)
      if (!Number.isInteger(postId) || postId <= 0) {
        const { html } = genericPreview(404, `/v/${encodeURIComponent(rawId)}`);
        res.status(404);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(html);
      }

      // In-memory LRU + Redis cache check (45-60s TTL, keyed by post ID)
      const db = req.app?.get('db') || pool;
      const cacheKey = `preview:${baseUrl}:${postId}`;
      if (db === pool) {
        const memCached = sharePreviewCache.get(cacheKey);
        if (memCached) {
          res.status(200);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('X-Cache', 'HIT');
          return res.send(memCached);
        }
      }
      if (redisClient) {
        try {
          const cached = await redisClient.get(`preview:${postId}`);
          if (cached) {
            if (db === pool) sharePreviewCache.set(cacheKey, cached);
            res.status(200);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('X-Cache', 'HIT');
            return res.send(cached);
          }
        } catch (_) {
          // Redis unavailable — continue to DB
        }
      }

      // Query the post with visibility + creator privacy rules
      // Only public, non-deleted, approved posts from non-protected, non-banned accounts
      const result = await db.query(
        `SELECT
           p.id, p.caption, p.image_url, p.video_url, p.thumbnail_url,
           p.content_type, p.type, p.duration, p.duration_ms,
           p.is_deleted, p.is_private,
           p.moderation_status, p.created_at,
           COALESCE(p.total_respects, 0) AS total_respects,
           COALESCE(p.watch_count, 0) AS watch_count,
           u.name AS creator_name, u.username AS creator_username,
           u.is_protected, u.account_status
         FROM posts p
         LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
         WHERE p.id = $1
         LIMIT 1`,
        [postId]
      );

      if (result.rows.length === 0) {
        // Post does not exist — generic 404 with numeric canonical
        const { html } = genericPreview(404, `/v/${postId}`);
        res.status(404);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(html);
      }

      const row = result.rows[0];

      // Visibility checks — must not leak private content
      const isDeleted = row.is_deleted === true;
      const isPrivate = row.is_private === true;
      const isUnapproved = row.moderation_status && row.moderation_status !== 'approved';
      const isProtectedCreator = row.is_protected === true;
      const isBannedCreator = row.account_status != null && row.account_status !== 'ACTIVE';

      if (isDeleted || isPrivate || isUnapproved || isProtectedCreator || isBannedCreator) {
        // Generic 200 for private content — never reveal existence, keep numeric canonical
        const { html } = genericPreview(200, `/v/${postId}`);
        res.status(200);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(html);
      }

      // Post is publicly previewable — build rich metadata
      const displayName = row.creator_name || row.creator_username || 'Creator';
      const plainSnippet = row.caption ? buildPlainHeading(row.caption, 60) : '';
      const heading = plainSnippet
        ? `${displayName} on Drandee: ${plainSnippet}`
        : `${displayName} on Drandee`;
      const shortSnippet = row.caption ? truncateCaption(row.caption, 60) : '';
      const title = shortSnippet ? `${displayName} on Drandee \u2014 "${shortSnippet}"` : `${displayName} on Drandee`;
      const caption = row.caption ? truncateCaption(row.caption) : contentTypeDescription(row);
      const thumbnail = pickThumbnail(row);
      const imageUrl = thumbnail ? (thumbnail.startsWith('http') ? thumbnail : `${baseUrl}${thumbnail}`) : `${baseUrl}/og-image.png`;
      const canonicalUrl = buildCanonical(`/v/${postId}`, baseUrl);
      const authorUrl = row.creator_username ? buildCanonical(`/u/${encodeURIComponent(row.creator_username)}`, baseUrl) : buildCanonical('/', baseUrl);

      // Determine OG type
      const ct = row.content_type || row.type;
      const isVideo = ct === 'video' || ct === 'reel' || ct === 'long_form';
      const ogType = isVideo ? 'video.other' : 'website';
      const twitterCard = 'summary_large_image';
      const durSec = Number(row.duration) > 0
        ? Math.round(Number(row.duration))
        : Number(row.duration_ms) > 0
          ? Math.round(Number(row.duration_ms) / 1000)
          : 0;
      const isoDuration = durSec > 0 ? `PT${durSec}S` : undefined;

      // Only include og:video if we have a real https video URL
      let videoUrl = null;
      if (isVideo && row.video_url) {
        const normalized = normalizeMediaUrl(row.video_url);
        if (normalized && normalized.startsWith('https://')) {
          videoUrl = normalized;
        }
      }

      // Build JSON-LD structured data
      const authorObj = {
        '@type': 'Person',
        'name': displayName,
        'url': authorUrl,
      };
      const publisherObj = {
        '@type': 'Organization',
        'name': 'Drandee',
        'url': `${baseUrl}/`,
      };
      const interactionStats = [
        {
          '@type': 'InteractionCounter',
          'interactionType': 'https://schema.org/LikeAction',
          'userInteractionCount': Number(row.total_respects || 0),
        },
        ...(isVideo ? [{
          '@type': 'InteractionCounter',
          'interactionType': 'https://schema.org/WatchAction',
          'userInteractionCount': Number(row.watch_count || 0),
        }] : []),
      ];

      const jsonLd = isVideo ? {
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        'name': title,
        'description': caption,
        'thumbnailUrl': imageUrl,
        'uploadDate': row.created_at ? new Date(row.created_at).toISOString() : undefined,
        'url': canonicalUrl,
        'embedUrl': canonicalUrl,
        ...(isoDuration ? { 'duration': isoDuration } : {}),
        'creator': authorObj,
        'author': authorObj,
        'publisher': publisherObj,
        'interactionStatistic': interactionStats,
        ...(videoUrl ? { 'contentUrl': videoUrl } : {}),
      } : {
        '@context': 'https://schema.org',
        '@type': 'SocialMediaPosting',
        'headline': title,
        'description': caption,
        'image': imageUrl,
        'datePublished': row.created_at ? new Date(row.created_at).toISOString() : undefined,
        'url': canonicalUrl,
        'author': authorObj,
        'publisher': publisherObj,
        'interactionStatistic': interactionStats,
      };

      const noscriptContent = `<p style="color:#ccc;text-align:center;max-width:500px">${escapeHtml(caption)}</p><p style="color:#888;font-size:13px;text-align:center">By <a href="${authorUrl}" style="color:#FF073A">${escapeHtml(displayName)}</a> &mdash; <a href="${canonicalUrl}" style="color:#FF073A">View on Drandee</a></p>`;

      const html = buildPreviewHTML({
        title,
        heading,
        description: caption,
        imageUrl,
        ogUrl: canonicalUrl,
        ogType,
        twitterCard,
        twitterCreator: row.creator_username ? `@${row.creator_username}` : null,
        videoUrl,
        jsonLd,
        robots: 'index,follow',
        noscriptContent,
      });

      if (db === pool) {
        sharePreviewCache.set(cacheKey, html);
      }
      res.status(200);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // Cache in Redis for 60 seconds (best-effort, fail-open)
      if (redisClient) {
        res.setHeader('X-Cache', 'MISS');
        redisClient.set(`preview:${postId}`, html, 'EX', 60).catch(() => {});
      }
      return res.send(html);
    } catch (err) {
      // Never expose stack traces — serve generic page with non-homepage canonical
      console.error('[sharePreview] error:', err.message);
      const idPrefixMatch = String(req.params.id || '').match(/^(\d+)(?:-[^/]+)?$/);
      const fallbackPath = idPrefixMatch ? `/v/${idPrefixMatch[1]}` : (req.originalUrl || '/v');
      const { html } = genericPreview(500, fallbackPath);
      res.status(500);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(html);
    }
  });

  router.use((req, res) => {
    const reqOriginal = String(req.originalUrl || '/v').split('?')[0];
    const { html } = genericPreview(404, reqOriginal);
    res.status(404);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(html);
  });

  return router;
};

module.exports.escapeHtml = escapeHtml;
module.exports.buildPlainHeading = buildPlainHeading;
module.exports.SR_ONLY_STYLE = SR_ONLY_STYLE;
module.exports.buildPreviewHTML = buildPreviewHTML;

import { API_URL } from '../api';

/**
 * resolveMediaUrl — converts any media path returned by the API
 * to an absolute URL the browser can fetch.
 *
 * Rules:
 *  1. null / undefined / '' → null
 *  2. Already absolute (http:// or https://) → unchanged
 *  3. Relative path → prepend window.location.origin
 *     (/uploads/* is proxied by Vercel → Render via vercel.json)
 */
const FAILED_MEDIA_TTL_MS = 60 * 1000;
const SIGNED_EXPIRY_SKEW_MS = 15000;
const failedMediaUrls = new Map();
const pendingPostMediaRefreshes = new Map();

function decodeBase64UrlJson(segment) {
  if (!segment || typeof segment !== 'string') return null;
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4;
    const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : typeof Buffer !== 'undefined'
          ? Buffer.from(padded, 'base64').toString('utf8')
          : '';
    return decoded ? JSON.parse(decoded) : null;
  } catch {
    return null;
  }
}

function parseCompactIsoUtcMs(raw) {
  const m = String(raw || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i);
  if (!m) return null;
  const ts = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
  return Number.isFinite(ts) ? ts : null;
}

export function extractSignedMediaUrlExpiryMs(url) {
  if (!url || typeof url !== 'string' || !url.includes('?')) return null;
  let params = null;
  try {
    const parsed = /^https?:\/\//i.test(url.trim())
      ? new URL(url.trim())
      : new URL(url.trim(), 'https://drandee.local');
    params = parsed.searchParams;
  } catch {
    return null;
  }

  const token = params.get('token');
  if (token && token.split('.').length === 3) {
    const payload = decodeBase64UrlJson(token.split('.')[1]);
    const exp = Number(payload?.exp);
    if (Number.isFinite(exp) && exp > 0) return exp * 1000;
  }

  const amzDate = params.get('X-Amz-Date') || params.get('x-amz-date');
  const amzExpires = params.get('X-Amz-Expires') || params.get('x-amz-expires');
  if (amzDate && amzExpires) {
    const startMs = parseCompactIsoUtcMs(amzDate);
    const ttlSec = Number(amzExpires);
    if (startMs && Number.isFinite(ttlSec) && ttlSec > 0) return startMs + ttlSec * 1000;
  }

  const googDate = params.get('X-Goog-Date') || params.get('x-goog-date');
  const googExpires = params.get('X-Goog-Expires') || params.get('x-goog-expires');
  if (googDate && googExpires) {
    const startMs = parseCompactIsoUtcMs(googDate);
    const ttlSec = Number(googExpires);
    if (startMs && Number.isFinite(ttlSec) && ttlSec > 0) return startMs + ttlSec * 1000;
  }

  const expParam = params.get('exp') || params.get('expires') || params.get('Expires');
  if (expParam) {
    const n = Number(expParam);
    if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
  }

  return null;
}

export function isSignedMediaUrlExpired(url, skewMs = SIGNED_EXPIRY_SKEW_MS, nowMs = Date.now()) {
  const expMs = extractSignedMediaUrlExpiryMs(url);
  if (!expMs) return false;
  return nowMs + Math.max(0, Number(skewMs) || 0) >= expMs;
}

export function stripSignedParamsIfPublic(url) {
  if (!url || typeof url !== 'string') return url;
  if (!/\/storage\/v1\/object\/public\//i.test(url) || !url.includes('?')) return url;
  try {
    const parsed = new URL(url);
    ['token', 'exp', 'expires', 'Expires', 'X-Amz-Date', 'X-Amz-Expires', 'X-Amz-Signature'].forEach((k) =>
      parsed.searchParams.delete(k)
    );
    return parsed.toString();
  } catch {
    return url;
  }
}

export function hasExpiredSignedMedia(value, depth = 0, seen = new WeakSet()) {
  if (!value || depth > 6) return false;
  if (typeof value === 'string') return isSignedMediaUrlExpired(value);
  if (typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  const items = Array.isArray(value) ? value : Object.values(value);
  return items.some((item) => hasExpiredSignedMedia(item, depth + 1, seen));
}

export function markMediaFailed(url, ttlMs = FAILED_MEDIA_TTL_MS) {
  if (!url || typeof url !== 'string') return;
  if (failedMediaUrls.size >= 500) {
    const first = failedMediaUrls.keys().next().value;
    if (first) failedMediaUrls.delete(first);
  }
  failedMediaUrls.delete(url);
  failedMediaUrls.set(url, Date.now() + Math.max(1000, Number(ttlMs) || FAILED_MEDIA_TTL_MS));
}

export function clearMediaFailed(url) {
  if (!url || typeof url !== 'string') return;
  failedMediaUrls.delete(url);
}

export function isMediaFailed(url) {
  if (!url || typeof url !== 'string') return false;
  const expiresAt = failedMediaUrls.get(url);
  if (!expiresAt) return false;
  if (Date.now() >= expiresAt) {
    failedMediaUrls.delete(url);
    return false;
  }
  return true;
}

export function resolveMediaUrl(url, options = {}) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined' || trimmed === '[object Object]') {
    return null;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  // Rewrite stale dev localhost/127.0.0.1 /uploads URLs to current origin so they resolve consistently
  const normalizedLocal = trimmed.replace(
    /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?=\/uploads\/)/i,
    ''
  );
  let resolved;
  if (normalizedLocal !== trimmed) {
    resolved = origin ? `${origin}${normalizedLocal}` : normalizedLocal;
  } else if (/^(https?:\/\/|data:|blob:)/i.test(trimmed)) {
    resolved = stripSignedParamsIfPublic(trimmed);
  } else if (/^uploads\//i.test(trimmed)) {
    resolved = origin ? `${origin}/${trimmed}` : `/${trimmed}`;
  } else {
    resolved = trimmed.startsWith('/') ? `${origin}${trimmed}` : `${origin}/${trimmed}`;
  }

  if (options?.allowExpired === false && isSignedMediaUrlExpired(resolved)) {
    return null;
  }

  return resolved;
}

export async function refreshPostMediaUrl(postId, { apiUrl = API_URL, fetchImpl } = {}) {
  if (postId === null || postId === undefined || postId === '') return null;
  const key = String(postId);
  const existingPromise = pendingPostMediaRefreshes.get(key);
  if (existingPromise) return existingPromise;

  const fetcher = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fetcher) return null;

  const run = (async () => {
    try {
      const base = String(apiUrl || '').replace(/\/+$/, '');
      const res = await fetcher(`${base}/api/posts/${encodeURIComponent(key)}`);
      if (!res || !res.ok) return null;
      const data = await res.json().catch(() => null);
      const post = data?.post || (data?.id ? data : null);
      if (!post) return null;

      const rawImages = Array.isArray(post.images)
        ? post.images
        : Array.isArray(post.content?.images)
          ? post.content.images
          : [];
      const images = rawImages
        .map((item) => resolveMediaUrl(typeof item === 'string' ? item : item?.url || item?.imageUrl || item?.image_url))
        .filter(Boolean);

      const videoUrl = resolveMediaUrl(post.videoUrl || post.video_url || post.content?.videoUrl);
      const imageUrl = resolveMediaUrl(post.imageUrl || post.image_url || post.content?.imageUrl) || images[0] || null;
      const thumbnailUrl = resolveMediaUrl(
        post.thumbnailUrl || post.thumbnail_url || post.content?.thumbnailUrl || post.thumbnail
      );

      [videoUrl, imageUrl, thumbnailUrl, ...images].forEach((u) => {
        if (u) clearMediaFailed(u);
      });

      return { post, videoUrl, imageUrl, thumbnailUrl, images };
    } catch {
      return null;
    } finally {
      pendingPostMediaRefreshes.delete(key);
    }
  })();

  pendingPostMediaRefreshes.set(key, run);
  return run;
}

/* ── ImageKit responsive transforms ─────────────────────
 * Only applies to the verified Drandee ImageKit origin.
 * External (DiceBear/Google/unsplash), relative /uploads/,
 * and already-transformed URLs pass through untouched.   */

const IMAGEKIT_URL_PREFIX = 'https://ik.imagekit.io/mkjqoslei/';

export function isImageKitUrl(url) {
  return typeof url === 'string' && url.startsWith(IMAGEKIT_URL_PREFIX);
}

/**
 * Append a width/format/quality transformation to an ImageKit URL.
 * Returns the URL unchanged for anything else, or if it already
 * carries a `tr=` parameter, or if it looks like a video file.
 */
export function ikTransform(url, width) {
  if (!url || typeof url !== 'string') return url || null;
  if (/^(data:|blob:)/i.test(url)) return url;
  if (!isImageKitUrl(url)) return url;
  if (/[?&]tr=/.test(url)) return url; // never stack transforms
  if (/\.(mp4|webm|mov|m3u8)(\?|$)/i.test(url)) return url; // never video
  const w = Math.max(16, Math.min(Math.round(width) || 640, 1080));
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}tr=w-${w},f-auto,q-80`;
}

/**
 * Resolve any media path AND apply an ImageKit transform when the
 * result is a verified ImageKit image. Use for <img> sources only.
 */
export function resolveImage(url, width = 640) {
  const resolved = resolveMediaUrl(url);
  return resolved ? ikTransform(resolved, width) : null;
}

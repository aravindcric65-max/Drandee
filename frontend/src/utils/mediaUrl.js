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
const failedMediaUrls = new Set();

export function markMediaFailed(url) {
  if (!url || typeof url !== 'string') return;
  if (failedMediaUrls.size > 500) {
    const first = failedMediaUrls.values().next().value;
    if (first) failedMediaUrls.delete(first);
  }
  failedMediaUrls.add(url);
}

export function isMediaFailed(url) {
  return Boolean(url && typeof url === 'string' && failedMediaUrls.has(url));
}

export function resolveMediaUrl(url) {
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
  if (normalizedLocal !== trimmed) {
    return origin ? `${origin}${normalizedLocal}` : normalizedLocal;
  }

  if (/^(https?:\/\/|data:|blob:)/i.test(trimmed)) return trimmed;
  if (/^uploads\//i.test(trimmed)) {
    return origin ? `${origin}/${trimmed}` : `/${trimmed}`;
  }
  return trimmed.startsWith('/') ? `${origin}${trimmed}` : `${origin}/${trimmed}`;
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

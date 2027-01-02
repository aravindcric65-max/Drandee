/**
 * Normalizes media URLs for consistent cross-device and production delivery.
 *
 * Rules:
 * 1. If null, undefined, empty, or not a string, returns null.
 * 2. If it contains a leading http(s)://(localhost|127.0.0.1)(:port)?/uploads/...:
 *    Strips the localhost origin, converting into a relative path /uploads/...
 * 3. If it is a relative path starting with /uploads/ (or uploads/):
 *    - If PUBLIC_MEDIA_BASE_URL is set (e.g. CDN or production origin), prepends it.
 *    - Otherwise, returns the clean relative path /uploads/...
 * 4. If it is a full URL of another host (ImageKit, Cloudinary, S3, Firebase, external https://...):
 *    Leaves it untouched.
 */

function normalizeMediaUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  // Strip leading http(s)://(localhost|127.0.0.1)(:port)? from /uploads paths
  let path = trimmed.replace(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?=\/uploads\/)/i, '');

  // If path starts as "uploads/..." without leading slash, add it
  if (/^uploads\//i.test(path)) {
    path = `/${path}`;
  }

  // If it's a relative /uploads path, optionally prepend PUBLIC_MEDIA_BASE_URL
  if (/^\/uploads\//i.test(path)) {
    const baseUrl = (process.env.PUBLIC_MEDIA_BASE_URL || '').trim().replace(/\/+$/, '');
    return baseUrl ? `${baseUrl}${path}` : path;
  }

  return path;
}

const DEFAULT_SIGNED_URL_TTL_SEC = 3600;
const SIGNED_EXPIRY_SKEW_MS = 15000;

function extractJwtExpMs(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(json);
    const exp = Number(payload?.exp);
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
  } catch {
    return null;
  }
}

function parseCompactIsoUtcMs(raw) {
  const m = String(raw || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : null;
}

function parseNumericTimestampMs(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Seconds vs milliseconds heuristic
  return n > 1e12 ? n : n * 1000;
}

/**
 * Extracts expiration timestamp (ms since epoch) from known signed media URL formats
 * (Supabase /object/sign/... JWT token, S3/GCS X-Amz-Expires / X-Goog-Expires, ?exp= / ?expires=).
 * Returns null for permanent/unsigned URLs.
 */
function extractSignedUrlExpiryMs(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || !trimmed.includes('?')) return null;

  let params = null;
  try {
    const parsed = /^https?:\/\//i.test(trimmed)
      ? new URL(trimmed)
      : new URL(trimmed, 'https://drandee.local');
    params = parsed.searchParams;
  } catch {
    return null;
  }

  const token = params.get('token');
  if (token) {
    const jwtExp = extractJwtExpMs(token);
    if (jwtExp) return jwtExp;
  }

  const amzDate = params.get('X-Amz-Date') || params.get('x-amz-date');
  const amzExpires = params.get('X-Amz-Expires') || params.get('x-amz-expires');
  if (amzDate && amzExpires) {
    const startMs = parseCompactIsoUtcMs(amzDate);
    const ttlSec = Number(amzExpires);
    if (startMs && Number.isFinite(ttlSec) && ttlSec > 0) {
      return startMs + ttlSec * 1000;
    }
  }

  const googDate = params.get('X-Goog-Date') || params.get('x-goog-date');
  const googExpires = params.get('X-Goog-Expires') || params.get('x-goog-expires');
  if (googDate && googExpires) {
    const startMs = parseCompactIsoUtcMs(googDate);
    const ttlSec = Number(googExpires);
    if (startMs && Number.isFinite(ttlSec) && ttlSec > 0) {
      return startMs + ttlSec * 1000;
    }
  }

  const expParam =
    params.get('exp') ||
    params.get('expires') ||
    params.get('Expires');
  if (expParam) {
    const parsedExp = parseNumericTimestampMs(expParam);
    if (parsedExp) return parsedExp;
  }

  return null;
}

function isSignedUrlExpired(url, skewMs = SIGNED_EXPIRY_SKEW_MS, nowMs = Date.now()) {
  const expiryMs = extractSignedUrlExpiryMs(url);
  if (!expiryMs) return false;
  return nowMs + Math.max(0, Number(skewMs) || 0) >= expiryMs;
}

function isSupabasePublicUrl(url) {
  return typeof url === 'string' && /\/storage\/v1\/object\/public\//i.test(url);
}

function isSignedMediaUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return /\/storage\/v1\/object\/sign\//i.test(url) || extractSignedUrlExpiryMs(url) !== null;
}

function stripSignedParamsIfPublic(url) {
  if (!isSupabasePublicUrl(url) || !url.includes('?')) return url;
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

function extractStorageObjectKey(urlOrKey, bucket) {
  if (!urlOrKey || typeof urlOrKey !== 'string') return null;
  const trimmed = urlOrKey.trim().split('?')[0];
  if (!trimmed) return null;
  const match = trimmed.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/i);
  if (match) {
    return decodeURIComponent(match[2]);
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    const clean = trimmed.replace(/^\/+/, '');
    if (bucket && clean.startsWith(`${bucket}/`)) {
      return clean.slice(bucket.length + 1);
    }
    return clean;
  }
  return null;
}

function getEarliestSignedExpiryMs(value, depth = 0, seen = new WeakSet()) {
  if (!value || depth > 8) return null;
  if (typeof value === 'string') {
    return extractSignedUrlExpiryMs(value);
  }
  if (typeof value !== 'object') return null;
  if (seen.has(value)) return null;
  seen.add(value);

  let earliest = null;
  const entries = Array.isArray(value) ? value : Object.values(value);
  for (const item of entries) {
    const exp = getEarliestSignedExpiryMs(item, depth + 1, seen);
    if (exp !== null && (earliest === null || exp < earliest)) {
      earliest = exp;
    }
  }
  return earliest;
}

function hasExpiredSignedUrl(value, skewMs = SIGNED_EXPIRY_SKEW_MS, nowMs = Date.now()) {
  const earliest = getEarliestSignedExpiryMs(value);
  if (earliest === null) return false;
  return nowMs + Math.max(0, Number(skewMs) || 0) >= earliest;
}

/**
 * Durable read-time media URL resolver:
 * - Public bucket/assets: returns normalized permanent URL (never signed).
 * - Private bucket/assets (or expired signed URLs with a signer): signs on read with >= 3600s TTL.
 * Never persists signed URLs back to storage/DB.
 */
async function resolveMediaUrl(urlOrRef, options = {}) {
  const {
    isPrivate = false,
    bucket,
    signUrl,
    expiresInSec = DEFAULT_SIGNED_URL_TTL_SEC,
    nowMs = Date.now(),
    rejectExpired = false,
  } = options || {};

  if (!urlOrRef || typeof urlOrRef !== 'string') return null;
  const normalized = stripSignedParamsIfPublic(normalizeMediaUrl(urlOrRef));
  if (!normalized) return null;

  const isPublicSupabase = isSupabasePublicUrl(normalized);
  if (isPublicSupabase && !isPrivate) {
    return normalized;
  }

  const expired = isSignedUrlExpired(normalized, SIGNED_EXPIRY_SKEW_MS, nowMs);
  const needsFreshSignature =
    typeof signUrl === 'function' &&
    (Boolean(isPrivate) || expired || isSignedMediaUrl(normalized) || !/^https?:\/\//i.test(normalized));

  if (needsFreshSignature) {
    const objectKey = extractStorageObjectKey(normalized, bucket);
    if (objectKey) {
      const safeExpiresIn = Math.max(DEFAULT_SIGNED_URL_TTL_SEC, Number(expiresInSec) || DEFAULT_SIGNED_URL_TTL_SEC);
      const signed = await signUrl(objectKey, safeExpiresIn);
      if (signed) return signed;
    }
  }

  if (rejectExpired && expired) {
    return null;
  }

  return normalized;
}

async function resolvePostMediaUrls(post, storage = null, options = {}) {
  if (!post || typeof post !== 'object') return post;
  const isPrivate = Boolean(post.isPrivate || post.is_private);
  const signUrl = typeof storage?.getSignedUrl === 'function' ? storage.getSignedUrl : null;
  const bucket = storage?.bucket;
  const needsCheck =
    isSignedMediaUrl(post.videoUrl) ||
    isSignedMediaUrl(post.imageUrl) ||
    isSignedMediaUrl(post.thumbnailUrl) ||
    isSignedMediaUrl(post.thumbnail) ||
    (isPrivate && Boolean(signUrl)) ||
    hasExpiredSignedUrl(post);

  if (!needsCheck) return post;

  const opts = {
    isPrivate,
    bucket,
    signUrl,
    expiresInSec: options.expiresInSec || DEFAULT_SIGNED_URL_TTL_SEC,
    nowMs: options.nowMs || Date.now(),
    rejectExpired: Boolean(options.rejectExpired),
  };

  const resolveField = async (val) => (typeof val === 'string' && val ? resolveMediaUrl(val, opts) : val);

  const [videoUrl, imageUrl, thumbnailUrl, thumbnail] = await Promise.all([
    resolveField(post.videoUrl),
    resolveField(post.imageUrl),
    resolveField(post.thumbnailUrl),
    resolveField(post.thumbnail),
  ]);

  let images = post.images;
  if (Array.isArray(post.images)) {
    images = await Promise.all(
      post.images.map(async (item) => {
        if (typeof item === 'string') return (await resolveField(item)) || item;
        if (item && typeof item === 'object' && item.url) {
          return { ...item, url: (await resolveField(item.url)) || item.url };
        }
        return item;
      })
    );
  }

  let content = post.content;
  if (content && typeof content === 'object') {
    const [cVideo, cImg, cThumb] = await Promise.all([
      resolveField(content.videoUrl),
      resolveField(content.imageUrl),
      resolveField(content.thumbnailUrl),
    ]);
    content = {
      ...content,
      ...(cVideo !== undefined ? { videoUrl: cVideo } : {}),
      ...(cImg !== undefined ? { imageUrl: cImg } : {}),
      ...(cThumb !== undefined ? { thumbnailUrl: cThumb } : {}),
    };
  }

  let media = post.media;
  if (media && typeof media === 'object') {
    const [mUrl, mThumb] = await Promise.all([
      resolveField(media.url),
      resolveField(media.thumbnail),
    ]);
    media = {
      ...media,
      ...(mUrl !== undefined ? { url: mUrl } : {}),
      ...(mThumb !== undefined ? { thumbnail: mThumb } : {}),
    };
  }

  return {
    ...post,
    videoUrl,
    imageUrl,
    thumbnailUrl,
    thumbnail,
    images,
    content,
    media,
  };
}

module.exports = {
  DEFAULT_SIGNED_URL_TTL_SEC,
  SIGNED_EXPIRY_SKEW_MS,
  normalizeMediaUrl,
  extractSignedUrlExpiryMs,
  isSignedUrlExpired,
  isSupabasePublicUrl,
  isSignedMediaUrl,
  stripSignedParamsIfPublic,
  extractStorageObjectKey,
  getEarliestSignedExpiryMs,
  hasExpiredSignedUrl,
  resolveMediaUrl,
  resolvePostMediaUrls,
};

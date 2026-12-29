/**
 * Instagram-style feed aspect ratio clamping:
 * - Portrait and taller (<= 0.8) -> clamp to 4:5 (0.8)
 * - Square-ish (< 1.05) -> 1:1 (1)
 * - Landscape (>= 1.91) -> clamp to 1.91:1 (1.91)
 */
export function feedMediaRatio(naturalRatio) {
  if (!Number.isFinite(naturalRatio) || naturalRatio <= 0) return 0.8;
  // portrait and taller -> clamp to 4:5 (0.8)
  if (naturalRatio <= 0.8) return 0.8;
  // square-ish -> 1:1
  if (naturalRatio < 1.05) return 1;
  // landscape -> clamp to 1.91:1
  if (naturalRatio >= 1.91) return 1.91;
  return naturalRatio;
}

function parseRawAspectRatio(post) {
  const raw = post?.aspectRatio ?? post?.aspect_ratio ?? post?.content?.aspectRatio;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const parts = trimmed.match(/^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/i);
    if (parts) {
      const w = parseFloat(parts[1]);
      const h = parseFloat(parts[2]);
      if (w > 0 && h > 0) return w / h;
    }
    const num = parseFloat(trimmed);
    if (Number.isFinite(num) && num > 0) return num;
  }

  const mw = Number(post?.width ?? post?.content?.width);
  const mh = Number(post?.height ?? post?.content?.height);
  if (Number.isFinite(mw) && Number.isFinite(mh) && mw > 0 && mh > 0) {
    return mw / mh;
  }

  return null;
}

export function resolveFeedMediaAspectRatio(post, naturalSize = null) {
  const nw = naturalSize?.width;
  const nh = naturalSize?.height;
  let rawRatio = null;

  if (typeof nw === 'number' && typeof nh === 'number' && nw > 0 && nh > 0) {
    rawRatio = nw / nh;
  } else {
    rawRatio = parseRawAspectRatio(post);
  }

  if (rawRatio == null || !Number.isFinite(rawRatio) || rawRatio <= 0) {
    return { ratio: 0.8, isPortrait: true };
  }

  const ratio = Number(feedMediaRatio(rawRatio).toFixed(4));
  return {
    ratio,
    isPortrait: ratio < 0.95,
  };
}

/**
 * Orientation & content_type routing rule for Reels vs Home Feed:
 * - content_type === 'long_form' -> NEVER Reels (even if portrait)
 * - Home-only explicit video (content_type === 'video' && type === 'home') -> Home ONLY
 * - duration > 90s -> NEVER Reels
 * - Portrait video (aspectRatio <= 0.8 and <= 90s) -> Home feed AND Reels
 * - Square (> 0.8 and < 1.2) or Landscape (>= 1.2) -> Home feed / Theatre ONLY (excluded from Reels)
 */
export function isReelsEligibleOrientation(post) {
  if (!post) return false;
  const storedCt = String(post.content_type || '').toLowerCase();
  if (storedCt === 'long_form' || storedCt === 'photo' || storedCt === 'image' || storedCt === 'carousel' || storedCt === 'text' || storedCt === 'poll') {
    return false;
  }
  if (storedCt === 'video' && String(post.type || '').toLowerCase() === 'home') {
    return false;
  }
  if (post.shareToReels === false || post.share_to_reels === false) return false;

  const rawMs = post.durationMs ?? post.duration_ms;
  const rawSec = post.duration ?? post.content?.duration;
  const durationSec =
    rawMs != null && Number.isFinite(Number(rawMs)) && Number(rawMs) > 0
      ? Number(rawMs) / 1000
      : rawSec != null && Number.isFinite(Number(rawSec)) && Number(rawSec) > 0
        ? Number(rawSec)
        : null;
  if (durationSec !== null && durationSec > 90) {
    return false;
  }

  const rawRatio = parseRawAspectRatio(post);
  if (rawRatio != null && Number.isFinite(rawRatio) && rawRatio > 0) {
    return rawRatio <= 0.8;
  }

  return true;
}

'use strict';

const REEL_MAX_RATIO = 0.8;
const LONG_FORM_MIN_RATIO = 1.2;
const REEL_MAX_DURATION_SEC = 90;

function getPostRatio(post = {}) {
  const raw =
    post.aspectRatio ??
    post.aspect_ratio ??
    post.content?.aspectRatio ??
    post.media?.aspectRatio;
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

  const w = Number(
    post.media_width ??
      post.width ??
      post.media?.width ??
      post.content?.width
  );
  const h = Number(
    post.media_height ??
      post.height ??
      post.media?.height ??
      post.content?.height
  );
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
    return w / h;
  }
  return null;
}

function getPostDurationSec(post = {}) {
  const rawMs = post.media_duration_ms ?? post.duration_ms ?? post.durationMs;
  if (rawMs !== null && rawMs !== undefined && Number.isFinite(Number(rawMs)) && Number(rawMs) > 0) {
    return Number(rawMs) / 1000;
  }
  const rawSec = post.duration ?? post.content?.duration;
  if (rawSec !== null && rawSec !== undefined && Number.isFinite(Number(rawSec)) && Number(rawSec) > 0) {
    return Number(rawSec);
  }
  return null;
}

function resolvePublishVideoDestination({
  destination,
  requestedContentType,
  type,
  ratio,
  durationSec,
  shareToReels,
} = {}) {
  const explicit = String(destination || requestedContentType || '')
    .trim()
    .toLowerCase();

  if (explicit === 'long_form') {
    return { contentType: 'long_form', legacyType: 'long_form' };
  }
  if (explicit === 'reel') {
    return { contentType: 'reel', legacyType: 'reel' };
  }
  if (explicit === 'home' || (destination && explicit === 'video')) {
    return { contentType: 'video', legacyType: 'home' };
  }

  const rawLegacyType = String(type || '').trim().toLowerCase();
  if (rawLegacyType === 'long_form') {
    return { contentType: 'long_form', legacyType: 'long_form' };
  }
  if (rawLegacyType === 'home') {
    return { contentType: 'video', legacyType: 'home' };
  }
  if (rawLegacyType === 'reel') {
    return { contentType: 'reel', legacyType: 'reel' };
  }

  // Fallback inference from duration + ratio when no explicit destination was supplied
  if (durationSec !== null && durationSec > REEL_MAX_DURATION_SEC) {
    return { contentType: 'long_form', legacyType: 'long_form' };
  }
  if (ratio !== null && ratio >= LONG_FORM_MIN_RATIO) {
    return { contentType: 'long_form', legacyType: 'long_form' };
  }
  if (ratio !== null && ratio <= REEL_MAX_RATIO && shareToReels !== false) {
    return { contentType: 'reel', legacyType: 'reel' };
  }
  if (ratio !== null && ratio > REEL_MAX_RATIO && ratio < LONG_FORM_MIN_RATIO) {
    return { contentType: 'video', legacyType: 'home' };
  }
  if (shareToReels === false) {
    return { contentType: 'video', legacyType: 'home' };
  }
  return { contentType: 'video', legacyType: 'video' };
}

function isReelPost(post = {}) {
  if (!post) return false;
  const pt = String(post.post_type || post.postType || '').toLowerCase();
  if (pt === 'text' || pt === 'poll' || pt === 'photo') return false;

  const ct = String(post.content_type || '').toLowerCase();
  if (ct === 'long_form' || ct === 'photo' || ct === 'image' || ct === 'carousel' || ct === 'text' || ct === 'poll') {
    return false;
  }

  const legacyType = String(post.type || '').toLowerCase();
  if (ct === 'video' && legacyType === 'home') return false;
  if (post.shareToReels === false || post.share_to_reels === false) return false;

  const hasVideo = Boolean(post.video_url || post.videoUrl || post.content?.videoUrl) || ct === 'reel' || ct === 'video';
  if (!hasVideo) return false;

  const durationSec = getPostDurationSec(post);
  if (durationSec !== null && durationSec > REEL_MAX_DURATION_SEC) {
    return false;
  }

  const ratio = getPostRatio(post);
  if (ratio !== null && ratio > REEL_MAX_RATIO) {
    return false;
  }

  return true;
}

function isTheatrePost(post = {}) {
  if (!post) return false;
  const pt = String(post.post_type || post.postType || '').toLowerCase();
  if (pt === 'text' || pt === 'poll' || pt === 'photo') return false;

  const ct = String(post.content_type || '').toLowerCase();
  if (ct === 'reel' || ct === 'photo' || ct === 'image' || ct === 'carousel' || ct === 'text' || ct === 'poll') {
    return false;
  }

  const legacyType = String(post.type || '').toLowerCase();
  if (ct === 'video' && legacyType === 'home') return false;

  const hasVideo = Boolean(post.video_url || post.videoUrl || post.content?.videoUrl) || ct === 'long_form' || ct === 'video';
  if (!hasVideo) return false;

  if (ct === 'long_form') {
    return true;
  }

  const ratio = getPostRatio(post);
  return ratio !== null && ratio >= LONG_FORM_MIN_RATIO;
}

module.exports = {
  REEL_MAX_RATIO,
  LONG_FORM_MIN_RATIO,
  REEL_MAX_DURATION_SEC,
  getPostRatio,
  getPostDurationSec,
  resolvePublishVideoDestination,
  isReelPost,
  isTheatrePost,
};

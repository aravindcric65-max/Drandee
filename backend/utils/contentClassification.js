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

  if (explicit === 'reel' || explicit === 'reels') {
    return { contentType: 'reel', legacyType: 'reel' };
  }
  if (explicit === 'long_form' || explicit === 'theatre' || explicit === 'theater') {
    return { contentType: 'long_form', legacyType: 'long_form' };
  }
  if (explicit === 'home' || (destination && explicit === 'video')) {
    return { contentType: 'video', legacyType: 'home' };
  }
  if (explicit === 'photo' || explicit === 'image') {
    return { contentType: 'photo', legacyType: 'image' };
  }
  if (explicit === 'carousel') {
    return { contentType: 'carousel', legacyType: 'carousel' };
  }
  if (explicit === 'text') {
    return { contentType: 'text', legacyType: 'text' };
  }
  if (explicit === 'poll') {
    return { contentType: 'poll', legacyType: 'poll' };
  }

  const rawLegacyType = String(type || '').trim().toLowerCase();
  if (rawLegacyType === 'long_form' || rawLegacyType === 'theatre' || rawLegacyType === 'theater') {
    return { contentType: 'long_form', legacyType: 'long_form' };
  }
  if (rawLegacyType === 'home') {
    return { contentType: 'video', legacyType: 'home' };
  }
  if (rawLegacyType === 'reel' || rawLegacyType === 'reels') {
    return { contentType: 'reel', legacyType: 'reel' };
  }

  // Defaults ONLY when the user did not choose (no duration > 90s auto-override):
  if (ratio !== null && ratio >= LONG_FORM_MIN_RATIO) {
    return { contentType: 'long_form', legacyType: 'long_form' };
  }
  if (
    ratio !== null &&
    ratio <= REEL_MAX_RATIO &&
    (durationSec === null || durationSec <= REEL_MAX_DURATION_SEC) &&
    shareToReels !== false
  ) {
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
  if (ct) {
    return ct === 'reel';
  }

  const legacyType = String(post.type || '').toLowerCase();
  return legacyType === 'reel';
}

function isTheatrePost(post = {}) {
  if (!post) return false;
  const pt = String(post.post_type || post.postType || '').toLowerCase();
  if (pt === 'text' || pt === 'poll' || pt === 'photo') return false;

  const ct = String(post.content_type || '').toLowerCase();
  if (ct) {
    return ct === 'long_form';
  }

  const legacyType = String(post.type || '').toLowerCase();
  return legacyType === 'long_form';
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

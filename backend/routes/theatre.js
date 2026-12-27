'use strict';

const express = require('express');
const { pool: defaultPool } = require('../config/database');
const { resolveOptionalViewer } = require('../utils/visibility');

const router = express.Router();

const ALLOWED_EVENTS = new Set([
  'open',
  'close',
  'completion',
  'rewatch',
  'upnext_tap',
  'exit_early',
  'quality_change',
  'speed_change',
  'wellbeing_shown',
]);

const ALLOWED_EXIT_METHODS = new Set(['button', 'escape', 'swipe', 'upnext']);

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_EVENTS = 120;
const ipHits = new Map();

function resetRateLimits() {
  ipHits.clear();
}

function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function checkIpRateLimit(ip, now = Date.now()) {
  if (ipHits.size > 5000) {
    for (const [key, timestamps] of ipHits.entries()) {
      const fresh = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) ipHits.delete(key);
      else ipHits.set(key, fresh);
    }
  }

  const prev = ipHits.get(ip) || [];
  const recent = prev.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_EVENTS) {
    ipHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  return true;
}

function parsePositiveInt(raw) {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    const n = Number(raw.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

function parseFiniteNumberOrNull(raw) {
  if (raw === undefined || raw === null) {
    return { valid: true, value: null };
  }
  if (typeof raw === 'boolean' || typeof raw === 'object') {
    return { valid: false, value: null };
  }
  if (typeof raw === 'string' && raw.trim() === '') {
    return { valid: false, value: null };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return { valid: false, value: null };
  }
  return { valid: true, value: n };
}

function sanitizeShortString(raw, maxLen = 32) {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().slice(0, maxLen);
  return clean || undefined;
}

function sanitizeMeta(rawMeta) {
  if (!rawMeta || typeof rawMeta !== 'object' || Array.isArray(rawMeta)) {
    return {};
  }
  const out = {};

  const rawExit = sanitizeShortString(rawMeta.exit_method ?? rawMeta.exitMethod, 16);
  if (rawExit && ALLOWED_EXIT_METHODS.has(rawExit)) {
    out.exit_method = rawExit;
  }

  const qFrom = sanitizeShortString(rawMeta.quality_from ?? rawMeta.qualityFrom, 24);
  if (qFrom) out.quality_from = qFrom;

  const qTo = sanitizeShortString(rawMeta.quality_to ?? rawMeta.qualityTo, 24);
  if (qTo) out.quality_to = qTo;

  const speedRate = Number(rawMeta.speed_rate ?? rawMeta.speedRate);
  if (Number.isFinite(speedRate) && speedRate > 0 && speedRate <= 4) {
    out.speed_rate = speedRate;
  }

  const sessionSeconds = Number(rawMeta.session_seconds ?? rawMeta.watchedSeconds);
  if (Number.isFinite(sessionSeconds) && sessionSeconds >= 0 && sessionSeconds <= 86400) {
    out.session_seconds = Math.round(sessionSeconds * 1000) / 1000;
  }

  const completionPct = Number(rawMeta.completion_pct ?? rawMeta.completionPct);
  if (Number.isFinite(completionPct) && completionPct >= 0 && completionPct <= 1) {
    out.completion_pct = Math.round(completionPct * 10000) / 10000;
  }

  if (typeof (rawMeta.exit_early ?? rawMeta.exitEarly) === 'boolean') {
    out.exit_early = Boolean(rawMeta.exit_early ?? rawMeta.exitEarly);
  }

  const feedPos = parsePositiveInt(rawMeta.feed_position ?? rawMeta.feedPosition);
  if (feedPos !== null) out.feed_position = feedPos;
  else if (Number.isInteger(Number(rawMeta.feed_position ?? rawMeta.feedPosition)) && Number(rawMeta.feed_position ?? rawMeta.feedPosition) === 0) {
    out.feed_position = 0;
  }

  const fromPost = parsePositiveInt(rawMeta.from_post ?? rawMeta.fromPost);
  if (fromPost !== null) out.from_post = fromPost;

  const toPost = parsePositiveInt(rawMeta.to_post ?? rawMeta.toPost);
  if (toPost !== null) out.to_post = toPost;

  const railPosRaw = rawMeta.rail_position ?? rawMeta.railPosition;
  if (railPosRaw !== undefined && railPosRaw !== null && Number.isInteger(Number(railPosRaw)) && Number(railPosRaw) >= 0 && Number(railPosRaw) <= 50) {
    out.rail_position = Number(railPosRaw);
  }

  const wellbeingType = sanitizeShortString(rawMeta.type, 32);
  if (wellbeingType) {
    out.type = wellbeingType;
  }

  const wellbeingMinutes = Number(rawMeta.minutes);
  if (Number.isFinite(wellbeingMinutes) && wellbeingMinutes >= 0 && wellbeingMinutes <= 1440) {
    out.minutes = Math.round(wellbeingMinutes * 100) / 100;
  }

  return out;
}

router.post('/event', async (req, res) => {
  const clientIp = getClientIp(req);
  if (!checkIpRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Too many requests' });
  }

  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const postId = parsePositiveInt(body.postId);
  if (!postId) {
    return res.status(400).json({ error: 'Invalid postId' });
  }

  const event = typeof body.event === 'string' ? body.event.trim() : '';
  if (!ALLOWED_EVENTS.has(event)) {
    return res.status(400).json({ error: 'Invalid event' });
  }

  const parsedValue = parseFiniteNumberOrNull(body.value);
  if (!parsedValue.valid) {
    return res.status(400).json({ error: 'Invalid value' });
  }

  if (body.meta !== undefined && body.meta !== null && (typeof body.meta !== 'object' || Array.isArray(body.meta))) {
    return res.status(400).json({ error: 'Invalid meta' });
  }

  const safeMeta = sanitizeMeta(body.meta);
  const watchSeconds =
    Number.isFinite(safeMeta.session_seconds)
      ? Math.max(0, Math.round(safeMeta.session_seconds))
      : 0;

  const dbPool = (req.app && typeof req.app.get === 'function' ? req.app.get('db') : null) || defaultPool;

  let userId = null;
  try {
    const viewer = await resolveOptionalViewer(req, dbPool);
    if (viewer && Number.isInteger(Number(viewer.userId)) && Number(viewer.userId) > 0) {
      userId = Number(viewer.userId);
    }
  } catch {
    userId = null;
  }

  try {
    await dbPool.query(
      `INSERT INTO feed_events (user_id, post_id, event_type, watch_seconds, value, meta)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [userId, postId, event, watchSeconds, parsedValue.value, JSON.stringify(safeMeta)]
    );
  } catch {
    // Swallow DB constraints/schema rejections so telemetry never blocks or fails the client
  }

  return res.status(204).end();
});

router.ALLOWED_EVENTS = ALLOWED_EVENTS;
router.resetRateLimits = resetRateLimits;
router.sanitizeMeta = sanitizeMeta;

module.exports = router;

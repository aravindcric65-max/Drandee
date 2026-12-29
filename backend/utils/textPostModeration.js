'use strict';

/**
 * Shared text/caption moderation & rate limiting helpers.
 * Keeps video captions and text posts under the exact same moderation rules:
 * - Same profanity / abuse screening
 * - Same 3/min & 5/day sliding-window limiter shared with /api/upload
 * - 60s per-user duplicate post guard
 */

const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MINUTE_WINDOW_MS = 60 * 1000;
const MAX_POSTS_PER_MINUTE = 3;
const MAX_POSTS_PER_DAY = 5;
const DUPLICATE_WINDOW_MS = 60 * 1000;

// Basic profanity / hate / severe abuse list aligned with community guidelines
const BLOCKED_TERMS = [
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dickhead',
  'motherfucker',
  'nigger',
  'faggot',
  'retard',
  'kys',
  'kill yourself',
];

function createSharedPostLimiter({ now = () => Date.now() } = {}) {
  const userTimestamps = new Map();

  function pruneAndGet(userKey, currentMs) {
    const existing = userTimestamps.get(userKey) || [];
    const withinDay = existing.filter((ts) => currentMs - ts < DAY_WINDOW_MS);
    if (withinDay.length !== existing.length) {
      if (withinDay.length === 0) userTimestamps.delete(userKey);
      else userTimestamps.set(userKey, withinDay);
    }
    return withinDay;
  }

  return {
    check(userId) {
      const currentMs = now();
      const key = String(userId);
      const dayEvents = pruneAndGet(key, currentMs);
      const minEvents = dayEvents.filter((ts) => currentMs - ts < MINUTE_WINDOW_MS);

      if (minEvents.length >= MAX_POSTS_PER_MINUTE) {
        const retryAfterMs = Math.max(1, minEvents[0] + MINUTE_WINDOW_MS - currentMs);
        return {
          allowed: false,
          code: 'RATE_LIMITED_MINUTE',
          retryAfter: Math.max(1, Math.ceil(retryAfterMs / 1000)),
          message: 'Too many posts per minute. Please wait before retrying.',
        };
      }

      if (dayEvents.length >= MAX_POSTS_PER_DAY) {
        const retryAfterMs = Math.max(1, dayEvents[0] + DAY_WINDOW_MS - currentMs);
        return {
          allowed: false,
          code: 'RATE_LIMITED_DAY',
          retryAfter: Math.max(1, Math.ceil(retryAfterMs / 1000)),
          message: 'Daily post limit of 5 posts reached.',
        };
      }

      return { allowed: true };
    },

    record(userId) {
      const currentMs = now();
      const key = String(userId);
      const dayEvents = pruneAndGet(key, currentMs);
      dayEvents.push(currentMs);
      userTimestamps.set(key, dayEvents);
    },

    reset(userId) {
      if (userId !== undefined) userTimestamps.delete(String(userId));
      else userTimestamps.clear();
    },
  };
}

const sharedUploadAndPostLimiter = createSharedPostLimiter();

const recentTextPostCache = new Map(); // userId -> Array<{ normalized: string, ts: number }>

function normalizeTextForDuplicate(rawText, extraKey = '') {
  const base = String(rawText || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return extraKey ? `${base}||${extraKey}` : base;
}

function checkRecentDuplicateInMemory(userId, normalizedKey, currentMs = Date.now(), windowMs = DUPLICATE_WINDOW_MS) {
  if (!normalizedKey) return false;
  const key = String(userId);
  const existing = (recentTextPostCache.get(key) || []).filter((entry) => currentMs - entry.ts < windowMs);
  recentTextPostCache.set(key, existing);
  return existing.some((entry) => entry.normalized === normalizedKey);
}

function recordRecentTextPost(userId, normalizedKey, currentMs = Date.now()) {
  if (!normalizedKey) return;
  const key = String(userId);
  const existing = (recentTextPostCache.get(key) || []).filter((entry) => currentMs - entry.ts < DUPLICATE_WINDOW_MS);
  existing.push({ normalized: normalizedKey, ts: currentMs });
  recentTextPostCache.set(key, existing);
}

function clearRecentTextPosts(userId) {
  if (userId !== undefined) recentTextPostCache.delete(String(userId));
  else recentTextPostCache.clear();
}

function containsProfanity(text) {
  if (!text || typeof text !== 'string') return false;
  const normalized = text.toLowerCase();
  return BLOCKED_TERMS.some((term) => {
    if (term.includes(' ')) return normalized.includes(term);
    const re = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    return re.test(normalized);
  });
}

function moderatePostContent(fields = []) {
  const combined = fields
    .flatMap((item) => (Array.isArray(item) ? item : [item]))
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(' ');

  if (containsProfanity(combined)) {
    return { moderationStatus: 'removed', flagged: true };
  }
  return { moderationStatus: 'approved', flagged: false };
}

function extractHttpUrls(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/https?:\/\/[^\s<>()]+/gi) || [];
  return matches.map((u) => u.replace(/[.,!?;:)\]]+$/, ''));
}

function extractHashtags(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/#[A-Za-z0-9_]{1,40}/g) || [];
  const seen = new Set();
  const out = [];
  for (const raw of matches) {
    const clean = raw.slice(1).toLowerCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

module.exports = {
  createSharedPostLimiter,
  sharedUploadAndPostLimiter,
  normalizeTextForDuplicate,
  checkRecentDuplicateInMemory,
  recordRecentTextPost,
  clearRecentTextPosts,
  containsProfanity,
  moderatePostContent,
  extractHttpUrls,
  extractHashtags,
};

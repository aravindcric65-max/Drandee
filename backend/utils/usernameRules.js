'use strict';

const USERNAME_MIN = 3;
const USERNAME_MAX = 20;
const USERNAME_REGEX = /^[a-z0-9_]+$/;

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'drandee',
  'support',
  'help',
  'settings',
  'api',
  'about',
  'login',
  'signup',
  'register',
  'onboarding',
  'profile',
  'feed',
  'reels',
  'spotlight',
  'explore',
  'search',
  'notifications',
  'upload',
  'terms',
  'privacy',
  'faq',
  'grievance',
  'howitworks',
  'creator',
  'creators',
  'moderator',
  'mod',
  'staff',
  'team',
  'official',
  'system',
  'root',
  'null',
  'undefined',
  'me',
  'home',
  'tag',
  'tags',
  'audio',
  'u',
  'v',
  'post',
  'posts',
  'reel',
  'theatre',
  'user',
  'users',
  'hashtag',
  'auth',
]);

function normalizeUsername(raw) {
  return String(raw == null ? '' : raw).trim().toLowerCase();
}

function validateUsername(raw) {
  const clean = normalizeUsername(raw);
  if (!clean) {
    return { valid: false, reason: 'empty', error: 'Please enter a username.', normalized: clean };
  }
  if (clean.length < USERNAME_MIN || clean.length > USERNAME_MAX) {
    return {
      valid: false,
      reason: 'length',
      error: `Username must be ${USERNAME_MIN}-${USERNAME_MAX} characters.`,
      normalized: clean,
    };
  }
  if (!USERNAME_REGEX.test(clean)) {
    return {
      valid: false,
      reason: 'invalid_chars',
      error: 'Use lowercase letters, numbers, or underscores only.',
      normalized: clean,
    };
  }
  if (/^_|_$/.test(clean) || /_{2,}/.test(clean)) {
    return {
      valid: false,
      reason: 'invalid_chars',
      error: 'Cannot start/end with underscore or contain consecutive underscores.',
      normalized: clean,
    };
  }
  if (RESERVED_USERNAMES.has(clean)) {
    return {
      valid: false,
      reason: 'reserved',
      error: 'That username is reserved. Please choose another.',
      normalized: clean,
    };
  }
  return { valid: true, reason: null, error: null, normalized: clean };
}

function buildUsernameCandidates(rawBase, count = 8) {
  const cleanedStem = normalizeUsername(rawBase)
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 14) || 'creator';
  const stem = cleanedStem.length >= 2 ? cleanedStem : `${cleanedStem}1`;
  const suffixes = ['_1', '_2', '_3', '1', '_in', '_dr', '_hq', '_tv', '99', '_01'];
  const out = [];
  const seen = new Set();

  for (const sfx of suffixes) {
    const maxStemLen = USERNAME_MAX - sfx.length;
    const candidate = `${stem.slice(0, Math.max(2, maxStemLen))}${sfx}`;
    if (seen.has(candidate) || candidate === normalizeUsername(rawBase)) continue;
    if (validateUsername(candidate).valid) {
      seen.add(candidate);
      out.push(candidate);
      if (out.length >= count) break;
    }
  }
  return out;
}

async function findAvailableUsernameSuggestions(pool, rawBase, maxSuggestions = 3) {
  const candidates = buildUsernameCandidates(rawBase, 10);
  if (!pool || candidates.length === 0) return [];
  try {
    const res = await pool.query(
      `SELECT LOWER(username) AS uname FROM users WHERE LOWER(username) = ANY($1::text[])`,
      [candidates]
    );
    const taken = new Set((res.rows || []).map((r) => String(r.uname || '').toLowerCase()));
    return candidates.filter((c) => !taken.has(c)).slice(0, maxSuggestions);
  } catch (_) {
    return candidates.slice(0, maxSuggestions);
  }
}

module.exports = {
  USERNAME_MIN,
  USERNAME_MAX,
  USERNAME_REGEX,
  RESERVED_USERNAMES,
  normalizeUsername,
  validateUsername,
  buildUsernameCandidates,
  findAvailableUsernameSuggestions,
};

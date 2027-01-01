export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const USERNAME_REGEX = /^[a-z0-9_]+$/;

export const RESERVED_USERNAMES = new Set([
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

export function normalizeUsername(raw) {
  return String(raw == null ? '' : raw).trim().toLowerCase();
}

export function validateUsername(raw) {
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

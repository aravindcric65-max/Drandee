'use strict';

/**
 * Shared Safe URL & Redirect Validators (D3)
 *
 * Rejects javascript:, data:, vbscript:, file:, embedded credentials,
 * and open redirects outside same-origin relative paths.
 */

function isSafeHttpUrl(raw, { allowLocalDevRelative = false } = {}) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/[\r\n\0]/.test(trimmed)) return false;

  if (allowLocalDevRelative && (trimmed.startsWith('/media/') || trimmed.startsWith('/uploads/'))) {
    return !trimmed.includes('..');
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function isSafeRedirectPath(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/[\r\n\0\\]/.test(trimmed)) return false;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return false;
  // Disallow scheme injection like /https://evil.com only if malformed, ensure URL parses against localhost origin safely
  try {
    const parsed = new URL(trimmed, 'http://localhost.invalid');
    return parsed.origin === 'http://localhost.invalid';
  } catch {
    return false;
  }
}

function sanitizeControlChars(raw, maxLen = 2200) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

module.exports = {
  isSafeHttpUrl,
  isSafeRedirectPath,
  sanitizeControlChars,
};

/**
 * Open-redirect guard for post-login return URLs ("next" query parameter).
 *
 * Accepts ONLY same-origin relative paths starting with a single "/"
 * (rejecting "//", "/\", scheme-relative or absolute URLs, and control chars).
 */
export function getSafeRedirectPath(rawTarget, fallback = '/feed') {
  if (typeof rawTarget !== 'string') return fallback;
  const trimmed = rawTarget.trim();
  if (!trimmed) return fallback;

  // Reject anything not starting with a single "/" (blocks //evil.com, /\evil.com, https://, javascript:, etc.)
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }

  // Reject ASCII control characters / whitespace tricks without triggering no-control-regex
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return fallback;
    }
  }

  try {
    const sentinel = 'https://same-origin.invalid';
    const resolved = new URL(trimmed, sentinel);
    if (resolved.origin !== sentinel) {
      return fallback;
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Canonical SEO & public URL configuration.
 * Single source of truth for all public-facing URLs.
 * Import from here — never hardcode hostnames inside components.
 */

const RAW_SITE_URL = process.env.REACT_APP_SITE_URL || 'https://drandee.in';

// Canonical production origin (https, no trailing slash).
export const SITE_URL = RAW_SITE_URL.trim().replace(/\/+$/, '');
export const CANONICAL_ORIGIN = SITE_URL;

/**
 * Always returns `https://drandee.in + path` with NO trailing slash,
 * except the root `/` which stays `https://drandee.in/`.
 */
export function buildCanonical(rawPath = '/', baseUrl = SITE_URL) {
  const cleanBase = String(baseUrl || SITE_URL || 'https://drandee.in').trim().replace(/\/+$/, '');
  if (!rawPath) return `${cleanBase}/`;
  const str = String(rawPath).trim();
  if (/^https?:\/\//i.test(str)) {
    try {
      const parsed = new URL(str);
      const pathname = parsed.pathname.replace(/\/{2,}/g, '/');
      if (!pathname || pathname === '/') return `${parsed.origin}/`;
      return `${parsed.origin}${pathname.replace(/\/+$/, '')}`;
    } catch {
      return `${cleanBase}/`;
    }
  }
  const pathOnly = str.split('#')[0].split('?')[0].replace(/\/{2,}/g, '/');
  const withLead = pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
  if (withLead === '/') return `${cleanBase}/`;
  return `${cleanBase}${withLead.replace(/\/+$/, '')}`;
}

export function extractPostIdFromParam(rawId) {
  const match = String(rawId || '').trim().match(/^(\d+)(?:-|$)/);
  if (!match) return '';
  const num = parseInt(match[1], 10);
  return Number.isInteger(num) && num > 0 ? String(num) : '';
}

export function slugifyPostTitle(text, maxLen = 48) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/, '');
}

export function buildPostSlugPath(id, titleText = '', prefix = '/v') {
  const cleanId = extractPostIdFromParam(id);
  if (!cleanId) return '/';
  const slug = slugifyPostTitle(titleText);
  return slug ? `${prefix}/${cleanId}-${slug}` : `${prefix}/${cleanId}`;
}

export const SITE_HOST = (() => {
  try {
    return new URL(SITE_URL).host;
  } catch {
    return 'drandee.in';
  }
})();

// Build a canonical share URL for a post
export const postUrl = (id) => `${SITE_URL}/v/${encodeURIComponent(id)}`;

// Build a canonical profile URL
export const profileUrl = (usernameOrId) =>
  `${SITE_URL}/u/${encodeURIComponent(usernameOrId)}`;

// Build a canonical hashtag URL
export const tagUrl = (tag) => `${SITE_URL}/tag/${encodeURIComponent(tag)}`;

// Default OG image (1200x630)
export const DEFAULT_OG_IMAGE = `${SITE_URL}/og-image.png`;

/**
 * Return true only when running on the configured canonical production host
 * (e.g. drandee.in or www.drandee.in). Preview deployments and localhost return false.
 */
export function isProductionHost(hostname) {
  const host = (
    hostname !== undefined
      ? hostname
      : typeof window !== 'undefined'
        ? window.location.hostname
        : ''
  )
    .trim()
    .toLowerCase();

  if (!host) return false;
  const canonicalHost = SITE_HOST.toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '');
  return host === canonicalHost || host === `www.${canonicalHost}`;
}

/**
 * Validate a scanned profile QR URL and extract the profile identifier.
 * Accepts canonical profile/creator/u paths on the configured site host.
 */
export function extractProfileIdentifierFromUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!isProductionHost(parsed.hostname)) return null;
    const match = parsed.pathname.match(/^\/(?:profile|creator|u)\/([a-zA-Z0-9_-]+)\/?$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

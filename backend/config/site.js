'use strict';

/**
 * Canonical public site URL helper for backend routes, SEO metadata,
 * sitemap.xml, robots.txt, and crawler share previews.
 *
 * Uses SITE_URL as the primary configuration variable, with fallback to
 * legacy PUBLIC_BASE_URL for backward compatibility, defaulting to
 * https://drandee.in.
 */
function getSiteUrl() {
  const raw = process.env.SITE_URL || process.env.PUBLIC_BASE_URL || 'https://drandee.in';
  return String(raw).trim().replace(/\/+$/, '');
}

module.exports = { getSiteUrl };

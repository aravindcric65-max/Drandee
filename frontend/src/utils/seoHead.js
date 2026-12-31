import { SITE_URL, DEFAULT_OG_IMAGE, buildCanonical } from '../config/seo';

const BASE_URL = (SITE_URL || 'https://drandee.in').replace(/\/+$/, '');

export { buildCanonical };

function upsertMeta(attrName, attrValue, content) {
  if (typeof document === 'undefined' || content === undefined || content === null) return;
  const selector = `meta[${attrName}="${attrValue}"]`;
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', String(content));
}

function upsertCanonical(href) {
  if (typeof document === 'undefined' || !href) return;
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function setJsonLd(jsonLd) {
  if (typeof document === 'undefined') return;
  const existing = document.head.querySelectorAll('script[type="application/ld+json"][data-seo-ld="true"]');
  existing.forEach((node) => node.remove());
  if (!jsonLd) return;

  const items = Array.isArray(jsonLd) ? jsonLd : [jsonLd];
  items.filter(Boolean).forEach((entry) => {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute('data-seo-ld', 'true');
    script.textContent = JSON.stringify(entry);
    document.head.appendChild(script);
  });
}

function resolveCanonicalUrl(canonicalPath = '/') {
  return buildCanonical(canonicalPath, BASE_URL);
}

function resolveAbsoluteUrl(value, fallbackPath = '/') {
  if (!value) {
    const cleanPath = fallbackPath.startsWith('/') ? fallbackPath : `/${fallbackPath}`;
    return `${BASE_URL}${cleanPath}`;
  }
  if (/^https?:\/\//i.test(value)) return value;
  const clean = value.startsWith('/') ? value : `/${value}`;
  return `${BASE_URL}${clean}`;
}

/**
 * Dynamically updates <title>, canonical URL, meta description, robots,
 * Open Graph, Twitter Card, and page-specific JSON-LD in document.head.
 */
export function applySeoHead({
  title,
  description,
  canonicalPath = '/',
  image,
  type = 'website',
  noindex = false,
  robots = null,
  jsonLd = null,
} = {}) {
  if (typeof document === 'undefined') return;

  const resolvedTitle = title || 'Drandee — Creator Discovery Without Algorithmic Clutter';
  const resolvedDescription =
    description ||
    'Discover authentic voices and original creators without algorithmic clutter. Rank by authentic respect on Drandee.';
  const canonicalUrl = resolveCanonicalUrl(canonicalPath);
  const resolvedImage = resolveAbsoluteUrl(image || DEFAULT_OG_IMAGE || '/icon-512.png', '/icon-512.png');
  const robotsContent = robots
    ? String(robots)
    : noindex
      ? 'noindex, follow'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

  document.title = resolvedTitle;
  upsertCanonical(canonicalUrl);
  upsertMeta('name', 'description', resolvedDescription);
  upsertMeta('name', 'robots', robotsContent);

  upsertMeta('property', 'og:type', type);
  upsertMeta('property', 'og:title', resolvedTitle);
  upsertMeta('property', 'og:description', resolvedDescription);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', resolvedImage);
  upsertMeta('property', 'og:site_name', 'Drandee');

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', resolvedTitle);
  upsertMeta('name', 'twitter:description', resolvedDescription);
  upsertMeta('name', 'twitter:image', resolvedImage);

  setJsonLd(jsonLd);
}

export default applySeoHead;

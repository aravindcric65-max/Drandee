/**
 * useSeo — per-route client-side SEO hook.
 *
 * Sets <title>, meta description, canonical, og:*, twitter:*, robots on mount.
 * Restores defaults on unmount.
 */
import { useEffect } from 'react';
import { SITE_URL, DEFAULT_OG_IMAGE, isProductionHost } from '../config/seo';

const DEFAULT_TITLE = 'Drandee — Discover Talented Creators, Not Just Followers';
const DEFAULT_DESC  = 'Drandee is a creator discovery platform where talent, originality and community value matter more than follower count.';

function setMeta(selector, attr, value) {
  let el = document.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    const nameMatch = selector.match(/name="([^"]+)"/);
    const propMatch = selector.match(/property="([^"]+)"/);
    if (nameMatch)  { el.setAttribute('name',     nameMatch[1]); }
    if (propMatch)  { el.setAttribute('property', propMatch[1]); }
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

function setCanonical(href) {
  let el = document.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function useSeo({ title, description, path, robots }) {
  useEffect(() => {
    const canonicalUrl   = `${SITE_URL}${path}`;
    const ogImage        = DEFAULT_OG_IMAGE;
    const defaultRobots  = isProductionHost() ? 'index,follow' : 'noindex,nofollow';
    const resolvedRobots = isProductionHost() ? (robots || 'index,follow') : 'noindex,nofollow';

    document.title = title;
    setMeta('meta[name="description"]',         'content', description);
    setMeta('meta[name="robots"]',              'content', resolvedRobots);
    setCanonical(canonicalUrl);

    setMeta('meta[property="og:title"]',        'content', title);
    setMeta('meta[property="og:description"]',  'content', description);
    setMeta('meta[property="og:url"]',          'content', canonicalUrl);
    setMeta('meta[property="og:image"]',        'content', ogImage);
    setMeta('meta[property="og:type"]',         'content', 'website');

    setMeta('meta[name="twitter:title"]',       'content', title);
    setMeta('meta[name="twitter:description"]', 'content', description);
    setMeta('meta[name="twitter:image"]',       'content', ogImage);

    return () => {
      document.title = DEFAULT_TITLE;
      setMeta('meta[name="description"]',         'content', DEFAULT_DESC);
      setMeta('meta[name="robots"]',              'content', defaultRobots);
      setCanonical(`${SITE_URL}/`);
      setMeta('meta[property="og:title"]',        'content', DEFAULT_TITLE);
      setMeta('meta[property="og:description"]',  'content', DEFAULT_DESC);
      setMeta('meta[property="og:url"]',          'content', `${SITE_URL}/`);
      setMeta('meta[property="og:image"]',        'content', ogImage);
      setMeta('meta[property="og:type"]',         'content', 'website');
      setMeta('meta[name="twitter:title"]',       'content', DEFAULT_TITLE);
      setMeta('meta[name="twitter:description"]', 'content', DEFAULT_DESC);
      setMeta('meta[name="twitter:image"]',       'content', ogImage);
    };
  }, [title, description, path, robots]);
}

'use strict';

const express = require('express');
const dns = require('dns').promises;
const net = require('net');
const defaultAuthMiddleware = require('../middleware/auth');
const { createLimiter } = require('../utils/rateLimiters');

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const FETCH_TIMEOUT_MS = 3000; // 3s
const MAX_HTML_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0) return true; // 192.0.0.0/16 IETF / TEST-NET
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIpv6(ip) {
  const clean = ip.toLowerCase().split('%')[0];
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice(7);
    if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
  }
  // fc00::/7 (unique local fc../fd..) and fe80::/10 (link-local)
  if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
  if (/^fe[89ab][0-9a-f]/i.test(clean)) return true;
  return false;
}

function isBlockedIpAddress(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateIpv4(ip);
  if (kind === 6) return isPrivateIpv6(ip);
  return true;
}

async function assertSafePublicUrl(rawUrl, { lookupFn = (host) => dns.lookup(host, { all: true }) } = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw Object.assign(new Error('Valid http(s) URL required'), { statusCode: 400 });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw Object.assign(new Error('Invalid URL format'), { statusCode: 400 });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Only http and https URLs are supported'), { statusCode: 400 });
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) {
    throw Object.assign(new Error('Invalid hostname'), { statusCode: 400 });
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw Object.assign(new Error('Blocked host'), { statusCode: 403 });
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      throw Object.assign(new Error('Private IP addresses are blocked'), { statusCode: 403 });
    }
    return parsed;
  }

  let records = [];
  try {
    records = await lookupFn(hostname);
  } catch {
    throw Object.assign(new Error('Could not resolve hostname'), { statusCode: 400 });
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw Object.assign(new Error('Could not resolve hostname'), { statusCode: 400 });
  }

  for (const rec of records) {
    if (rec?.address && isBlockedIpAddress(rec.address)) {
      throw Object.assign(new Error('Host resolves to a blocked private IP'), { statusCode: 403 });
    }
  }

  return parsed;
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .trim();
}

function extractMetaTag(html, attrName, attrValue) {
  const re1 = new RegExp(
    `<meta[^>]*${attrName}=["']${attrValue}["'][^>]*content=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const m1 = re1.exec(html);
  if (m1?.[1]) return decodeHtmlEntities(m1[1]);

  const re2 = new RegExp(
    `<meta[^>]*content=["']([^"']*)["'][^>]*${attrName}=["']${attrValue}["'][^>]*>`,
    'i'
  );
  const m2 = re2.exec(html);
  if (m2?.[1]) return decodeHtmlEntities(m2[1]);
  return '';
}

function parseOpenGraph(html, pageUrl) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawTitle =
    extractMetaTag(html, 'property', 'og:title') ||
    extractMetaTag(html, 'name', 'twitter:title') ||
    (titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : '');

  const rawDescription =
    extractMetaTag(html, 'property', 'og:description') ||
    extractMetaTag(html, 'name', 'twitter:description') ||
    extractMetaTag(html, 'name', 'description');

  let rawImage =
    extractMetaTag(html, 'property', 'og:image') ||
    extractMetaTag(html, 'name', 'twitter:image') ||
    '';

  if (rawImage) {
    try {
      const resolved = new URL(rawImage, pageUrl);
      rawImage = resolved.protocol === 'http:' || resolved.protocol === 'https:' ? resolved.href : '';
    } catch {
      rawImage = '';
    }
  }

  const rawSite =
    extractMetaTag(html, 'property', 'og:site_name') ||
    pageUrl.hostname.replace(/^www\./i, '');

  return {
    title: rawTitle.slice(0, 160),
    description: rawDescription.slice(0, 280),
    image: rawImage || null,
    site: rawSite.slice(0, 80),
    url: pageUrl.href,
  };
}

function createLinkPreviewRouter(options = {}) {
  const router = express.Router();
  const auth = options.authMiddleware || defaultAuthMiddleware;
  const lookupFn = options.lookupFn || ((host) => dns.lookup(host, { all: true }));
  const fetchImpl = options.fetchImpl || global.fetch;
  const now = options.now || (() => Date.now());
  const cache = new Map(); // normalizedHref -> { data, expiresAt }

  const limiter =
    options.limiter ||
    createLimiter({
      windowMs: 60 * 1000,
      limit: 5,
      keyPrefix: 'link_preview',
      perUser: true,
      message: 'Too many link preview requests. Please wait a minute.',
    });

  router.get('/', auth, limiter, async (req, res) => {
    const rawUrl = req.query?.url;
    try {
      let currentUrl = await assertSafePublicUrl(rawUrl, { lookupFn });
      const cacheKey = currentUrl.href;
      const currentMs = now();
      const cached = cache.get(cacheKey);
      if (cached && cached.expiresAt > currentMs) {
        return res.json({ success: true, ...cached.data, cached: true });
      }

      if (typeof fetchImpl !== 'function') {
        return res.status(503).json({ success: false, error: 'Link preview unavailable' });
      }

      let response = null;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        try {
          response = await fetchImpl(currentUrl.href, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              Accept: 'text/html,application/xhtml+xml',
              'User-Agent': 'DrandeeLinkPreviewBot/1.0',
            },
          });
        } finally {
          clearTimeout(timer);
        }

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers?.get?.('location');
          if (!location) break;
          const nextHref = new URL(location, currentUrl.href).href;
          currentUrl = await assertSafePublicUrl(nextHref, { lookupFn });
          continue;
        }
        break;
      }

      if (!response || !response.ok) {
        return res.status(422).json({
          success: false,
          error: 'Unable to fetch link preview',
        });
      }

      const rawText = (await response.text()).slice(0, MAX_HTML_BYTES);
      const parsed = parseOpenGraph(rawText, currentUrl);

      cache.set(cacheKey, { data: parsed, expiresAt: currentMs + CACHE_TTL_MS });
      if (cache.size > 500) {
        const oldest = cache.keys().next().value;
        cache.delete(oldest);
      }

      return res.json({ success: true, ...parsed });
    } catch (err) {
      if (err?.name === 'AbortError') {
        return res.status(504).json({ success: false, error: 'Link preview timed out' });
      }
      const status = err?.statusCode || 400;
      return res.status(status).json({
        success: false,
        error: err?.message || 'Failed to generate link preview',
      });
    }
  });

  router._cache = cache;
  return router;
}

module.exports = createLinkPreviewRouter;
module.exports.createLinkPreviewRouter = createLinkPreviewRouter;
module.exports.assertSafePublicUrl = assertSafePublicUrl;
module.exports.isBlockedIpAddress = isBlockedIpAddress;
module.exports.parseOpenGraph = parseOpenGraph;

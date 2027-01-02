'use strict';

const fs = require('fs');
const path = require('path');
const { getSiteUrl } = require('../config/site');
const { normalizeMediaUrl } = require('./mediaUrl');
const { pool: defaultPool } = require('../config/database');
const { TTLCache } = require('./ttlCache');

const seoResponseCache = new TTLCache({ maxEntries: 200, defaultTtlMs: 45000 });
let cachedTemplate = { path: null, mtimeMs: 0, html: null };

const SR_ONLY_STYLE =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0';

const CRAWLER_UA_RE =
  /(googlebot|adsbot-google|mediapartners-google|google-inspectiontool|bingbot|msnbot|bingpreview|applebot|duckduckbot|baiduspider|yandexbot|slurp|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-web|anthropic-ai|perplexitybot|perplexity-user|cohere-ai|bytespider|ccbot|meta-externalagent|facebookexternalhit|facebot|twitterbot|linkedinbot|whatsapp|slackbot|discordbot|telegrambot|pinterest|embedly|quora|outbrain|vkshare|w3c_validator|lighthouse|chrome-lighthouse|pagespeed|gtmetrix|curl|wget|python-requests|httpie|node-fetch|undici|axios|go-http-client)/i;
const BROWSER_UA_RE = /(Mozilla\/|Chrome\/|Safari\/|Firefox\/|Edg\/|OPR\/)/i;

function isCrawlerOrBotRequest(req) {
  if (String(req?.query?.prerender || '') === '1') return true;
  const ua = String(req?.headers?.['user-agent'] || '').trim();
  if (!ua) return true;
  if (CRAWLER_UA_RE.test(ua)) return true;
  return !BROWSER_UA_RE.test(ua);
}

const DEFAULT_DEPLOY_LASTMOD = '2027-01-01T14:20:00.000Z';

function resolveDeployLastmodIso() {
  const fromEnv = String(process.env.SITE_LASTMOD || process.env.BUILD_TIMESTAMP || '').trim();
  if (fromEnv) {
    const parsed = Date.parse(fromEnv);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  const candidateFiles = [
    __filename,
    path.join(__dirname, '../../frontend/build/index.html'),
    path.join(__dirname, '../../frontend/index.html'),
    path.join(__dirname, '../../frontend/public/index.html'),
    path.join(__dirname, '../../frontend/src/pages/CreatorsInfo.jsx'),
  ];
  let latestMs = Date.parse(DEFAULT_DEPLOY_LASTMOD);
  for (const f of candidateFiles) {
    try {
      const stat = fs.statSync(f);
      if (stat && Number.isFinite(stat.mtimeMs) && stat.mtimeMs > latestMs) {
        latestMs = stat.mtimeMs;
      }
    } catch (_) {}
  }
  return new Date(latestMs).toISOString();
}

function pickMaxIsoDate(...candidates) {
  let bestMs = 0;
  for (const c of candidates) {
    if (!c) continue;
    const ms = Date.parse(String(c));
    if (Number.isFinite(ms) && ms > bestMs) bestMs = ms;
  }
  return bestMs > 0 ? new Date(bestMs).toISOString() : resolveDeployLastmodIso();
}

const CRAWLER_HEADER_HTML =
  '<header aria-label="Site navigation"><nav>' +
  '<a href="/">Drandee</a> ' +
  '<a href="/explore">Explore</a> ' +
  '<a href="/creators">For Creators</a> ' +
  '<a href="/search">Search</a>' +
  '</nav></header>';

const CRAWLER_FOOTER_HTML =
  '<footer aria-label="Footer navigation"><nav>' +
  '<a href="/explore">Explore</a> ' +
  '<a href="/creators">For Creators</a> ' +
  '<a href="/for-brands">For Brands</a> ' +
  '<a href="/how-it-works">How It Works</a> ' +
  '<a href="/about">About</a> ' +
  '<a href="/creator-guidelines">Creator Guidelines</a> ' +
  '<a href="/faq">FAQ</a> ' +
  '<a href="/terms">Terms</a> ' +
  '<a href="/privacy">Privacy</a>' +
  '</nav></footer>';

const NOINDEX_PATHS = new Set([
  '/settings',
  '/upload',
  '/notifications',
  '/messages',
  '/admin',
  '/login',
  '/onboarding',
  '/profile',
  '/feed',
  '/spotlight',
  '/analytics',
  '/creator/dashboard',
  '/creator/analytics',
  '/creator/top-posts',
  '/creator/audience',
]);

const EXCLUDED_SITEMAP_USERNAMES = new Set(['testuser', 'drandeeuser', 'drandreeuser']);

const SITEMAP_STATIC_PAGES = [
  { path: '/',                   priority: '1.0', changefreq: 'daily' },
  { path: '/explore',            priority: '0.9', changefreq: 'hourly' },
  { path: '/search',             priority: '0.6', changefreq: 'weekly' },
  { path: '/about',              priority: '0.7', changefreq: 'monthly' },
  { path: '/how-it-works',       priority: '0.7', changefreq: 'monthly' },
  { path: '/creators',           priority: '0.7', changefreq: 'monthly' },
  { path: '/for-brands',         priority: '0.6', changefreq: 'monthly' },
  { path: '/creator-guidelines', priority: '0.5', changefreq: 'yearly' },
  { path: '/faq',                priority: '0.6', changefreq: 'monthly' },
  { path: '/terms',              priority: '0.3', changefreq: 'yearly' },
  { path: '/privacy',            priority: '0.3', changefreq: 'yearly' },
];

function isExcludedSitemapUsername(username) {
  const clean = String(username || '').trim().toLowerCase();
  if (!clean) return true;
  if (EXCLUDED_SITEMAP_USERNAMES.has(clean)) return true;
  return /^(?:test[-_]?user|drandee[-_]?test|demo[-_]?user|dummy[-_]?user|fake[-_]?user)[0-9]*$/i.test(clean);
}

const STATIC_PAGE_META = {
  '/': {
    title: 'Drandee \u2014 Creator Discovery Without Algorithmic Clutter',
    description:
      'Discover authentic voices and original creators without algorithmic clutter. Earn Respects on Reels, Theatre videos, Photos, and Text on Drandee.',
    heading: 'Discover Talent. Not Just Followers.',
    summary:
      'Drandee is a merit-first creator discovery platform where rank is earned through community Respects rather than follower count.',
    markdownPath: null,
  },
  '/explore': {
    title: 'Explore Drandee | Trending Reels, Theatre Videos & Topics',
    description:
      'Explore trending Reels, long-form Theatre videos, active hashtags, and emerging creators earning Respects across Drandee.',
    heading: 'Explore Drandee',
    summary:
      'Browse trending Reels, long-form Theatre picks, multilingual hashtags, and rising creators ranked by community Respects.',
    markdownPath: null,
  },
  '/search': {
    title: 'Search Drandee | Find Creators, Reels, Theatre & Hashtags',
    description:
      'Search Drandee across Tamil, Hindi, English, and more for Reels, Theatre videos, photos, text posts, creators, and hashtags.',
    heading: 'Search Drandee',
    summary:
      'Multilingual search across Reels, Theatre, Photos, Text posts, Creators, and Hashtags with saved searches and operators.',
    markdownPath: null,
  },
  '/theatre': {
    title: 'Drandee Theatre | Long-Form Landscape Creator Videos',
    description:
      'Watch long-form widescreen videos, documentaries, breakdowns, and creator series on Drandee Theatre.',
    heading: 'Drandee Theatre',
    summary:
      'Long-form 16:9 widescreen videos published intentionally to Drandee Theatre.',
    markdownPath: null,
  },
  '/reels': {
    title: 'Drandee Reels | Short-Form Vertical Videos Ranked by Respect',
    description:
      'Watch vertical short-form Reels ranked by community Respects rather than ad spend or follower count on Drandee.',
    heading: 'Drandee Reels',
    summary:
      'Short-form vertical Reels crafted by independent creators and discovered through authentic Respects.',
    markdownPath: null,
  },
  '/about': {
    title: 'About Drandee | Creator Discovery Ranked by Respect',
    description:
      'Learn what Drandee is, why it was built, and how a respect-based ranking system puts genuine creative skill at the centre of discovery.',
    heading: 'About Drandee',
    summary:
      'Drandee is a creator discovery platform where rank is earned through respect, not follower counts.',
    markdownPath: '/about.md',
  },
  '/how-it-works': {
    title: 'How Drandee Works | Respects, Ranks & Discovery Feed',
    description:
      'Understand how Drandee ranks creators through respects, how the discovery feed works, and how you can grow your rank by posting consistently.',
    heading: 'How Drandee Works',
    summary:
      'Drandee ranks creators by the respects their posts earn. Post consistently, earn respects, and rise through 10 named levels from Newcomer to Legend.',
    markdownPath: '/how-it-works.md',
  },
  '/creators': {
    title: 'Drandee for Creators | Merit-First Reach Without Follower Gates',
    description:
      'Publish vertical Reels, widescreen Theatre films, photo carousels, and text posts on Drandee and grow your rank through genuine Respects.',
    heading: 'Drandee for Creators',
    summary:
      'Built for independent creators: publish directly to Reels or Theatre, retain ownership, and earn Respects from real viewers.',
    markdownPath: '/creators.md',
  },
  '/for-brands': {
    title: 'Drandee for Brands | Partner With High-Respect Talent Early',
    description:
      'Discover credible creators verified by real Respects and niche strength rather than vanity follower metrics on Drandee.',
    heading: 'Drandee for Brands',
    summary:
      'Find authentic creator voices across regional Indian and global niches using verified Respects and topic strength.',
    markdownPath: '/for-brands.md',
  },
  '/creator-guidelines': {
    title: 'Creator Guidelines & Content Rules | Drandee Platform',
    description:
      'Read the Drandee creator guidelines: what you can post, what is not allowed, how content is reported, and how moderation decisions are made.',
    heading: 'Creator Guidelines',
    summary:
      'Rules for posting on Drandee: share original work, respect others, and report violations using the in-app report menu.',
    markdownPath: '/creator-guidelines.md',
  },
  '/faq': {
    title: 'Drandee FAQ | Accounts, Ranks, Respects & Support Help',
    description:
      'Answers to common questions about Drandee: accounts, respects, creator ranks, the discovery feed, privacy, reporting, and how to contact support.',
    heading: 'Drandee FAQ',
    summary:
      'Common questions about Drandee: accounts, respects, creator ranks, the discovery feed, privacy, reporting, and how to contact support.',
    markdownPath: '/faq.md',
  },
  '/terms': {
    title: 'Terms of Service | Drandee',
    description:
      'Read the Drandee Terms of Service \u2014 the rules that govern your use of the platform.',
    heading: 'Terms of Service',
    summary: 'The terms that govern your use of Drandee.',
    markdownPath: null,
  },
  '/privacy': {
    title: 'Privacy Policy | Drandee',
    description:
      'Read the Drandee Privacy Policy \u2014 how we collect, use and protect your data.',
    heading: 'Privacy Policy',
    summary: 'How Drandee collects, uses and protects your data.',
    markdownPath: null,
  },
  '/grievance': {
    title: 'Grievance Officer | Drandee',
    description:
      "Contact the Drandee Grievance Officer for complaints under India's IT Rules 2021 and DPDP Act 2023.",
    heading: 'Grievance Officer',
    summary: 'Contact details and procedure for the Drandee Grievance Officer.',
    markdownPath: null,
  },
  '/support': {
    title: 'Help & Support | Drandee',
    description: 'Get help with Drandee. Contact our support team.',
    heading: 'Help & Support',
    summary: 'Get help with Drandee.',
    markdownPath: null,
  },
};

const MARKDOWN_PAGES = {
  '/about.md': `# About Drandee\n\nDrandee is a creator discovery platform where rank is earned through community **Respects**, not follower counts.\n\n- Website: https://drandee.in/\n- Explore: https://drandee.in/explore\n- How it works: https://drandee.in/how-it-works\n- Creators: https://drandee.in/creators\n`,
  '/how-it-works.md': `# How Drandee Works\n\n1. Publish Reels, Theatre videos, Photos, or Text posts.\n2. Earn Respects from viewers who value original craft.\n3. Rise from Newcomer to Legend across 10 earned ranks.\n`,
  '/creators.md': `# Drandee for Creators\n\nPublish short-form vertical Reels or long-form 16:9 Theatre videos without minimum follower gates.\n\n- Search in English, Tamil, Hindi, and mixed scripts: https://drandee.in/search\n- Explore trending creators: https://drandee.in/explore\n`,
  '/for-brands.md': `# Drandee for Brands\n\nDiscover authentic creators verified by community Respects and niche strength instead of inflated vanity counts.\n\n- Explore niches & tags: https://drandee.in/explore\n- Search creators: https://drandee.in/search\n`,
  '/creator-guidelines.md': `# Creator Guidelines\n\nPublish original work, respect fellow creators, and keep content compliant with Drandee safety standards.\n`,
  '/faq.md': `# Drandee FAQ\n\n## What are Respects?\nRespects measure intentional appreciation for authentic creator work.\n\n## What is Theatre vs Reels?\nCreators choose Reels for vertical short-form clips or Theatre for long-form landscape videos.\n`,
};

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
    .replace(/[\r\n\t]/g, ' ');
}

function escapeXml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildPlainHeading(text, maxLen = 150) {
  if (!text) return '';
  const stripped = String(text)
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return '';
  if (stripped.length <= maxLen) return stripped;
  const limit = Math.max(1, maxLen - 1);
  const slice = stripped.substring(0, limit);
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace > limit * 0.6) return slice.substring(0, lastSpace) + '…';
  return slice + '…';
}

function truncateDescription(text, maxLen = 155) {
  if (!text) return '';
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.substring(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace > maxLen * 0.6) return slice.substring(0, lastSpace) + '…';
  return slice + '…';
}

function formatIsoDuration(seconds, durationMs) {
  const sec = Number(seconds) > 0
    ? Math.round(Number(seconds))
    : Number(durationMs) > 0
      ? Math.round(Number(durationMs) / 1000)
      : 0;
  if (!Number.isFinite(sec) || sec <= 0) return undefined;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (mins > 0 && rem > 0) return `PT${mins}M${rem}S`;
  if (mins > 0) return `PT${mins}M`;
  return `PT${rem}S`;
}

function replaceMetaContent(html, attrName, attrValue, newContent) {
  const safeVal = String(attrValue || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<meta\\s+[^>]*${attrName}=["']${safeVal}["'][^>]*\\scontent=["'][^"']*["'][^>]*\\/?>`, 'gi');
  return html.replace(pattern, `<meta ${attrName}="${attrValue}" content="${newContent}" />`);
}

function getSupabasePreconnectOrigin() {
  try {
    const raw = String(process.env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '');
    if (!raw) return null;
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

function buildCanonical(rawPath = '/', baseUrl = getSiteUrl()) {
  const cleanBase = String(baseUrl || 'https://drandee.in').trim().replace(/\/+$/, '');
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

function buildBreadcrumbList(baseUrl, crumbs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: c.name,
      item: buildCanonical(c.path, baseUrl),
    })),
  };
}

function buildSiteWideJsonLd(baseUrl) {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Drandee',
      url: `${baseUrl}/`,
      logo: `${baseUrl}/logo192.png?v=3`,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Drandee',
      url: `${baseUrl}/`,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${baseUrl}/search?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  ];
}

function loadTemplateHtml() {
  let indexPath = path.join(__dirname, '../../frontend/build/index.html');
  if (!fs.existsSync(indexPath)) {
    indexPath = path.join(__dirname, '../../frontend/index.html');
  }
  if (!fs.existsSync(indexPath)) {
    indexPath = path.join(__dirname, '../../frontend/public/index.html');
  }
  if (!fs.existsSync(indexPath)) {
    return null;
  }
  try {
    const stat = fs.statSync(indexPath);
    if (
      cachedTemplate.html &&
      cachedTemplate.path === indexPath &&
      cachedTemplate.mtimeMs === stat.mtimeMs
    ) {
      return cachedTemplate.html;
    }
    const html = fs.readFileSync(indexPath, 'utf8');
    cachedTemplate = { path: indexPath, mtimeMs: stat.mtimeMs, html };
    return html;
  } catch {
    return fs.readFileSync(indexPath, 'utf8');
  }
}

const V_POST_ROUTE_RE = /^\/v\/(\d+)(?:-[^/]+)?\/?$/;
const POST_ROUTE_RE = /^\/post\/(\d+)(?:-[^/]+)?\/?$/;
const REEL_ROUTE_RE = /^\/reel\/(\d+)(?:-[^/]+)?\/?$/;
const CREATOR_ROUTE_RE = /^\/(creator|u)\/([^/]+)\/?$/;
const TAG_ROUTE_RE = /^\/tag\/([^/]+)\/?$/;

async function resolvePrerenderContext(req, db, baseUrl) {
  const rawPath = req.path || '/';
  const reqPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const staticMeta = STATIC_PAGE_META[reqPath];
  const vMatch = V_POST_ROUTE_RE.exec(rawPath);
  const postMatch = POST_ROUTE_RE.exec(rawPath);
  const reelMatch = REEL_ROUTE_RE.exec(rawPath);
  const entityMatch = vMatch || postMatch || reelMatch;
  const entityPrefix = vMatch ? '/v' : postMatch ? '/post' : reelMatch ? '/reel' : null;
  const matchedEntityId = entityMatch ? parseInt(entityMatch[1], 10) : null;

  const isVideoPreview = Boolean(vMatch);
  const isPost = Boolean(postMatch);
  const isReel = Boolean(reelMatch);
  const creatorMatch = !NOINDEX_PATHS.has(reqPath) ? CREATOR_ROUTE_RE.exec(reqPath) : null;
  const isCreator = Boolean(creatorMatch);
  const tagMatch = TAG_ROUTE_RE.exec(reqPath);
  const isTag = Boolean(tagMatch);
  const isExplicitNoindex =
    NOINDEX_PATHS.has(reqPath) ||
    reqPath.startsWith('/admin/') ||
    reqPath.startsWith('/messages/');
  const isRecognisedDeepPrefix =
    reqPath === '/v' || reqPath.startsWith('/v/') ||
    reqPath === '/post' || reqPath.startsWith('/post/') ||
    reqPath === '/reel' || reqPath.startsWith('/reel/') ||
    reqPath === '/u' || reqPath.startsWith('/u/') ||
    reqPath === '/creator' || (reqPath.startsWith('/creator/') && !NOINDEX_PATHS.has(reqPath)) ||
    reqPath === '/tag' || reqPath.startsWith('/tag/');

  let statusCode = 200;
  let title = staticMeta?.title || 'Drandee \u2014 Creator Discovery Without Algorithmic Clutter';
  let heading = staticMeta?.heading || 'Discover Talent. Not Just Followers.';
  let description = staticMeta?.description || 'Discover authentic creators ranked by Respects on Drandee.';
  let imageUrl = `${baseUrl}/og-image.png`;
  let ogUrl = (entityPrefix && Number.isInteger(matchedEntityId) && matchedEntityId > 0)
    ? buildCanonical(`${entityPrefix}/${matchedEntityId}`, baseUrl)
    : buildCanonical(reqPath, baseUrl);
  let ogType = 'website';
  let allowIndex = !isExplicitNoindex;
  let allowCanonical = true;
  let robotsDirective = allowIndex ? null : 'noindex, follow';
  let markdownPath = staticMeta?.markdownPath || null;
  const jsonLdEntries = [];
  let semanticBodyHtml = '';

  const applyNotFound = (message, notFoundTitle = 'Not Found | Drandee') => {
    statusCode = 404;
    allowIndex = false;
    allowCanonical = false;
    robotsDirective = 'noindex, nofollow';
    title = notFoundTitle;
    heading = 'Not Found';
    description = message;
    jsonLdEntries.length = 0;
    semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(message)}</p><nav><a href="/explore">Explore Drandee</a> <a href="/">Home</a></nav></main>`;
  };

  if (isExplicitNoindex) {
    const cleanLabel = reqPath.replace(/^\//, '').split('/')[0] || 'Page';
    const labelCap = cleanLabel.charAt(0).toUpperCase() + cleanLabel.slice(1);
    title = `${labelCap} | Drandee`;
    heading = labelCap;
    description = `${labelCap} on Drandee.`;
    semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(description)}</p><nav><a href="/explore">Explore</a> <a href="/">Home</a></nav></main>`;
  } else if (reqPath === '/') {
    jsonLdEntries.push(...buildSiteWideJsonLd(baseUrl));
    let creatorsHtml = '';
    let tagsHtml = '';
    try {
      const [uRes, tRes] = await Promise.all([
        db.query(
          `SELECT username, name FROM users
           WHERE (is_protected = false OR is_protected IS NULL)
             AND (account_status IS NULL OR account_status = 'ACTIVE')
             AND username IS NOT NULL AND username != ''
           ORDER BY COALESCE(respect_score, 0) DESC, id DESC LIMIT 6`
        ).catch(() => ({ rows: [] })),
        db.query(
          `SELECT TRIM(LEADING '#' FROM pt) AS tag_name, COUNT(*)::int AS cnt
           FROM posts p
           LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
           CROSS JOIN LATERAL unnest(COALESCE(p.tags, ARRAY[]::text[])) AS pt
           WHERE p.is_deleted = false AND (p.is_private IS NOT TRUE)
             AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
             AND (u.is_protected = false OR u.is_protected IS NULL)
             AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
           GROUP BY TRIM(LEADING '#' FROM pt)
           ORDER BY cnt DESC LIMIT 6`
        ).catch(() => ({ rows: [] })),
      ]);
      if (uRes.rows?.length) {
        creatorsHtml = `<ul>${uRes.rows.map((u) => `<li><a href="/u/${encodeURIComponent(u.username)}">${escapeHtml(u.name || u.username)} (@${escapeHtml(u.username)})</a></li>`).join(' ')}</ul>`;
      }
      if (tRes.rows?.length) {
        tagsHtml = `<ul>${tRes.rows.map((t) => `<li><a href="/tag/${encodeURIComponent(t.tag_name)}">#${escapeHtml(t.tag_name)}</a></li>`).join(' ')}</ul>`;
      }
    } catch (_) {}

    semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(description)}</p><nav><a href="/login">Join as a Creator</a> <a href="/explore">Explore</a> <a href="/creators">For Creators</a> <a href="/for-brands">For Brands</a> <a href="/how-it-works">How It Works</a> <a href="/about">About</a> <a href="/creator-guidelines">Guidelines</a> <a href="/faq">FAQ</a> <a href="/search">Search</a></nav>${creatorsHtml}${tagsHtml}</main>`;
  } else if (reqPath === '/explore') {
    ogType = 'website';
    ogUrl = buildCanonical('/explore', baseUrl);
    jsonLdEntries.push({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Explore Drandee',
      description,
      url: ogUrl,
    });
    jsonLdEntries.push(buildBreadcrumbList(baseUrl, [
      { name: 'Home', path: '/' },
      { name: 'Explore', path: '/explore' },
    ]));
    let exploreCreatorsHtml = '';
    let exploreTagsHtml = '';
    let explorePostsHtml = '';
    try {
      const [uRes, tRes, pRes] = await Promise.all([
        db.query(
          `SELECT username, name FROM users
           WHERE (is_protected = false OR is_protected IS NULL)
             AND (account_status IS NULL OR account_status = 'ACTIVE')
             AND username IS NOT NULL AND username != ''
           ORDER BY COALESCE(respect_score, 0) DESC, id DESC LIMIT 6`
        ).catch(() => ({ rows: [] })),
        db.query(
          `SELECT TRIM(LEADING '#' FROM pt) AS tag_name, COUNT(*)::int AS cnt
           FROM posts p
           LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
           CROSS JOIN LATERAL unnest(COALESCE(p.tags, ARRAY[]::text[])) AS pt
           WHERE p.is_deleted = false AND (p.is_private IS NOT TRUE)
             AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
             AND (u.is_protected = false OR u.is_protected IS NULL)
             AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
           GROUP BY TRIM(LEADING '#' FROM pt)
           ORDER BY cnt DESC LIMIT 8`
        ).catch(() => ({ rows: [] })),
        db.query(
          `SELECT p.id, p.caption, p.content_type
           FROM posts p
           LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
           WHERE p.is_deleted = false AND (p.is_private IS NOT TRUE)
             AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
             AND (u.is_protected = false OR u.is_protected IS NULL)
             AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
           ORDER BY COALESCE(p.total_respects, 0) DESC, p.created_at DESC LIMIT 6`
        ).catch(() => ({ rows: [] })),
      ]);
      if (uRes.rows?.length) {
        exploreCreatorsHtml = `<section><h2>Creators</h2><ul>${uRes.rows.map((u) => `<li><a href="/u/${encodeURIComponent(u.username)}">${escapeHtml(u.name || u.username)} (@${escapeHtml(u.username)})</a></li>`).join('')}</ul></section>`;
      }
      if (tRes.rows?.length) {
        exploreTagsHtml = `<section><h2>Trending Hashtags</h2><ul>${tRes.rows.map((t) => `<li><a href="/tag/${encodeURIComponent(t.tag_name)}">#${escapeHtml(t.tag_name)}</a></li>`).join('')}</ul></section>`;
      }
      if (pRes.rows?.length) {
        explorePostsHtml = `<section><h2>Featured Posts</h2><ul>${pRes.rows.map((p) => `<li><a href="/post/${encodeURIComponent(String(p.id))}">${escapeHtml(truncateDescription(p.caption || `Post #${p.id}`, 90))}</a></li>`).join('')}</ul></section>`;
      }
    } catch (_) {}
    semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(description)}</p><nav><a href="/">Home</a> <a href="/reels">Reels</a> <a href="/theatre">Theatre</a> <a href="/search">Search</a></nav>${exploreTagsHtml}${exploreCreatorsHtml}${explorePostsHtml}</main>`;
  } else if (reqPath === '/search' || reqPath === '/theatre' || reqPath === '/reels') {
    const q = req.query || {};
    const hasSearchParams =
      reqPath === '/search' &&
      Boolean(
        String(q.q || '').trim() ||
        String(q.sort || '').trim() ||
        String(q.date || '').trim() ||
        String(q.duration || '').trim() ||
        String(q.type || '').trim() ||
        (String(q.tab || '').trim() && String(q.tab).trim().toLowerCase() !== 'all')
      );
    if (hasSearchParams) {
      allowIndex = false;
      robotsDirective = 'noindex, follow';
      const cleanQ = String(q.q || '').trim();
      title = cleanQ ? `${cleanQ} \u2014 Search Drandee` : 'Search Drandee | Filtered Results';
    }
    jsonLdEntries.push(...buildSiteWideJsonLd(baseUrl));
    if (reqPath !== '/search') {
      jsonLdEntries.push({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: heading,
        description,
        url: ogUrl,
      });
    }
    semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(description)}</p><nav><a href="/explore">Explore</a> <a href="/about">About</a></nav></main>`;
  } else if (staticMeta) {
    jsonLdEntries.push(buildBreadcrumbList(baseUrl, [
      { name: 'Home', path: '/' },
      { name: staticMeta.heading, path: reqPath },
    ]));
    semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(staticMeta.summary)}</p><nav><a href="/">Home</a> <a href="/explore">Explore</a> <a href="/creators">Creators</a> <a href="/for-brands">For Brands</a></nav></main>`;
  } else if (isTag) {
    const rawId = req.params?.id || reqPath.slice('/tag/'.length);
    const cleanTag = decodeURIComponent(String(rawId || '')).replace(/^#+/, '').trim().toLowerCase();
    if (!cleanTag) {
      applyNotFound('Tag not found on Drandee.');
    } else {
      let tagCount = null;
      let tagExists = false;
      const escapedTagRegex = escapeRegExp(cleanTag);
      const hashtagTextRegex = `(^|[^[:alnum:]_])#${escapedTagRegex}($|[^[:alnum:]_])`;
      try {
        const [tagCountRes, hashtagsRowRes] = await Promise.all([
          db.query(
            `SELECT
               COUNT(*) FILTER (
                 WHERE p.is_deleted = false
                   AND (p.is_private IS NOT TRUE)
                   AND (p.status IS NULL OR LOWER(p.status) = 'ready')
                   AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
                   AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
                   AND (u.is_protected = false OR u.is_protected IS NULL)
                   AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
               )::int AS cnt,
               COUNT(*)::int AS total_cnt
             FROM posts p
             LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
             WHERE (
               EXISTS (
                 SELECT 1 FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) AS pt
                 WHERE LOWER(TRIM(LEADING '#' FROM pt)) = LOWER($1)
               )
               OR COALESCE(p.caption, '') ~* $2
               OR COALESCE(p.text_body, '') ~* $2
               OR COALESCE(p.overlay_text, '') ~* $2
               OR LOWER(COALESCE(p.category, '')) = LOWER($1)
             )`,
            [cleanTag, hashtagTextRegex]
          ).catch(() =>
            db.query(
              `SELECT
                 COUNT(*) FILTER (
                   WHERE p.is_deleted = false
                     AND (p.is_private IS NOT TRUE)
                     AND (p.status IS NULL OR LOWER(p.status) = 'ready')
                     AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
                     AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
                     AND (u.is_protected = false OR u.is_protected IS NULL)
                     AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
                 )::int AS cnt,
                 COUNT(*)::int AS total_cnt
               FROM posts p
               LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
               WHERE (
                 EXISTS (
                   SELECT 1 FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) AS pt
                   WHERE LOWER(TRIM(LEADING '#' FROM pt)) = LOWER($1)
                 )
                 OR COALESCE(p.caption, '') ~* $2
                 OR COALESCE(p.text_body, '') ~* $2
               )`,
              [cleanTag, hashtagTextRegex]
            )
          ),
          db.query(
            `SELECT 1 FROM hashtags WHERE LOWER(LTRIM(TRIM(tag), '#')) = LOWER($1) LIMIT 1`,
            [cleanTag]
          ).catch(() => ({ rows: [] })),
        ]);
        if (tagCountRes?.rows?.length > 0 && tagCountRes.rows[0].cnt !== undefined) {
          const row = tagCountRes.rows[0];
          tagCount = Number(row.cnt);
          const anyPostUsedTag = row.total_cnt !== undefined ? Number(row.total_cnt) > 0 : tagCount > 0;
          const inHashtagsTable = (hashtagsRowRes?.rows?.length || 0) > 0;
          tagExists = tagCount > 0 || anyPostUsedTag || inHashtagsTable || KNOWN_DISCOVERY_TAGS.has(cleanTag);
        } else if ((hashtagsRowRes?.rows?.length || 0) > 0 || KNOWN_DISCOVERY_TAGS.has(cleanTag)) {
          tagExists = true;
        }
      } catch (_) {}

      if (tagCount === 0 && !tagExists) {
        applyNotFound(`No public posts found for #${cleanTag} on Drandee.`);
      } else {
        const isEmptyTag = tagCount === 0 && tagExists;
        title = isEmptyTag
          ? `#${cleanTag} Posts & Creators | Drandee`
          : `#${cleanTag} Creators & Posts | Drandee`;
        heading = `#${cleanTag} on Drandee`;
        description = isEmptyTag
          ? `Browse #${cleanTag} posts and creators on Drandee.`
          : `Explore #${cleanTag} videos, photos, and authentic creators ranked by Respects on Drandee.`;
        ogUrl = buildCanonical(`/tag/${encodeURIComponent(cleanTag)}`, baseUrl);
        allowIndex = true;
        allowCanonical = true;
        robotsDirective = null;
        jsonLdEntries.push({
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `#${cleanTag} on Drandee`,
          description,
          url: ogUrl,
        });
        jsonLdEntries.push(buildBreadcrumbList(baseUrl, [
          { name: 'Home', path: '/' },
          { name: 'Explore', path: '/explore' },
          { name: `#${cleanTag}`, path: `/tag/${encodeURIComponent(cleanTag)}` },
        ]));
        let relatedTags = [];
        try {
          const relRes = await db.query(
            `SELECT TRIM(LEADING '#' FROM pt) AS tag_name, COUNT(*)::int AS cnt
             FROM posts p
             CROSS JOIN LATERAL unnest(COALESCE(p.tags, ARRAY[]::text[])) AS pt
             WHERE p.is_deleted = false AND (p.is_private IS NOT TRUE)
               AND LOWER(TRIM(LEADING '#' FROM pt)) != LOWER($1)
             GROUP BY TRIM(LEADING '#' FROM pt)
             ORDER BY cnt DESC LIMIT 4`,
            [cleanTag]
          ).catch(() => ({ rows: [] }));
          relatedTags = (relRes?.rows || [])
            .map((r) => String(r.tag_name || '').trim().toLowerCase())
            .filter((t) => t && t !== cleanTag);
        } catch (_) {}
        for (const fallbackTag of ['filmmaking', 'music', 'design', 'tamil']) {
          if (relatedTags.length >= 3) break;
          if (fallbackTag !== cleanTag && !relatedTags.includes(fallbackTag)) {
            relatedTags.push(fallbackTag);
          }
        }
        const relatedHtml = relatedTags
          .slice(0, 3)
          .map((t) => `<li><a href="/tag/${encodeURIComponent(t)}">#${escapeHtml(t)}</a></li>`)
          .join(' ');
        const bodyLead = isEmptyTag
          ? `No posts for #${cleanTag} yet. Explore trending topics.`
          : description;
        semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(bodyLead)}</p><nav><a href="/explore">Explore Drandee</a> <a href="/">Home</a></nav><ul>${relatedHtml}</ul></main>`;
      }
    }
  } else if (isVideoPreview || isPost || isReel) {
    const idNum = matchedEntityId;
    if (!Number.isInteger(idNum) || idNum <= 0) {
      applyNotFound('This post could not be found on Drandee.', 'Post not found | Drandee');
    } else {
      ogUrl = buildCanonical(`${entityPrefix}/${idNum}`, baseUrl);
      try {
        const postResult = await db.query(
          `SELECT p.id, p.caption, p.text_body, p.image_url, p.thumbnail_url, p.video_url,
                  p.content_type, p.post_type, p.type, p.duration, p.duration_ms,
                  p.created_at, p.status, p.scheduled_at, p.is_private, p.is_deleted,
                  p.moderation_status, p.creator_name, p.creator_id,
                  COALESCE(p.total_respects, 0) AS total_respects,
                  COALESCE(p.watch_count, 0) AS watch_count,
                  COALESCE(p.comment_count, 0) AS comment_count,
                  u.name AS owner_name, u.username AS owner_username,
                  u.is_protected, u.account_status
           FROM posts p
           LEFT JOIN users u ON u.id = COALESCE(p.creator_id, p.user_id)
           WHERE p.id = $1
           LIMIT 1`,
          [idNum]
        );
        if (postResult.rows.length === 0) {
          applyNotFound('This post does not exist or has been removed on Drandee.', 'Post not found | Drandee');
        } else {
          const post = postResult.rows[0];
          const isScheduledFuture = post.scheduled_at && new Date(post.scheduled_at).getTime() > Date.now();
          const isReady = !post.status || String(post.status).toLowerCase() === 'ready';
          const isBadMod = post.moderation_status && !['approved'].includes(String(post.moderation_status));
          const isBadCreator = post.is_protected === true || (post.account_status != null && post.account_status !== 'ACTIVE');
          if (post.is_private || post.is_deleted || isScheduledFuture || !isReady || isBadMod || isBadCreator) {
            applyNotFound('This post is not publicly available on Drandee.', 'Post not found | Drandee');
          } else {
            const creatorLabel = post.owner_name || post.creator_name || post.owner_username || 'Creator';
            const rawSnippet = post.caption || post.text_body || '';
            const shortCap = rawSnippet ? truncateDescription(rawSnippet, 70) : '';
            title = shortCap ? `${creatorLabel} on Drandee \u2014 "${shortCap}"` : `${creatorLabel} on Drandee`;
            heading = rawSnippet ? `${creatorLabel} on Drandee: ${shortCap}` : `${creatorLabel} on Drandee`;
            description = rawSnippet ? truncateDescription(rawSnippet, 155) : `Explore post by ${creatorLabel} on Drandee.`;
            const thumbNorm = normalizeMediaUrl(post.thumbnail_url || post.image_url);
            imageUrl = thumbNorm ? (thumbNorm.startsWith('http') ? thumbNorm : `${baseUrl}${thumbNorm}`) : `${baseUrl}/og-image.png`;
            ogUrl = buildCanonical(`${entityPrefix}/${post.id}`, baseUrl);
            const videoNorm = normalizeMediaUrl(post.video_url);
            const hasVideo = Boolean(videoNorm) || ['reel', 'long_form', 'video'].includes(String(post.content_type || '').toLowerCase());
            ogType = hasVideo ? 'video.other' : 'article';
            const uploadDate = post.created_at ? new Date(post.created_at).toISOString() : undefined;
            const isoDur = formatIsoDuration(post.duration, post.duration_ms);
            const authorUrl = post.owner_username ? `${baseUrl}/u/${encodeURIComponent(post.owner_username)}` : `${baseUrl}/`;

            const authorJson = {
              '@type': 'Person',
              name: creatorLabel,
              url: authorUrl,
            };

            if (hasVideo) {
              jsonLdEntries.push({
                '@context': 'https://schema.org',
                '@type': 'VideoObject',
                name: title,
                description,
                thumbnailUrl: imageUrl,
                uploadDate,
                ...(videoNorm ? { contentUrl: videoNorm } : {}),
                embedUrl: `${baseUrl}/v/${post.id}`,
                ...(isoDur ? { duration: isoDur } : {}),
                creator: authorJson,
                author: authorJson,
                publisher: { '@type': 'Organization', name: 'Drandee', url: `${baseUrl}/` },
                interactionStatistic: [
                  {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/LikeAction',
                    userInteractionCount: Number(post.total_respects || 0),
                  },
                  {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/WatchAction',
                    userInteractionCount: Number(post.watch_count || 0),
                  },
                ],
              });
              semanticBodyHtml = `<main style="${SR_ONLY_STYLE}">${videoNorm ? `<video controls playsinline preload="metadata" poster="${escapeHtml(imageUrl)}"><source src="${escapeHtml(videoNorm)}" type="video/mp4" /></video>` : `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(title)}" width="720" height="405" />`}<p>${escapeHtml(description)}</p><p>Creator: <a href="${authorUrl}">${escapeHtml(creatorLabel)}</a></p></main>`;
            } else {
              const isTextPost = ['text', 'poll'].includes(String(post.content_type || post.post_type || '').toLowerCase()) || Boolean(post.text_body);
              jsonLdEntries.push({
                '@context': 'https://schema.org',
                '@type': isTextPost ? 'DiscussionForumPosting' : 'Article',
                headline: title,
                description,
                image: imageUrl,
                datePublished: uploadDate,
                url: ogUrl,
                author: authorJson,
                publisher: { '@type': 'Organization', name: 'Drandee', url: `${baseUrl}/` },
              });
              semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><article><p>${escapeHtml(post.text_body || description)}</p><p>By <a href="${authorUrl}">${escapeHtml(creatorLabel)}</a></p></article></main>`;
            }

            jsonLdEntries.push(buildBreadcrumbList(baseUrl, [
              { name: 'Home', path: '/' },
              ...(post.owner_username ? [{ name: creatorLabel, path: `/u/${encodeURIComponent(post.owner_username)}` }] : []),
              { name: shortCap || `Post #${post.id}`, path: `${entityPrefix}/${post.id}` },
            ]));
          }
        }
      } catch (_) {}
    }
  } else if (isCreator) {
    const rawSegment = req.params?.id || reqPath.split('/').pop();
    const rawId = decodeURIComponent(String(rawSegment || '')).replace(/^@+/, '').trim();
    const isNumeric = /^\d+$/.test(rawId);
    if (!rawId) {
      applyNotFound('Creator profile not found on Drandee.');
    } else {
      try {
        const userResult = isNumeric
          ? await db.query(
              `SELECT id, name, username, bio, profile_pic, niche, is_protected, account_status FROM users WHERE id = $1 LIMIT 1`,
              [rawId]
            )
          : await db.query(
              `SELECT id, name, username, bio, profile_pic, niche, is_protected, account_status FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
              [rawId]
            );

        if (userResult.rows.length === 0) {
          applyNotFound('This creator profile does not exist on Drandee.');
        } else {
          const user = userResult.rows[0];
          if (user.is_protected || (user.account_status && user.account_status !== 'ACTIVE')) {
            allowIndex = false;
            robotsDirective = 'noindex, follow';
            title = 'Private Profile | Drandee';
            heading = 'Private Profile';
            description = 'This creator profile is private on Drandee.';
            if (user.username) {
              ogUrl = buildCanonical(`/u/${encodeURIComponent(user.username)}`, baseUrl);
            }
            semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(description)}</p><nav><a href="/explore">Explore</a> <a href="/">Home</a></nav></main>`;
          } else {
            const displayName = user.name || user.username || 'Creator';
            const handle = user.username || rawId;
            title = `${displayName} (@${handle}) | Drandee Creator`;
            heading = `${displayName} (@${handle}) on Drandee`;
            description = truncateDescription(
              user.bio || `Discover ${displayName} (@${handle}) on Drandee \u2014 original Reels, Theatre videos, and authentic Respect rank.`,
              155
            );
            const avatarNorm = normalizeMediaUrl(user.profile_pic);
            imageUrl = avatarNorm || `${baseUrl}/og-image.png`;
            ogUrl = buildCanonical(`/u/${encodeURIComponent(handle)}`, baseUrl);
            ogType = 'profile';

            const [fRes, pRes] = await Promise.all([
              db.query(`SELECT COUNT(*)::int AS cnt FROM follows WHERE following_id = $1`, [user.id]).catch(() => ({ rows: [] })),
              db.query(`SELECT COUNT(*)::int AS cnt FROM posts WHERE COALESCE(creator_id, user_id) = $1 AND is_deleted = false AND (is_private IS NOT TRUE)`, [user.id]).catch(() => ({ rows: [] })),
            ]);
            const followersCnt = Number(fRes.rows[0]?.cnt || 0);
            const postsCnt = Number(pRes.rows[0]?.cnt || 0);

            const personObj = {
              '@type': 'Person',
              name: displayName,
              alternateName: `@${handle}`,
              description,
              image: imageUrl,
              url: ogUrl,
              interactionStatistic: [
                {
                  '@type': 'InteractionCounter',
                  interactionType: 'https://schema.org/FollowAction',
                  userInteractionCount: followersCnt,
                },
                {
                  '@type': 'InteractionCounter',
                  interactionType: 'https://schema.org/WriteAction',
                  userInteractionCount: postsCnt,
                },
              ],
            };

            jsonLdEntries.push({
              '@context': 'https://schema.org',
              '@type': 'ProfilePage',
              mainEntity: personObj,
              url: ogUrl,
              name: title,
            });
            jsonLdEntries.push(buildBreadcrumbList(baseUrl, [
              { name: 'Home', path: '/' },
              { name: `${displayName} (@${handle})`, path: `/u/${encodeURIComponent(handle)}` },
            ]));
            const profileBodyNote = postsCnt === 0
              ? `No posts from @${handle} yet. Explore creators on Drandee.`
              : `${followersCnt} followers \u00b7 ${postsCnt} posts`;
            semanticBodyHtml = `<main style="${SR_ONLY_STYLE}"><p>${escapeHtml(description)}</p><p>${escapeHtml(profileBodyNote)}</p><nav><a href="/explore">Explore</a> <a href="/">Home</a></nav></main>`;
          }
        }
      } catch (_) {}
    }
  } else if (isRecognisedDeepPrefix) {
    applyNotFound('The requested Drandee page could not be found.');
  }

  return {
    statusCode,
    title,
    heading,
    description,
    imageUrl,
    ogUrl,
    ogType,
    allowIndex,
    allowCanonical,
    robotsDirective,
    markdownPath,
    jsonLdEntries,
    semanticBodyHtml,
  };
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const KNOWN_DISCOVERY_TAGS = new Set([
  'filmmaking',
  'music',
  'design',
  'tamil',
  'comedy',
  'travel',
  'tech',
  'fitness',
  'photography',
  'gaming',
  'food',
]);

async function seoPrerenderHandler(req, res, next, { pool, isProd }) {
  try {
    if (!isCrawlerOrBotRequest(req)) {
      return next();
    }

    const baseUrl = getSiteUrl();
    const db = req.app.get('db') || pool;
    const canUseCache = db === defaultPool && String(req.query?.nocache || '') !== '1';
    const cacheKey = `${baseUrl}|${isProd ? '1' : '0'}|${req.originalUrl || req.url || req.path || '/'}`;
    if (canUseCache) {
      const cached = seoResponseCache.get(cacheKey);
      if (cached) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.setHeader('Vary', 'User-Agent');
        res.setHeader('X-Cache', 'HIT');
        return res.status(cached.statusCode).send(cached.html);
      }
    }

    let html = loadTemplateHtml();
    if (!html) {
      return next();
    }

    const ctx = await resolvePrerenderContext(req, db, baseUrl);

    const eTitle = escapeHtml(ctx.title);
    const eDesc = escapeHtml(ctx.description);
    const eImage = escapeHtml(ctx.imageUrl);
    const eUrl = escapeHtml(ctx.ogUrl);
    const robotsValue = (isProd && ctx.allowIndex)
      ? 'index, follow'
      : (isProd && ctx.robotsDirective)
        ? ctx.robotsDirective
        : 'noindex, nofollow';

    // Ensure <meta charset="UTF-8" /> is the VERY FIRST child tag inside <head> (BUG 2)
    // Remove static CRA <noscript> text and any static imagekit tags
    html = html
      .replace(/<meta\s+charset=["'][^"']*["'][^>]*\/?>\s*/gi, '')
      .replace(/<head([^>]*)>/i, '<head$1>\n    <meta charset="UTF-8" />')
      .replace(/<noscript>[\s\S]*?<\/noscript>\s*/gi, '');

    // Remove any static imagekit preconnect/dns-prefetch tags if reading an unbuilt/older template
    html = html.replace(/<link[^>]+ik\.imagekit\.io[^>]*>\s*/gi, '');

    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${eTitle}</title>`);
    if (ctx.allowCanonical === false) {
      html = html
        .replace(/<link\s+rel=["']canonical["'][^>]*\/?>\s*/gi, '')
        .replace(/<meta\s+property=["']og:url["'][^>]*\/?>\s*/gi, '');
    } else {
      html = html.replace(/(<link\s+rel=["']canonical["']\s+href=["'])([^"']*)(["'])/i, `$1${eUrl}$3`);
      html = replaceMetaContent(html, 'property', 'og:url', eUrl);
    }

    html = replaceMetaContent(html, 'name', 'description', eDesc);
    html = replaceMetaContent(html, 'property', 'og:title', eTitle);
    html = replaceMetaContent(html, 'property', 'og:description', eDesc);
    html = replaceMetaContent(html, 'property', 'og:image', eImage);
    html = replaceMetaContent(html, 'property', 'og:type', ctx.ogType);
    html = replaceMetaContent(html, 'name', 'twitter:title', eTitle);
    html = replaceMetaContent(html, 'name', 'twitter:description', eDesc);
    html = replaceMetaContent(html, 'name', 'twitter:image', eImage);

    if (/<meta\s+name=["']robots["']/i.test(html)) {
      html = replaceMetaContent(html, 'name', 'robots', robotsValue);
    } else {
      html = html.replace(/<\/head>/i, `  <meta name="robots" content="${robotsValue}" />\n  </head>`);
    }

    const extraHeadTags = [];
    const supaOrigin = getSupabasePreconnectOrigin();
    if (supaOrigin) {
      extraHeadTags.push(`  <link rel="preconnect" href="${escapeHtml(supaOrigin)}" crossorigin />`);
    }
    if (ctx.markdownPath) {
      extraHeadTags.push(`  <link rel="alternate" type="text/markdown" href="${escapeHtml(`${baseUrl}${ctx.markdownPath}`)}" />`);
    }

    // Remove template root-level static JSON-LD scripts only when route provides specific JSON-LD
    if (ctx.jsonLdEntries.length > 0) {
      html = html.replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, '');
      for (const ld of ctx.jsonLdEntries) {
        if (ld && typeof ld === 'object') {
          extraHeadTags.push(`  <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
        }
      }
    }
    if (extraHeadTags.length > 0) {
      html = html.replace(/<\/head>/i, `${extraHeadTags.join('\n')}\n  </head>`);
    }

    const eHeading = escapeHtml(buildPlainHeading(ctx.heading, 150) || 'Discover Talent. Not Just Followers.');
    const includePublicChrome = ctx.statusCode !== 404 && !NOINDEX_PATHS.has(req.path || '/');
    const headerBlock = includePublicChrome ? `<div style="${SR_ONLY_STYLE}">${CRAWLER_HEADER_HTML}</div>` : '';
    const footerBlock = includePublicChrome ? `<div style="${SR_ONLY_STYLE}">${CRAWLER_FOOTER_HTML}</div>` : '';
    html = html.replace(
      /<div\s+id=["']root["'][^>]*>[\s\S]*?<\/div>/i,
      `<div id="root">${headerBlock}<h1 style="${SR_ONLY_STYLE}">${eHeading}</h1>${ctx.semanticBodyHtml || ''}${footerBlock}</div>`
    );

    if (canUseCache && (ctx.statusCode === 200 || ctx.statusCode === 404)) {
      seoResponseCache.set(cacheKey, { statusCode: ctx.statusCode || 200, html });
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Vary', 'User-Agent');
    return res.status(ctx.statusCode || 200).send(html);
  } catch (err) {
    console.error('[seoPrerender] error:', err.message);
    return next();
  }
}

function buildSitemapIndexXmlForTypes(baseUrl) {
  const subs = ['pages', 'profiles', 'tags', 'videos'];
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const name of subs) {
    xml += '  <sitemap>\n';
    xml += `    <loc>${escapeXml(`${baseUrl}/sitemap-${name}.xml`)}</loc>\n`;
    xml += '  </sitemap>\n';
  }
  xml += '</sitemapindex>';
  return xml;
}

function buildPagesSitemapXml(baseUrl, lastmodIso = null) {
  const effectiveLastmod = pickMaxIsoDate(lastmodIso, resolveDeployLastmodIso());
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const pg of SITEMAP_STATIC_PAGES) {
    xml += '  <url>\n';
    xml += `    <loc>${escapeXml(`${baseUrl}${pg.path}`)}</loc>\n`;
    xml += `    <lastmod>${escapeXml(effectiveLastmod)}</lastmod>\n`;
    xml += `    <changefreq>${escapeXml(pg.changefreq)}</changefreq>\n`;
    xml += `    <priority>${pg.priority}</priority>\n`;
    xml += '  </url>\n';
  }
  xml += '</urlset>';
  return xml;
}

async function buildProfilesSitemapXml(db, baseUrl) {
  const res = await db.query(
    `SELECT username, updated_at FROM users
     WHERE (is_protected = false OR is_protected IS NULL)
       AND (account_status IS NULL OR account_status = 'ACTIVE')
       AND username IS NOT NULL AND username != ''
       AND LOWER(username) NOT IN ('testuser', 'drandeeuser', 'drandreeuser')
     ORDER BY id DESC LIMIT $1`,
    [5000]
  ).catch(() => ({ rows: [] }));

  const seenUsernames = new Set();
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const u of res.rows) {
    const uname = String(u.username || '').trim();
    const key = uname.toLowerCase();
    if (isExcludedSitemapUsername(uname) || seenUsernames.has(key)) continue;
    seenUsernames.add(key);
    xml += '  <url>\n';
    xml += `    <loc>${escapeXml(`${baseUrl}/u/${encodeURIComponent(uname)}`)}</loc>\n`;
    if (u.updated_at) xml += `    <lastmod>${escapeXml(new Date(u.updated_at).toISOString())}</lastmod>\n`;
    xml += '    <priority>0.7</priority>\n';
    xml += '  </url>\n';
  }
  xml += '</urlset>';
  return xml;
}

async function buildTagsSitemapXml(db, baseUrl) {
  const res = await db.query(
    `SELECT TRIM(LEADING '#' FROM pt) AS tag_name, MAX(p.created_at) AS lastmod
     FROM posts p
     LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
     CROSS JOIN LATERAL unnest(COALESCE(p.tags, ARRAY[]::text[])) AS pt
     WHERE p.is_deleted = false
       AND (p.is_private IS NOT TRUE)
       AND (p.status IS NULL OR LOWER(p.status) = 'ready')
       AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
       AND (u.is_protected = false OR u.is_protected IS NULL)
       AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
     GROUP BY TRIM(LEADING '#' FROM pt)
     ORDER BY COUNT(*) DESC
     LIMIT 1000`
  ).catch(() => ({ rows: [] }));

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const r of res.rows) {
    const clean = String(r.tag_name || '').trim().toLowerCase();
    if (!clean) continue;
    xml += '  <url>\n';
    xml += `    <loc>${escapeXml(`${baseUrl}/tag/${encodeURIComponent(clean)}`)}</loc>\n`;
    if (r.lastmod) xml += `    <lastmod>${escapeXml(new Date(r.lastmod).toISOString())}</lastmod>\n`;
    xml += '    <priority>0.6</priority>\n';
    xml += '  </url>\n';
  }
  xml += '</urlset>';
  return xml;
}

async function buildVideoSitemapXml(db, baseUrl) {
  const res = await db.query(
    `SELECT p.id, p.caption, p.thumbnail_url, p.image_url, p.video_url,
            p.duration, p.duration_ms, p.created_at, u.name AS creator_name, u.username AS creator_username
     FROM posts p
     LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
     WHERE p.is_deleted = false
       AND (p.is_private IS NOT TRUE)
       AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
       AND (p.status IS NULL OR LOWER(p.status) = 'ready')
       AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
       AND (u.is_protected = false OR u.is_protected IS NULL)
       AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
       AND p.video_url IS NOT NULL AND p.video_url != ''
     ORDER BY p.created_at DESC
     LIMIT 1000`
  ).catch(() => ({ rows: [] }));

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n';
  for (const row of res.rows) {
    const thumb = normalizeMediaUrl(row.thumbnail_url || row.image_url) || `${baseUrl}/og-image.png`;
    const thumbAbs = thumb.startsWith('http') ? thumb : `${baseUrl}${thumb}`;
    const videoContent = normalizeMediaUrl(row.video_url);
    const titleStr = buildPlainHeading(row.caption || `Video by ${row.creator_name || row.creator_username || 'Creator'}`, 100) || 'Drandee Video';
    const descStr = truncateDescription(row.caption || 'Watch original creator video on Drandee.', 200);
    const durSec = Number(row.duration) > 0
      ? Math.round(Number(row.duration))
      : Number(row.duration_ms) > 0
        ? Math.round(Number(row.duration_ms) / 1000)
        : 30;

    xml += '  <url>\n';
    xml += `    <loc>${escapeXml(`${baseUrl}/post/${encodeURIComponent(String(row.id))}`)}</loc>\n`;
    xml += '    <video:video>\n';
    xml += `      <video:thumbnail_loc>${escapeXml(thumbAbs)}</video:thumbnail_loc>\n`;
    xml += `      <video:title>${escapeXml(titleStr)}</video:title>\n`;
    xml += `      <video:description>${escapeXml(descStr)}</video:description>\n`;
    if (videoContent) {
      xml += `      <video:content_loc>${escapeXml(videoContent)}</video:content_loc>\n`;
    }
    xml += `      <video:player_loc>${escapeXml(`${baseUrl}/v/${encodeURIComponent(String(row.id))}`)}</video:player_loc>\n`;
    if (row.created_at) {
      xml += `      <video:publication_date>${escapeXml(new Date(row.created_at).toISOString())}</video:publication_date>\n`;
    }
    xml += `      <video:duration>${durSec}</video:duration>\n`;
    xml += '    </video:video>\n';
    xml += '  </url>\n';
  }
  xml += '</urlset>';
  return xml;
}

function buildLlmsTxt(baseUrl) {
  return [
    '# Drandee',
    '',
    `> Drandee (${baseUrl}) is a merit-first creator discovery platform where rank is earned through community Respects rather than follower counts.`,
    '',
    '## Key Public Pages',
    `- [Home](${baseUrl}/): Product overview, earned creator rank ladder, top creators, and trending tags.`,
    `- [Explore](${baseUrl}/explore): Trending Reels, Theatre widescreen videos, and active topic tags.`,
    `- [Search](${baseUrl}/search): Multilingual search (Tamil, Hindi, English, mixed scripts) with operators and saved searches.`,
    `- [About Drandee](${baseUrl}/about): Mission, ranking model, and editorial overview (Markdown: ${baseUrl}/about.md).`,
    `- [How It Works](${baseUrl}/how-it-works): Respects, discovery mechanics, and 10 creator levels (Markdown: ${baseUrl}/how-it-works.md).`,
    `- [For Creators](${baseUrl}/creators): Reels, Theatre long-form, photo carousels, and text publishing (Markdown: ${baseUrl}/creators.md).`,
    `- [For Brands](${baseUrl}/for-brands): Finding high-respect creators across niches (Markdown: ${baseUrl}/for-brands.md).`,
    '',
    '## Machine-Readable Sitemaps',
    `- Sitemap Index: ${baseUrl}/sitemap-index.xml`,
    `- Main Sitemap: ${baseUrl}/sitemap.xml`,
    `- Video Sitemap: ${baseUrl}/sitemap-videos.xml`,
    '',
  ].join('\n');
}

module.exports = {
  STATIC_PAGE_META,
  SITEMAP_STATIC_PAGES,
  MARKDOWN_PAGES,
  NOINDEX_PATHS,
  V_POST_ROUTE_RE,
  POST_ROUTE_RE,
  REEL_ROUTE_RE,
  CRAWLER_HEADER_HTML,
  CRAWLER_FOOTER_HTML,
  resolveDeployLastmodIso,
  pickMaxIsoDate,
  buildCanonical,
  isCrawlerOrBotRequest,
  isExcludedSitemapUsername,
  seoPrerenderHandler,
  buildSitemapIndexXmlForTypes,
  buildPagesSitemapXml,
  buildProfilesSitemapXml,
  buildTagsSitemapXml,
  buildVideoSitemapXml,
  buildLlmsTxt,
  formatIsoDuration,
};

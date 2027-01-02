'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');

const { logger } = require('./utils/logger');
const requestIdMiddleware = require('./middleware/requestId');
const { queryProfilerMiddleware } = require('./utils/queryProfiler');
const { TTLCache, clearPublicCaches } = require('./utils/ttlCache');

const sitemapSubCache = new TTLCache({ maxEntries: 24, defaultTtlMs: 60000 });
const errorHandler = require('./middleware/errorHandler');
const { pool } = require('./config/database');
const { getSiteUrl } = require('./config/site');
const { redisClient } = require('./utils/antiBot');
const authMiddleware = require('./middleware/auth');
const {
  signatureRateLimiter,
  signatureCorsGuard,
  createUploadSignatureHandler,
} = require('./utils/imagekitSignature');
const { publicSeoLimiter, cspReportLimiter } = require('./utils/rateLimiters');

// Route modules
const feedAnalyticsRoutes = require('./routes/feedAnalytics');
const eventsRoutes = require('./routes/events');
const feedRoutes = require('./routes/feed');
const watchRoutes = require('./routes/watch');
const spotlightRoutes = require('./routes/spotlight');
const uploadRoutes = require('./routes/upload')(pool);
const userRoutes = require('./routes/user');
const engagementRoutes = require('./routes/engagement');
const postRoutes = require('./routes/posts');
const linkPreviewRoutes = require('./routes/linkPreview');
const reportsRoutes = require('./routes/reports');
const feedbackRoutes = require('./routes/feedback');
const audioRoutes = require('./routes/audio');
const draftsRoutes = require('./routes/drafts');
const authRoutes = require('./routes/auth');
const homeRoutes = require('./routes/home');
const mediaRoutes = require('./routes/media')(pool);
const profileRoutes = require('./routes/profile');
const creatorAnalyticsRoutes = require('./routes/creatorAnalytics')(pool);
const settingsRoutes = require('./routes/settings');
const notificationsRoutes = require('./routes/notifications');
const securityRoutes = require('./routes/security');
const privacyRoutes = require('./routes/privacy');
const discoverRoutes = require('./routes/discover');
const bookmarksRoutes = require('./routes/bookmarks');
const dataRoutes = require('./routes/data');
const activityRoutes = require('./routes/activity');
const exportsRoutes = require('./routes/exports');
const healthRoutes = require('./routes/health')(pool, redisClient);
const searchRoutes = require('./routes/search');
const hashtagsRoutes = require('./routes/hashtags');
const nichesRoutes = require('./routes/niches');
const abuseRoutes = require('./routes/abuse')(pool, redisClient);
const adminRoutes = require('./routes/admin')(pool);
const aiCaptionRoutes = require('./routes/ai-caption');
const analyticsRoutes = require('./routes/analytics')(pool);
const studioRoutes = require('./routes/studio');
const sharePreviewModule = require('./routes/sharePreview');
const sharePreviewRoutes = sharePreviewModule(pool, redisClient);
const {
  MARKDOWN_PAGES,
  NOINDEX_PATHS,
  SITEMAP_STATIC_PAGES,
  isExcludedSitemapUsername,
  seoPrerenderHandler,
  resolveDeployLastmodIso,
  pickMaxIsoDate,
  buildSitemapIndexXmlForTypes,
  buildPagesSitemapXml,
  buildProfilesSitemapXml,
  buildTagsSitemapXml,
  buildVideoSitemapXml,
  buildLlmsTxt,
} = require('./utils/seoPrerender');
const { recordHttpStatus } = require('./utils/securityMonitor');

const app = express();

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';
const IS_DEV = !IS_PROD;

if (IS_PROD) {
  try {
    require('./lib/storage').assertStorageConfigured();
  } catch (storageCfgErr) {
    console.warn(storageCfgErr?.message || '⚠️ Supabase Storage not ready. Storage will be disabled.');
  }
}

app.set('db', pool);

// ============================================
// Security Middleware
// ============================================
app.disable('x-powered-by');
// Set trust proxy if in production OR if RATE_LIMIT_TRUST_PROXY is explicitly set (e.g. for tunnels/Cloudflare in dev)
if (IS_PROD || process.env.RATE_LIMIT_TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  hsts: { maxAge: 63072000, includeSubDomains: true, preload: true },
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://apis.google.com", "https://www.gstatic.com", "https://www.googletagmanager.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      imgSrc: ["'self'", "data:", "blob:", "https://*.supabase.co", "https://lh3.googleusercontent.com", "https://api.dicebear.com", "https://images.unsplash.com", "https://placehold.co", "https://drandee.onrender.com", "https://www.google-analytics.com"],
      mediaSrc: ["'self'", "blob:", "https://*.supabase.co", "https://drandee.onrender.com"],
      fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
      connectSrc: ["'self'", "https://drandee.onrender.com", "https://*.supabase.co", "https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com", "https://www.googleapis.com", "https://www.google-analytics.com", "https://region1.google-analytics.com", "https://nominatim.openstreetmap.org", "https://*.firebaseio.com", "https://firebaseinstallations.googleapis.com"],
      frameSrc: ["'self'", "https://drandee-a47e7.firebaseapp.com", "https://accounts.google.com"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      reportUri: '/api/csp-report',
    },
  },
}));
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  next();
});

// ============================================
// Compression (gzip/br for all responses)
// ============================================
app.use(compression({ threshold: 512 }));

// ============================================
// /healthz — no-DB liveness probe for uptime pingers
// (must be before rate limiters so pings are never throttled)
// ============================================
app.get('/healthz', (req, res) => {
  res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  return res.status(200).json({ status: 'ok', uptime: Math.round(process.uptime()) });
});

// Non-production environments must never be indexed by search engines
if (!IS_PROD) {
  app.use((req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
}

// ============================================
// CORS Configuration (Strict Allowlist)
// ============================================
const LOCALHOST_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i;

const allowedOrigins = new Set([
  'https://drandee.in',
  'https://www.drandee.in',
  // TODO: Remove https://drandee.vercel.app once domain migration window closes
  'https://drandee.vercel.app',
]);

if (IS_DEV) {
  [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://localhost:5174',
  ].forEach((o) => allowedOrigins.add(o));
}

function addAllowedOrigin(rawOrigin) {
  if (!rawOrigin) return;
  const clean = String(rawOrigin).trim().replace(/\/+$/, '');
  // Never allow wildcard "*" alongside credentials: true
  if (!clean || clean === '*') return;
  // Localhost origins are strictly disallowed in production
  if (IS_PROD && LOCALHOST_RE.test(clean)) return;
  allowedOrigins.add(clean);
}

if (process.env.ALLOWED_ORIGINS) {
  process.env.ALLOWED_ORIGINS.split(',').forEach(addAllowedOrigin);
}
addAllowedOrigin(process.env.SITE_URL);
addAllowedOrigin(process.env.FRONTEND_URL);
addAllowedOrigin(process.env.ADDITIONAL_FRONTEND_URL);

const CLOUDFLARE_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i;
const LAN_3000_RE = /^http:\/\/(?:\d{1,3}\.){3}\d{1,3}:3000$/;

const corsOptions = {
  origin(origin, callback) {
    // Allow requests without an Origin header (curl, Render healthchecks, server-to-server)
    if (!origin) return callback(null, true);
    if (origin === 'null') {
      logger.warn({ origin }, 'CORS rejected null origin');
      return callback(null, false);
    }
    const clean = origin.trim().replace(/\/+$/, '');
    if (allowedOrigins.has(clean)) {
      return callback(null, true);
    }
    if (IS_DEV && (CLOUDFLARE_RE.test(clean) || LAN_3000_RE.test(clean))) {
      return callback(null, true);
    }
    logger.warn({ origin: clean }, 'CORS rejected origin');
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
  preflightContinue: false,
  optionsSuccessStatus: 204,
};

app.options('/api/upload/signature', signatureCorsGuard, (req, res) => res.sendStatus(204));

const corsMiddleware = cors(corsOptions);
app.use(corsMiddleware);
app.options('*', corsMiddleware);

// ============================================
// CSP Report Endpoint (before generic JSON parser so csp-report Content-Type parses)
// ============================================
app.post(
  '/api/csp-report',
  cspReportLimiter,
  express.json({ type: ['application/csp-report', 'application/reports+json', 'application/json'], limit: '32kb' }),
  (req, res) => {
    logger.warn({ report: req.body }, 'CSP violation report');
    return res.status(204).send();
  }
);

// ============================================
// Body Parsing
// ============================================
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// ============================================
// Correlation ID & Pino HTTP Request Logging
// ============================================
app.use(requestIdMiddleware);

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const level =
      res.statusCode >= 500 ? 'error' :
      res.statusCode >= 400 ? 'warn' : 'info';
    const rawRoute = req.route ? req.route.path : req.path;
    const routeStr = Array.isArray(rawRoute) ? req.path : String(rawRoute || '');
    const route = routeStr.replace(/\/\d+/g, '/:id');
    logger[level]({
      requestId: req.requestId,
      method: req.method,
      route,
      statusCode: res.statusCode,
      durationMs,
    }, 'http request');
    recordHttpStatus(res.statusCode, logger);
  });
  next();
});

// ============================================
// Metrics Middleware
// ============================================
const metricsMiddleware = require('./middleware/metrics');
app.use(metricsMiddleware);
app.use(queryProfilerMiddleware);

// ============================================
// Static Uploads Serving (non-production only)
// ============================================
if (!IS_PROD) {
  const uploadsStaticDir = path.join(__dirname, 'uploads');
  if (!fs.existsSync(uploadsStaticDir)) {
    fs.mkdirSync(uploadsStaticDir, { recursive: true });
  }
  const blockDangerousStaticExts = (req, res, next) => {
    if (/\.(?:svg|html?|xhtml|js|mjs|php|sh|exe)$/i.test(req.path || '')) {
      return res.status(404).end();
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return next();
  };
  app.use('/uploads', blockDangerousStaticExts, express.static(uploadsStaticDir, {
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'attachment');
    },
  }));
  app.use(
    '/media',
    blockDangerousStaticExts,
    express.static(uploadsStaticDir, {
      immutable: true,
      maxAge: '365d',
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    })
  );
}

// ============================================
// Global API Rate Limiter (stricter unauthenticated ceiling + authenticated cap)
// ============================================
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: (req) => (req.headers?.authorization ? 1000 : 120),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path.startsWith('/health') || req.path === '/csp-report',
  message: {
    error: {
      message: 'Too many requests. Please try again later',
      code: 'RATE_LIMITED',
    },
  },
});
app.use('/api', generalLimiter);
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  next();
});

// ============================================
// Health Endpoints (Render / K8s Probes)
// ============================================
app.use('/health', healthRoutes);
app.use('/api/health', healthRoutes);

// ============================================
// Canonical API Routes Mount
// ============================================
app.use('/api/auth', authRoutes);
app.use('/api/feed', feedRoutes);
app.use('/api/feed-analytics', feedAnalyticsRoutes);
app.use('/api/home', homeRoutes);
app.use('/api/watch', watchRoutes(pool));
app.use('/api/spotlight', spotlightRoutes);
app.post(
  '/api/upload/signature',
  signatureCorsGuard,
  authMiddleware,
  signatureRateLimiter,
  createUploadSignatureHandler(pool)
);
app.use('/api/upload', uploadRoutes);
app.use('/api/user', userRoutes(pool));
app.use('/api/username', require('./routes/username')(pool));
app.use('/api/profile', profileRoutes(pool));
app.use('/api/creator', creatorAnalyticsRoutes);
app.use('/api/engagement', engagementRoutes(pool));
app.use('/api/posts', postRoutes(pool));
app.use('/api/link-preview', linkPreviewRoutes());
app.use('/api/events', eventsRoutes());
app.use('/api/reports', reportsRoutes(pool));
app.use('/api/feedback', feedbackRoutes(pool));
app.use('/api/audio', audioRoutes(pool));
app.use('/api/drafts', draftsRoutes(pool));
const settingsActivityRoutes = require('./routes/settingsActivity');
app.use('/api/settings/activity', settingsActivityRoutes(pool));
app.use('/api/settings', settingsRoutes(pool));
app.use('/api/notifications', notificationsRoutes(pool));
app.use('/api/security', securityRoutes);
app.use('/api/privacy', privacyRoutes);
app.use('/api/data', dataRoutes);
app.use('/api/activity', activityRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/search', searchRoutes(pool));
app.use('/api/hashtags', hashtagsRoutes(pool));
app.use('/api/hashtag', hashtagsRoutes(pool)); // Alias
app.use('/api/niches', nichesRoutes(pool));
app.use('/api/discover', discoverRoutes(pool));
app.use('/api/bookmarks', bookmarksRoutes(pool));
app.use('/api/exports', exportsRoutes(pool, redisClient));
app.use('/api/abuse', abuseRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai-caption', aiCaptionRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/studio', studioRoutes);
app.use('/api/cron', require('./routes/cron'));
app.use('/api/theatre', require('./routes/theatre'));

// ============================================
// SEO / Social Preview Interceptor
// ============================================
const seoInterceptor = (req, res, next) => seoPrerenderHandler(req, res, next, { pool, isProd: IS_PROD });

// Root serves prerendered HTML for crawlers/browsers (`Accept: */*` or `text/html`),
// and keeps JSON API status when explicitly requested with `Accept: application/json`.
app.get('/', (req, res, next) => {
  const accept = String(req.headers?.accept || '');
  if (accept.includes('application/json') && !accept.includes('text/html')) {
    return res.json({
      success: true,
      message: 'Drandee API running',
      version: '1.0.0',
      environment: NODE_ENV,
    });
  }
  return seoInterceptor(req, res, next);
});

// ============================================
// Share Preview (public, no auth) — /v/:id
// Serves crawler-friendly HTML with OG + Twitter metadata.
// Real browsers are redirected to /reels?postId=<id>.
// ============================================
app.use('/v', publicSeoLimiter, sharePreviewRoutes);

// Prerendered HTML with <title>, description, canonical, OG/Twitter, JSON-LD, and crawler body
app.get('/explore', seoInterceptor);
app.get('/search', seoInterceptor);
app.get('/theatre', seoInterceptor);
app.get('/reels', seoInterceptor);
app.get('/reel/:id', seoInterceptor);
app.get('/post/:id', seoInterceptor);
app.get('/creator/:id', seoInterceptor);
app.get('/u/:id', seoInterceptor);
app.get('/tag/:id', seoInterceptor);
app.get('/about', seoInterceptor);
app.get('/how-it-works', seoInterceptor);
app.get('/creators', seoInterceptor);
app.get('/for-brands', seoInterceptor);
app.get('/creator-guidelines', seoInterceptor);
app.get('/faq', seoInterceptor);
app.get('/terms', seoInterceptor);
app.get('/privacy', seoInterceptor);
app.get('/grievance', seoInterceptor);
app.get('/support', seoInterceptor);
app.get([...NOINDEX_PATHS, '/admin/*', '/messages/*'], seoInterceptor);
app.get(['/post', '/post/*', '/reel', '/reel/*', '/creator', '/creator/*', '/u', '/u/*', '/tag', '/tag/*'], seoInterceptor);

app.get('/llms.txt', (_req, res) => {
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.status(200).send(buildLlmsTxt(getSiteUrl()));
});

app.get(['/about.md', '/how-it-works.md', '/creators.md', '/for-brands.md', '/creator-guidelines.md', '/faq.md'], (req, res) => {
  const md = MARKDOWN_PAGES[req.path];
  if (!md) return res.status(404).send('Not found');
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.status(200).send(md);
});

// ============================================
// SEO / Robots & Sitemap
// ============================================
const STATIC_SITEMAP_LASTMOD = resolveDeployLastmodIso();
const STATIC_SITEMAP_PAGES = [
  { path: '/',                   priority: '1.0', lastmod: STATIC_SITEMAP_LASTMOD },
  { path: '/about',              priority: '0.9', lastmod: STATIC_SITEMAP_LASTMOD },
  { path: '/how-it-works',       priority: '0.9', lastmod: STATIC_SITEMAP_LASTMOD },
  { path: '/creator-guidelines', priority: '0.9', lastmod: STATIC_SITEMAP_LASTMOD },
  { path: '/faq',                priority: '0.9', lastmod: STATIC_SITEMAP_LASTMOD },
];

const SITEMAP_MAX_URLS = 50000;
const SITEMAP_MAX_BYTES = 50 * 1024 * 1024;
const SITEMAP_CACHE_TTL_MS = 5 * 60 * 1000;
const sitemapCache = new Map();

function escapeXml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildUrlsetXml(urlEntries) {
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const u of urlEntries) {
    xml += '  <url>\n';
    xml += `    <loc>${escapeXml(u.loc)}</loc>\n`;
    if (u.lastmod) xml += `    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n`;
    if (u.changefreq) xml += `    <changefreq>${escapeXml(u.changefreq)}</changefreq>\n`;
    xml += `    <priority>${escapeXml(u.priority)}</priority>\n`;
    xml += '  </url>\n';
  }
  xml += '</urlset>';
  return xml;
}

function buildSitemapIndexXml(baseUrl, pageCount) {
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (let i = 1; i <= pageCount; i++) {
    xml += '  <sitemap>\n';
    xml += `    <loc>${escapeXml(`${baseUrl}/sitemap-${i}.xml`)}</loc>\n`;
    xml += '  </sitemap>\n';
  }
  xml += '</sitemapindex>';
  return xml;
}

function chunkUrlsForSitemap(urls, maxUrls = SITEMAP_MAX_URLS, maxBytes = SITEMAP_MAX_BYTES) {
  const chunks = [];
  let current = [];
  for (const entry of urls) {
    current.push(entry);
    const overUrlLimit = current.length > maxUrls;
    const overByteLimit = current.length % 500 === 0 && Buffer.byteLength(buildUrlsetXml(current), 'utf8') > maxBytes;
    if (overUrlLimit || overByteLimit) {
      current.pop();
      if (current.length > 0) chunks.push(current);
      current = [entry];
    }
  }
  if (current.length > 0) {
    if (Buffer.byteLength(buildUrlsetXml(current), 'utf8') > maxBytes && current.length > 1) {
      const mid = Math.ceil(current.length / 2);
      chunks.push(current.slice(0, mid), current.slice(mid));
    } else {
      chunks.push(current);
    }
  }
  return chunks;
}

async function generateSitemapData(db, baseUrl) {
  let latestPostLastmod = null;
  try {
    const latestRes = await db.query(
      `SELECT MAX(created_at) AS latest FROM posts WHERE is_deleted = false AND is_private = false`
    );
    if (latestRes?.rows?.[0]?.latest) {
      latestPostLastmod = new Date(latestRes.rows[0].latest).toISOString();
    }
  } catch (_) {}

  const urls = [];
  const seenLocs = new Set();
  const pushUnique = (entry) => {
    if (!entry || !entry.loc || seenLocs.has(entry.loc)) return;
    seenLocs.add(entry.loc);
    urls.push(entry);
  };

  const staticLastmod = pickMaxIsoDate(latestPostLastmod, resolveDeployLastmodIso());
  for (const page of SITEMAP_STATIC_PAGES) {
    pushUnique({
      loc: `${baseUrl}${page.path}`,
      lastmod: staticLastmod,
      changefreq: page.changefreq,
      priority: page.priority,
    });
  }

  // ── Query 1: public user profiles ────────────────────────────────
  try {
    const usersResult = await db.query(
      `SELECT username, updated_at FROM users
       WHERE (is_protected = false OR is_protected IS NULL)
         AND (account_status IS NULL OR account_status = 'ACTIVE')
         AND username IS NOT NULL
         AND username != ''
         AND LOWER(username) NOT IN ('testuser', 'drandeeuser', 'drandreeuser')
       ORDER BY id DESC
       LIMIT $1`,
      [5000]
    );
    const seenUsers = new Set();
    usersResult.rows.forEach(u => {
      const uname = String(u.username || '').trim();
      const lowerKey = uname.toLowerCase();
      if (isExcludedSitemapUsername(uname) || seenUsers.has(lowerKey)) return;
      seenUsers.add(lowerKey);
      pushUnique({
        loc: `${baseUrl}/u/${encodeURIComponent(uname)}`,
        lastmod: u.updated_at ? new Date(u.updated_at).toISOString() : null,
        priority: '0.7',
      });
    });
  } catch (err) {
    logger.error(
      { code: err.code, message: err.message, detail: err.detail, query: 'sitemap_users' },
      'Sitemap users query failed — continuing with empty user list'
    );
  }

  // ── Query 2: public posts ─────────────────────────────────────────
  try {
    const videoResult = await db.query(
      `SELECT p.id, p.created_at, p.tags, p.content_type, COALESCE(p.total_respects, 0) AS total_respects
       FROM posts p
       LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
       WHERE p.is_deleted = false
         AND p.is_private = false
         AND (p.status IS NULL OR LOWER(p.status) = 'ready')
         AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
         AND (p.moderation_status = 'approved' OR p.moderation_status IS NULL)
         AND (p.rights_status = 'licensed' OR p.rights_status IS NULL)
         AND (p.rights_expires_at IS NULL OR p.rights_expires_at > NOW())
         AND (u.is_protected = false OR u.is_protected IS NULL)
         AND (u.account_status IS NULL OR u.account_status = 'ACTIVE')
       ORDER BY (COALESCE(p.total_respects, 0) * 3 + COALESCE(p.watch_count, 0) + COALESCE(p.comment_count, 0) * 2) DESC, p.created_at DESC
       LIMIT $1`,
      [1000]
    );
    const seenTags = new Set();
    videoResult.rows.forEach(p => {
      const isReel = p.content_type === 'video' || p.content_type === 'reel';
      const postPriority = isReel && Number(p.total_respects || 0) > 0 ? '0.9' : '0.8';
      const postLastmod = p.created_at ? new Date(p.created_at).toISOString() : null;
      const encodedId = encodeURIComponent(String(p.id));
      pushUnique({
        loc: `${baseUrl}/v/${encodedId}`,
        lastmod: postLastmod,
        priority: postPriority,
      });
      pushUnique({
        loc: `${baseUrl}/post/${encodedId}`,
        lastmod: postLastmod,
        priority: postPriority,
      });
      if (Array.isArray(p.tags)) {
        for (const rawTag of p.tags) {
          const cleanTag = String(rawTag || '').replace(/^#+/, '').trim().toLowerCase();
          if (cleanTag && seenTags.size < 200 && !seenTags.has(cleanTag)) {
            seenTags.add(cleanTag);
            pushUnique({
              loc: `${baseUrl}/tag/${encodeURIComponent(cleanTag)}`,
              lastmod: postLastmod,
              priority: '0.6',
            });
          }
        }
      }
    });
  } catch (err) {
    logger.error(
      { code: err.code, message: err.message, detail: err.detail, query: 'sitemap_posts' },
      'Sitemap posts query failed — continuing with empty post list'
    );
  }

  const singleXml = buildUrlsetXml(urls);
  if (urls.length <= SITEMAP_MAX_URLS && Buffer.byteLength(singleXml, 'utf8') <= SITEMAP_MAX_BYTES) {
    return { indexXml: singleXml, pages: [] };
  }

  const chunks = chunkUrlsForSitemap(urls);
  const pages = chunks.map(buildUrlsetXml);
  const indexXml = buildSitemapIndexXml(baseUrl, pages.length);
  return { indexXml, pages };
}

app.get('/robots.txt', (req, res) => {
  const baseUrl = getSiteUrl();
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /search?',
      'Disallow: /api/',
      'Disallow: /admin/',
      'Disallow: /settings',
      'Disallow: /login',
      'Disallow: /upload',
      'Disallow: /notifications',
      'Disallow: /onboarding',
      'Disallow: /creator/',
      'Disallow: /profile',
      '',
      'User-agent: GPTBot',
      'Allow: /',
      '',
      'User-agent: ClaudeBot',
      'Allow: /',
      '',
      'User-agent: PerplexityBot',
      'Allow: /',
      '',
      'User-agent: Google-Extended',
      'Allow: /',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
      `Sitemap: ${baseUrl}/sitemap-index.xml`,
      `Sitemap: ${baseUrl}/sitemap-videos.xml`,
      '',
    ].join('\n')
  );
});

app.invalidateSitemapCache = () => {
  sitemapCache.clear();
  sitemapSubCache.clear();
  clearPublicCaches();
};
global.__drandeeInvalidateSitemapCache = app.invalidateSitemapCache;

async function getCachedSitemapData(db, baseUrl) {
  const useCache = db === pool;
  if (useCache) {
    const cached = sitemapCache.get(baseUrl);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    if (redisClient && redisClient.isReady) {
      try {
        const redisRaw = await Promise.race([
          redisClient.get(`sitemap:v1:${baseUrl}`),
          new Promise((_, rej) => setTimeout(() => rej(new Error('redis_timeout')), 800)),
        ]);
        if (redisRaw) {
          const parsed = JSON.parse(redisRaw);
          if (parsed && parsed.indexXml) {
            sitemapCache.set(baseUrl, { data: parsed, expiresAt: Date.now() + SITEMAP_CACHE_TTL_MS });
            return parsed;
          }
        }
      } catch (_) {}
    }
  }

  const data = await generateSitemapData(db, baseUrl);
  if (useCache) {
    sitemapCache.set(baseUrl, { data, expiresAt: Date.now() + SITEMAP_CACHE_TTL_MS });
    if (redisClient && redisClient.isReady) {
      Promise.race([
        redisClient.set(`sitemap:v1:${baseUrl}`, JSON.stringify(data), { EX: 3600 }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('redis_timeout')), 800)),
      ]).catch(() => {});
    }
  }
  return data;
}

app.get('/sitemap.xml', async (req, res) => {
  try {
    const baseUrl = getSiteUrl();
    const db = req.app.get('db') || pool;
    const data = await getCachedSitemapData(db, baseUrl);

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).send(data.indexXml);
  } catch (err) {
    logger.error(
      { code: err.code, message: err.message, detail: err.detail },
      'Sitemap generation failed'
    );
    // Attempt stale-cache fallback before giving up
    try {
      const baseUrl = getSiteUrl();
      const stale = sitemapCache.get(baseUrl);
      if (stale && stale.data && stale.data.indexXml) {
        logger.warn({ query: 'sitemap_stale_fallback' }, 'Serving stale sitemap from memory cache');
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=60');
        res.setHeader('X-Sitemap-Stale', 'true');
        return res.status(200).send(stale.data.indexXml);
      }
    } catch (_) {}
    return res.status(500).send('Sitemap temporarily unavailable');
  }
});

app.get('/sitemap-index.xml', (_req, res) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).send(buildSitemapIndexXmlForTypes(getSiteUrl()));
});

app.get('/sitemap-pages.xml', async (req, res) => {
  const db = req.app.get('db') || pool;
  const baseUrl = getSiteUrl();
  const cacheKey = `pages:${baseUrl}`;
  if (db === pool) {
    const cachedXml = sitemapSubCache.get(cacheKey);
    if (cachedXml) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(cachedXml);
    }
  }
  let lastmodIso = null;
  try {
    const r = await db.query(
      `SELECT MAX(created_at) AS latest FROM posts WHERE is_deleted = false AND (is_private IS NOT TRUE)`
    );
    if (r?.rows?.[0]?.latest) {
      lastmodIso = new Date(r.rows[0].latest).toISOString();
    }
  } catch (_) {}
  const xml = buildPagesSitemapXml(baseUrl, lastmodIso);
  if (db === pool) sitemapSubCache.set(cacheKey, xml);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).send(xml);
});

app.get('/sitemap-profiles.xml', async (req, res) => {
  const db = req.app.get('db') || pool;
  const baseUrl = getSiteUrl();
  const cacheKey = `profiles:${baseUrl}`;
  if (db === pool) {
    const cachedXml = sitemapSubCache.get(cacheKey);
    if (cachedXml) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(cachedXml);
    }
  }
  const xml = await buildProfilesSitemapXml(db, baseUrl);
  if (db === pool) sitemapSubCache.set(cacheKey, xml);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).send(xml);
});

app.get('/sitemap-tags.xml', async (req, res) => {
  const db = req.app.get('db') || pool;
  const baseUrl = getSiteUrl();
  const cacheKey = `tags:${baseUrl}`;
  if (db === pool) {
    const cachedXml = sitemapSubCache.get(cacheKey);
    if (cachedXml) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(cachedXml);
    }
  }
  const xml = await buildTagsSitemapXml(db, baseUrl);
  if (db === pool) sitemapSubCache.set(cacheKey, xml);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).send(xml);
});

app.get('/sitemap-videos.xml', async (req, res) => {
  const db = req.app.get('db') || pool;
  const baseUrl = getSiteUrl();
  const cacheKey = `videos:${baseUrl}`;
  if (db === pool) {
    const cachedXml = sitemapSubCache.get(cacheKey);
    if (cachedXml) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(cachedXml);
    }
  }
  const xml = await buildVideoSitemapXml(db, baseUrl);
  if (db === pool) sitemapSubCache.set(cacheKey, xml);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).send(xml);
});

app.get('/sitemap-:page.xml', async (req, res) => {
  try {
    const pageNum = parseInt(req.params.page, 10);
    if (!Number.isInteger(pageNum) || pageNum < 1) {
      return res.status(404).send('Sitemap page not found');
    }

    const baseUrl = getSiteUrl();
    const db = req.app.get('db') || pool;
    const data = await getCachedSitemapData(db, baseUrl);

    const pageXml = data.pages[pageNum - 1];
    if (!pageXml) {
      return res.status(404).send('Sitemap page not found');
    }

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).send(pageXml);
  } catch (err) {
    logger.error({ err }, 'Sitemap page generation failed');
    res.status(500).send('Internal Server Error generating sitemap');
  }
});

// Serve IndexNow verification key file (<32-char lowercase alphanumeric>.txt) as text/plain
app.get(/^\/([a-z0-9]{32})\.txt$/, (req, res, next) => {
  const requestedKey = String(req.params[0] || '');
  const envKey = String(process.env.INDEXNOW_KEY || '').trim();
  if (envKey && envKey === requestedKey) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.status(200).send(requestedKey);
  }
  const publicKeyFile = path.join(__dirname, '../frontend/public', `${requestedKey}.txt`);
  if (fs.existsSync(publicKeyFile)) {
    const content = fs.readFileSync(publicKeyFile, 'utf8').trim();
    if (content === requestedKey) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.status(200).send(content);
    }
  }
  return next();
});

// ============================================
// Frontend Static + SPA Fallback (after SEO prerender & XML routes)
// ============================================
const frontendBuildDir = path.join(__dirname, '../frontend/build');
const frontendBuildIndex = path.join(frontendBuildDir, 'index.html');
const frontendPublicIndex = path.join(__dirname, '../frontend/public/index.html');
if (fs.existsSync(frontendBuildDir)) {
  app.use(express.static(frontendBuildDir, { index: false }));
}

const STATIC_EXT_RE = /\.(?:js|css|map|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot|json|xml|txt|md|mp4|webm|mov)$/i;
app.get('*', (req, res, next) => {
  if (
    req.path.startsWith('/api/') ||
    req.path === '/api' ||
    req.path.startsWith('/health') ||
    req.path.startsWith('/uploads/') ||
    req.path.startsWith('/media/') ||
    STATIC_EXT_RE.test(req.path)
  ) {
    return next();
  }
  const indexFile = fs.existsSync(frontendBuildIndex) ? frontendBuildIndex : frontendPublicIndex;
  if (!fs.existsSync(indexFile)) {
    return next();
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Vary', 'User-Agent');
  return res.sendFile(indexFile);
});

// ============================================
// 404 Handler
// ============================================
app.use((req, res) => {
  res.status(404).json({
    error: {
      message: 'Route not found',
      code: 'NOT_FOUND',
    },
  });
});

// ============================================
// Central Error Handler - MUST BE LAST!
// ============================================
app.use(errorHandler);

module.exports = app;

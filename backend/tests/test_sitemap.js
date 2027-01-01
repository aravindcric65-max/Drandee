/**
 * test_sitemap.js
 *
 * Tests for real backend/app.js routes (/sitemap.xml, /robots.txt),
 * frontend/public/robots.txt, and frontend/vercel.json domain-migration rules.
 * Run: node backend/tests/test_sitemap.js
 */

'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('../app');

// ── Helpers ────────────────────────────────────────────────────────

function createMockDb({ users = [], posts = [] } = {}) {
  const queries = [];
  return {
    queries,
    async query(sql, params) {
      queries.push({ sql, params });
      if (/FROM\s+users\b/i.test(sql) && !/FROM\s+posts\b/i.test(sql)) {
        // Simulate real SQL visibility filter so mixed test fixtures prove exclusion
        const filtered = users.filter(u =>
          (u.is_protected === false || u.is_protected == null) &&
          (u.account_status == null || u.account_status === 'ACTIVE') &&
          u.username != null &&
          u.username !== ''
        );
        return { rows: filtered };
      }
      if (/FROM\s+posts\b/i.test(sql)) {
        const filtered = posts.filter(p =>
          p.is_deleted === false &&
          p.is_private === false &&
          (p.moderation_status === 'approved' || p.moderation_status == null) &&
          (p.user_is_protected === false || p.user_is_protected == null) &&
          (p.user_account_status == null || p.user_account_status === 'ACTIVE')
        );
        return { rows: filtered };
      }
      return { rows: [] };
    },
  };
}

async function startServer(expressApp, port = 0) {
  return new Promise((resolve) => {
    const server = http.createServer(expressApp);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

async function stopServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function get(server, urlPath) {
  const port = server.address().port;
  return new Promise((resolve, reject) => {
    const options = { hostname: '127.0.0.1', port, path: urlPath, method: 'GET' };
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.end();
  });
}

function withSiteUrl(baseUrl, fn) {
  const origSiteUrl = process.env.SITE_URL;
  const origPublicBase = process.env.PUBLIC_BASE_URL;
  if (baseUrl !== undefined) {
    process.env.SITE_URL = baseUrl;
  } else {
    delete process.env.SITE_URL;
    delete process.env.PUBLIC_BASE_URL;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (origSiteUrl === undefined) delete process.env.SITE_URL;
      else process.env.SITE_URL = origSiteUrl;
      if (origPublicBase === undefined) delete process.env.PUBLIC_BASE_URL;
      else process.env.PUBLIC_BASE_URL = origPublicBase;
    });
}

// ── Test runner ────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
    failed++;
  }
}

// ── Sample data ────────────────────────────────────────────────────

const publicUser = {
  username: 'alice',
  updated_at: new Date('2024-01-15T10:00:00Z'),
  is_protected: false,
  account_status: 'ACTIVE',
};

const bannedUser = {
  username: 'banned_user',
  updated_at: new Date('2024-01-10T08:00:00Z'),
  is_protected: false,
  account_status: 'BANNED',
};

const suspendedUser = {
  username: 'suspended_user',
  updated_at: new Date('2024-01-10T08:00:00Z'),
  is_protected: false,
  account_status: 'SUSPENDED',
};

const protectedUser = {
  username: 'private_profile',
  updated_at: new Date('2024-01-12T09:00:00Z'),
  is_protected: true,
  account_status: 'ACTIVE',
};

const nullUsernameUser = {
  username: null,
  updated_at: new Date('2024-01-11T07:00:00Z'),
  is_protected: false,
  account_status: 'ACTIVE',
};

const publicPost = {
  id: 101,
  created_at: new Date('2026-10-01T12:30:00Z'),
  is_deleted: false,
  is_private: false,
  moderation_status: 'approved',
  user_is_protected: false,
  user_account_status: 'ACTIVE',
};

const deletedPost = {
  id: 102,
  created_at: new Date('2026-10-02T12:30:00Z'),
  is_deleted: true,
  is_private: false,
  moderation_status: 'approved',
  user_is_protected: false,
  user_account_status: 'ACTIVE',
};

const privatePost = {
  id: 103,
  created_at: new Date('2026-10-03T12:30:00Z'),
  is_deleted: false,
  is_private: true,
  moderation_status: 'approved',
  user_is_protected: false,
  user_account_status: 'ACTIVE',
};

const unapprovedPost = {
  id: 104,
  created_at: new Date('2026-10-04T12:30:00Z'),
  is_deleted: false,
  is_private: false,
  moderation_status: 'rejected',
  user_is_protected: false,
  user_account_status: 'ACTIVE',
};

const protectedCreatorPost = {
  id: 105,
  created_at: new Date('2026-10-05T12:30:00Z'),
  is_deleted: false,
  is_private: false,
  moderation_status: 'approved',
  user_is_protected: true,
  user_account_status: 'ACTIVE',
};

(async () => {
console.log('\nGROUP A — Vercel config & canonical domain verification\n');

await (async () => {
  const vercelJsonPath = path.join(__dirname, '../../frontend/vercel.json');

  await test('A1. vercel.json: /sitemap.xml route is NOT a self-loop', () => {
    const vercelJson = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
    assert.ok(Array.isArray(vercelJson.routes), 'vercelJson.routes array must exist');
    const sitemapRoute = vercelJson.routes.find(r => r.src && r.src.includes('sitemap'));
    assert.ok(sitemapRoute, '/sitemap.xml route entry must exist');
    assert.notStrictEqual(sitemapRoute.dest, '/sitemap.xml');
    assert.ok(sitemapRoute.dest.includes('drandee.onrender.com'));
  });

  await test('A2. vercel.json: /robots.txt route is NOT a self-loop', () => {
    const vercelJson = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
    const robotsRoute = vercelJson.routes.find(r => r.src && r.src.includes('robots'));
    assert.ok(robotsRoute, '/robots.txt route entry must exist');
    assert.notStrictEqual(robotsRoute.dest, '/robots.txt');
    assert.ok(robotsRoute.dest.includes('drandee.onrender.com'));
  });

  await test('A2b. vercel.json: 301 redirect from drandee.vercel.app to https://drandee.in/$1', () => {
    const vercelJson = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
    const vercelRedir = vercelJson.routes.find(r => r.status === 301 && r.has?.some(h => h.type === 'host' && h.value === 'drandee.vercel.app'));
    assert.ok(vercelRedir && vercelRedir.headers?.Location === 'https://drandee.in/$1');
  });

  await test('A2c. vercel.json: preview/non-canonical hosts get X-Robots-Tag: noindex, nofollow', () => {
    const vercelJson = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
    const noindexRule = vercelJson.routes.find(r =>
      r.missing?.some(m => m.type === 'host' && m.value === 'drandee.in') &&
      r.headers?.['X-Robots-Tag']?.includes('noindex')
    );
    assert.ok(noindexRule, 'X-Robots-Tag noindex rule for non-production hosts must exist');
  });

  await test('A3. frontend/public/robots.txt matches backend directives and Sitemap URL', () => {
    const robotsTxtPath = path.join(__dirname, '../../frontend/public/robots.txt');
    const content = fs.readFileSync(robotsTxtPath, 'utf8');
    assert.ok(content.includes('Allow: /'));
    assert.ok(content.includes('Disallow: /search?'));
    assert.ok(content.indexOf('Disallow: /search?') < content.indexOf('Disallow: /api/'));
    assert.ok(content.includes('Disallow: /api/'));
    assert.ok(content.includes('Disallow: /admin/'));
    assert.ok(content.includes('Disallow: /settings'));
    assert.ok(content.includes('Disallow: /login'));
    assert.ok(content.includes('User-agent: GPTBot\nAllow: /') || content.includes('User-agent: GPTBot\r\nAllow: /'));
    assert.ok(content.includes('Sitemap: https://drandee.in/sitemap.xml'));
  });
})();

await withSiteUrl(undefined, async () => {
  const mockDb = createMockDb({
    users: [publicUser, bannedUser, suspendedUser, protectedUser, nullUsernameUser],
    posts: [publicPost, deletedPost, privatePost, unapprovedPost, protectedCreatorPost],
  });
  app.set('db', mockDb);
  const server = await startServer(app);

  await test('A4. sitemap: uses canonical https://drandee.in domain by default', async () => {
    const { body } = await get(server, '/sitemap.xml');
    assert.ok(!body.includes('drandee.app'));
    assert.ok(!body.includes('drandee.vercel.app'));
    assert.ok(body.includes('https://drandee.in/'));
  });

  await test('A5. sitemap: includes all 11 static landing routes, /v/:id, /post/:id, and /u/:username', async () => {
    const { body } = await get(server, '/sitemap.xml');
    for (const p of ['/', '/explore', '/search', '/about', '/how-it-works', '/creators', '/for-brands', '/creator-guidelines', '/faq', '/terms', '/privacy']) {
      assert.ok(body.includes(`<loc>https://drandee.in${p}</loc>`), `Missing static route ${p}`);
    }
    assert.ok(body.includes('<loc>https://drandee.in/v/101</loc>'));
    assert.ok(body.includes('<loc>https://drandee.in/post/101</loc>'));
    assert.ok(body.includes('<loc>https://drandee.in/u/alice</loc>'));
    assert.ok(!body.includes('/creator/'));
  });

  await test('A6. sitemap: returns 200 with Content-Type application/xml; charset=utf-8 and Cache-Control', async () => {
    const { status, headers } = await get(server, '/sitemap.xml');
    assert.strictEqual(status, 200);
    assert.strictEqual(headers['content-type'], 'application/xml; charset=utf-8');
    assert.ok(String(headers['cache-control'] || '').includes('public'));
  });

  await test('A7. sitemap: valid XML declaration without BOM and includes <changefreq> on static routes', async () => {
    const { body } = await get(server, '/sitemap.xml');
    assert.ok(!body.startsWith('\uFEFF'), 'XML must not contain UTF-8 BOM');
    assert.ok(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(body.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
    assert.ok(body.includes('<changefreq>hourly</changefreq>'));
  });

  await test('A8. sitemap: excludes deleted, private, unapproved posts and banned/suspended/protected users', async () => {
    const { body } = await get(server, '/sitemap.xml');
    assert.ok(!body.includes('/v/102'));
    assert.ok(!body.includes('/v/103'));
    assert.ok(!body.includes('/v/104'));
    assert.ok(!body.includes('/v/105'));
    assert.ok(!body.includes('/u/banned_user'));
    assert.ok(!body.includes('/u/suspended_user'));
    assert.ok(!body.includes('/u/private_profile'));
    const postsSql = mockDb.queries.find(q => /FROM\s+posts\s+p\b/i.test(q.sql));
    assert.ok(postsSql && postsSql.sql.includes('p.is_deleted = false'));
    assert.ok(postsSql.sql.includes('p.is_private = false'));
    assert.ok(postsSql.sql.includes("u.account_status = 'ACTIVE'"));
    assert.ok(Array.isArray(postsSql.params) && postsSql.params.length === 1);
  });

  await stopServer(server);
});

console.log('\nGROUP B — Preservation & robots.txt tests\n');

await (async () => {
  const vercelJsonPath = path.join(__dirname, '../../frontend/vercel.json');

  await test('B1. vercel.json: /.* 404 catch-all is the LAST route and SPA fallback routes point to /index.html', () => {
    const vercelJson = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
    const lastRoute = vercelJson.routes[vercelJson.routes.length - 1];
    assert.strictEqual(lastRoute.src, '/.*');
    assert.strictEqual(lastRoute.status, 404);
    assert.strictEqual(lastRoute.dest, '/404.html');
    const spaRoute = vercelJson.routes.find(r => r.dest === '/index.html');
    assert.ok(spaRoute, 'SPA fallback route to /index.html must exist');
  });

  await test('B2. vercel.json: /api/(.*) proxy route is present', () => {
    const vercelJson = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
    const apiRoute = vercelJson.routes.find(r => r.src === '^/api/(.*)$');
    assert.ok(apiRoute && apiRoute.dest.includes('drandee.onrender.com'));
  });

  await test('B3. vercel.json: /v/([^/]+) proxy route is present', () => {
    const vercelJson = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
    const vRoute = vercelJson.routes.find(r => r.src === '^/v/([^/]+)$');
    assert.ok(vRoute && vRoute.dest.includes('drandee.onrender.com'));
  });

  await test('D1. vercel.json: CSP removes retired imagekit origins and includes supabase', () => {
    const raw = fs.readFileSync(vercelJsonPath, 'utf8');
    assert.ok(!/imagekit\.io/i.test(raw), 'vercel.json must not reference imagekit.io');
    assert.ok(raw.includes('https://*.supabase.co'), 'vercel.json CSP must allow supabase.co');
  });

  await test('D2. vercel.json: crawler User-Agent routes on /, public pages, and /u/* proxy to Express BEFORE filesystem', () => {
    const vercelJson = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
    const fsIdx = vercelJson.routes.findIndex(r => r.handle === 'filesystem');
    assert.ok(fsIdx > 0, 'handle: filesystem must exist');

    const rootBotIdx = vercelJson.routes.findIndex(
      r => r.src === '^/$' && Array.isArray(r.has) && r.has.some(h => h.key === 'user-agent' && h.value.toLowerCase().includes('googlebot'))
    );
    assert.ok(rootBotIdx !== -1 && rootBotIdx < fsIdx, 'Root bot-UA proxy rule must run before filesystem');
    assert.ok(vercelJson.routes[rootBotIdx].dest === 'https://drandee.onrender.com/');
    assert.ok(vercelJson.routes[rootBotIdx].headers?.Vary === 'User-Agent');

    const profileBotIdx = vercelJson.routes.findIndex(
      r => r.src && r.src.includes('(u|tag|creator|profile)') && Array.isArray(r.has)
    );
    assert.ok(profileBotIdx !== -1 && profileBotIdx < fsIdx, 'Profile/tag bot-UA proxy rule must run before filesystem');

    const sitemapIdxRoute = vercelJson.routes.findIndex(r => r.src && r.src.includes('sitemap-(index|pages'));
    assert.ok(sitemapIdxRoute !== -1 && sitemapIdxRoute < fsIdx, 'Sub-sitemap routes must run before filesystem');

    const exploreRedir = vercelJson.routes.find(r => r.src === '^/explore$' && r.status === 308);
    assert.ok(!exploreRedir, '/explore must not 308 redirect to /search');
  });
})();

await withSiteUrl(undefined, async () => {
  app.set('db', createMockDb({}));
  const server = await startServer(app);

  await test('B9. robots.txt blocks /search? before /api/, allows /search, and explicitly allows AI crawlers', async () => {
    const { body, headers } = await get(server, '/robots.txt');
    assert.ok(headers['content-type'].includes('text/plain'));
    assert.ok(body.includes('User-agent: *'));
    assert.ok(body.includes('Allow: /'));
    assert.ok(body.includes('Disallow: /search?'));
    assert.ok(body.indexOf('Disallow: /search?') < body.indexOf('Disallow: /api/'));
    assert.ok(!/^Disallow:\s*\/search$/m.test(body), 'bare /search must stay crawlable');
    assert.ok(body.includes('Disallow: /api/'));
    assert.ok(body.includes('Disallow: /admin/'));
    assert.ok(body.includes('Disallow: /settings'));
    assert.ok(body.includes('Disallow: /login'));
    for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) {
      assert.ok(body.includes(`User-agent: ${bot}\nAllow: /`), `${bot} must be explicitly allowed`);
    }
    assert.ok(!body.includes('Googlebot'));
    assert.ok(!body.includes('Bingbot'));
  });

  await test('B11. robots.txt defaults Sitemap to https://drandee.in/sitemap.xml', async () => {
    const { body } = await get(server, '/robots.txt');
    assert.ok(body.includes('Sitemap: https://drandee.in/sitemap.xml'));
  });

  await test('B12. robots.txt: SITE_URL env var controls Sitemap domain', async () => {
    await withSiteUrl('https://custom.example.com', async () => {
      const { body } = await get(server, '/robots.txt');
      assert.ok(body.includes('Sitemap: https://custom.example.com/sitemap.xml'));
    });
  });

  await stopServer(server);
});

console.log('\nGROUP C — Sitemap priorities, lastmod, and encoding\n');

await withSiteUrl(undefined, async () => {
  app.set('db', createMockDb({ users: [publicUser], posts: [publicPost] }));
  const server = await startServer(app);

  await test('C1. sitemap: exact priority and changefreq on public static pages with dynamic lastmod fallback', async () => {
    const { body } = await get(server, '/sitemap.xml');
    const homeBlock = body.split('<loc>https://drandee.in/</loc>')[1].split('</url>')[0];
    assert.ok(homeBlock.includes('<priority>1.0</priority>') && homeBlock.includes('<changefreq>daily</changefreq>'));
    const exploreBlock = body.split('<loc>https://drandee.in/explore</loc>')[1].split('</url>')[0];
    assert.ok(exploreBlock.includes('<priority>0.9</priority>') && exploreBlock.includes('<changefreq>hourly</changefreq>'));
    const aboutBlock = body.split('<loc>https://drandee.in/about</loc>')[1].split('</url>')[0];
    assert.ok(aboutBlock.includes('<priority>0.7</priority>') && aboutBlock.includes('<changefreq>monthly</changefreq>'));
    assert.ok(aboutBlock.includes('<lastmod>'));
    assert.ok(!aboutBlock.includes('2026-11-28'), 'static pages must not use legacy hardcoded 2026-11-28 lastmod');
    const lastmodMatch = aboutBlock.match(/<lastmod>([^<]+)<\/lastmod>/);
    assert.ok(lastmodMatch && Date.parse(lastmodMatch[1]) >= Date.parse('2027-01-01T00:00:00.000Z'));
    const termsBlock = body.split('<loc>https://drandee.in/terms</loc>')[1].split('</url>')[0];
    assert.ok(termsBlock.includes('<priority>0.3</priority>') && termsBlock.includes('<changefreq>yearly</changefreq>'));
  });

  await test('C2. sitemap: /v/:id and /post/:id have priority 0.8 and /u/:username has priority 0.7', async () => {
    const { body } = await get(server, '/sitemap.xml');
    const vBlock = body.split('<loc>https://drandee.in/v/101</loc>')[1].split('</url>')[0];
    assert.ok(vBlock.includes('<priority>0.8</priority>'));
    assert.ok(vBlock.includes('<lastmod>2026-10-01T12:30:00.000Z</lastmod>'));
    const postBlock = body.split('<loc>https://drandee.in/post/101</loc>')[1].split('</url>')[0];
    assert.ok(postBlock.includes('<priority>0.8</priority>'));
    const userBlock = body.split('<loc>https://drandee.in/u/alice</loc>')[1].split('</url>')[0];
    assert.ok(userBlock.includes('<priority>0.7</priority>'));
    assert.ok(userBlock.includes('<lastmod>2024-01-15T10:00:00.000Z</lastmod>'));
  });

  await test('C3. sitemap-index.xml lists the 4 child sitemaps without rate-limit headers and no BOM', async () => {
    const { status, headers, body } = await get(server, '/sitemap-index.xml');
    assert.strictEqual(status, 200);
    assert.strictEqual(headers['content-type'], 'application/xml; charset=utf-8');
    assert.ok(!headers['ratelimit-limit'], 'sitemap-index must not be throttled by rate limiter');
    assert.ok(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    for (const child of ['sitemap-pages.xml', 'sitemap-profiles.xml', 'sitemap-tags.xml', 'sitemap-videos.xml']) {
      assert.ok(body.includes(`<loc>https://drandee.in/${child}</loc>`), `Missing ${child}`);
    }
  });

  await test('C4. IndexNow key endpoint serves 32-char key as text/plain 200 before SPA catch-all', async () => {
    const { status, headers, body } = await get(server, '/o0gyujneq2s761vklxhmprdf4cw89tb5.txt');
    assert.strictEqual(status, 200);
    assert.ok(String(headers['content-type'] || '').includes('text/plain'));
    assert.strictEqual(body, 'o0gyujneq2s761vklxhmprdf4cw89tb5');
  });

  await stopServer(server);
});

await withSiteUrl(undefined, async () => {
  app.set('db', createMockDb({ users: [{ username: 'bob', updated_at: null, is_protected: false, account_status: 'ACTIVE' }] }));
  const server = await startServer(app);

  await test('C5. sitemap: no <lastmod> tag when updated_at is null', async () => {
    const { body } = await get(server, '/sitemap.xml');
    const bobSection = body.split('/u/bob')[1] || '';
    assert.ok(!bobSection.split('</url>')[0].includes('<lastmod>'));
  });

  await stopServer(server);
});

await withSiteUrl(undefined, async () => {
  app.set('db', createMockDb({ users: [{ username: 'hello world&<test>', updated_at: null, is_protected: false, account_status: 'ACTIVE' }] }));
  const server = await startServer(app);

  await test('C6. sitemap: special chars in username are URL-encoded and XML-safe', async () => {
    const { body } = await get(server, '/sitemap.xml');
    assert.ok(body.includes('/u/hello%20world%26%3Ctest%3E'));
  });

  await stopServer(server);
});

await withSiteUrl(undefined, async () => {
  app.set('db', createMockDb({
    users: [
      { username: 'alice', updated_at: null, is_protected: false, account_status: 'ACTIVE' },
      { username: 'testuser', updated_at: null, is_protected: false, account_status: 'ACTIVE' },
      { username: 'drandeeuser', updated_at: null, is_protected: false, account_status: 'ACTIVE' },
      { username: 'drandeeuser', updated_at: null, is_protected: false, account_status: 'ACTIVE' },
      { username: 'Alice', updated_at: null, is_protected: false, account_status: 'ACTIVE' },
    ],
  }));
  const server = await startServer(app);

  await test('C8. sitemap: excludes testuser/drandeeuser/drandreeuser and deduplicates case-insensitive usernames', async () => {
    const { body } = await get(server, '/sitemap.xml');
    assert.ok(!body.includes('/u/testuser'));
    assert.ok(!body.includes('/u/drandeeuser'));
    assert.ok(!body.includes('/u/drandreeuser'));
    const aliceCount = (body.match(/\/u\/alice</gi) || []).length;
    assert.strictEqual(aliceCount, 1);
  });

  await stopServer(server);
});

await (async () => {
  await test('C7. frontend/public/ does NOT contain static sitemap.xml', () => {
    const sitemapPath = path.join(__dirname, '../../frontend/public/sitemap.xml');
    assert.ok(!fs.existsSync(sitemapPath));
  });
})();

console.log('\n────────────────────────────────────────');
console.log(`  Results: ${passed} passed, ${failed} failed`);
console.log('────────────────────────────────────────\n');

process.exitCode = failed > 0 ? 1 : 0;
try {
  const { pool } = require('../config/database');
  await pool.end();
} catch (_) {}
setImmediate(() => process.exit(process.exitCode));
})();

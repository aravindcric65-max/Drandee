'use strict';

/**
 * Offline SEO / Prerender / JSON-LD / Sitemap verification script.
 * Boots backend/app.js in-process on a random localhost port with a mocked query layer
 * seeded with 3 fixture users and fixture posts — zero network / zero live Neon DB required.
 *
 * Usage: node scripts/verify_seo_local.js (from C:\dev\Drandee\backend)
 */

process.env.NODE_ENV = 'production';

const http = require('http');
const app = require('../app');

const FIXTURE_USERS = [
  {
    id: 10,
    name: 'Alice Tamil',
    username: 'alice',
    bio: 'Independent Tamil & English filmmaker on Drandee.',
    profile_pic: 'https://cdn.example.com/avatars/alice.jpg',
    niche: 'Filmmaking',
    is_protected: false,
    account_status: 'ACTIVE',
    updated_at: new Date('2026-12-28T00:00:00Z'),
  },
  {
    id: 11,
    name: 'Kavin Beats',
    username: 'kavin_beats',
    bio: 'Indie sound designer and vertical Reels creator.',
    profile_pic: 'https://cdn.example.com/avatars/kavin.jpg',
    niche: 'Music',
    is_protected: false,
    account_status: 'ACTIVE',
    updated_at: new Date('2026-12-27T00:00:00Z'),
  },
  {
    id: 12,
    name: 'Meera Writes',
    username: 'meera_writes',
    bio: 'Essays and cultural commentary on Drandee.',
    profile_pic: 'https://cdn.example.com/avatars/meera.jpg',
    niche: 'Writing',
    is_protected: false,
    account_status: 'ACTIVE',
    updated_at: new Date('2026-12-26T00:00:00Z'),
  },
];

const FIXTURE_POSTS = [
  {
    id: 26,
    caption: 'My First Video on Drandee',
    text_body: null,
    image_url: null,
    thumbnail_url: 'https://cdn.example.com/thumbs/26.jpg',
    video_url: 'https://cdn.example.com/videos/26.mp4',
    content_type: 'reel',
    post_type: 'video',
    type: 'video',
    duration: 28,
    duration_ms: 28000,
    tags: ['drandee', 'tamil'],
    created_at: new Date('2026-12-19T10:00:00Z'),
    status: 'ready',
    scheduled_at: null,
    is_private: false,
    is_deleted: false,
    moderation_status: 'approved',
    creator_name: 'Alice Tamil',
    creator_id: 10,
    total_respects: 45,
    watch_count: 290,
    comment_count: 6,
    owner_name: 'Alice Tamil',
    owner_username: 'alice',
    creator_username: 'alice',
    is_protected: false,
    account_status: 'ACTIVE',
  },
  {
    id: 101,
    caption: 'Chennai Dawn Documentary in 4K',
    text_body: null,
    image_url: null,
    thumbnail_url: 'https://cdn.example.com/thumbs/101.jpg',
    video_url: 'https://cdn.example.com/videos/101.mp4',
    content_type: 'long_form',
    post_type: 'video',
    type: 'video',
    duration: 215,
    duration_ms: 215000,
    tags: ['tamil', 'chennai', 'documentary'],
    created_at: new Date('2026-12-20T10:00:00Z'),
    status: 'ready',
    scheduled_at: null,
    is_private: false,
    is_deleted: false,
    moderation_status: 'approved',
    creator_name: 'Alice Tamil',
    creator_id: 10,
    total_respects: 84,
    watch_count: 510,
    comment_count: 11,
    owner_name: 'Alice Tamil',
    owner_username: 'alice',
    creator_username: 'alice',
    is_protected: false,
    account_status: 'ACTIVE',
  },
  {
    id: 102,
    caption: 'Midnight Monsoon Acoustic Reel',
    text_body: null,
    image_url: null,
    thumbnail_url: 'https://cdn.example.com/thumbs/102.jpg',
    video_url: 'https://cdn.example.com/videos/102.mp4',
    content_type: 'reel',
    post_type: 'video',
    type: 'video',
    duration: 42,
    duration_ms: 42000,
    tags: ['music', 'indie'],
    created_at: new Date('2026-12-21T10:00:00Z'),
    status: 'ready',
    scheduled_at: null,
    is_private: false,
    is_deleted: false,
    moderation_status: 'approved',
    creator_name: 'Kavin Beats',
    creator_id: 11,
    total_respects: 61,
    watch_count: 340,
    comment_count: 7,
    owner_name: 'Kavin Beats',
    owner_username: 'kavin_beats',
    creator_username: 'kavin_beats',
    is_protected: false,
    account_status: 'ACTIVE',
  },
  {
    id: 103,
    caption: 'Why multilingual discovery matters',
    text_body: 'Searching without English stemming preserves Tamil and Hindi intent.',
    image_url: null,
    thumbnail_url: null,
    video_url: null,
    content_type: 'text',
    post_type: 'text',
    type: 'text',
    duration: null,
    duration_ms: null,
    tags: ['tamil', 'discovery'],
    created_at: new Date('2026-12-22T10:00:00Z'),
    status: 'ready',
    scheduled_at: null,
    is_private: false,
    is_deleted: false,
    moderation_status: 'approved',
    creator_name: 'Meera Writes',
    creator_id: 12,
    total_respects: 33,
    watch_count: 0,
    comment_count: 9,
    owner_name: 'Meera Writes',
    owner_username: 'meera_writes',
    creator_username: 'meera_writes',
    is_protected: false,
    account_status: 'ACTIVE',
  },
  {
    id: 104,
    caption: 'Archived campaign #drandeeviral #drandeecreators',
    text_body: null,
    image_url: null,
    thumbnail_url: null,
    video_url: null,
    content_type: 'text',
    post_type: 'text',
    type: 'text',
    duration: null,
    duration_ms: null,
    tags: ['drandeeviral', 'drandeecreators'],
    created_at: new Date('2026-12-18T10:00:00Z'),
    status: 'ready',
    scheduled_at: null,
    is_private: false,
    is_deleted: true,
    moderation_status: 'approved',
    creator_name: 'Alice Tamil',
    creator_id: 10,
    total_respects: 0,
    watch_count: 0,
    comment_count: 0,
    owner_name: 'Alice Tamil',
    owner_username: 'alice',
    creator_username: 'alice',
    is_protected: false,
    account_status: 'ACTIVE',
  },
];

const stubDb = {
  async query(sql, params = []) {
    const s = String(sql).replace(/\s+/g, ' ');
    if (s.includes('FROM posts p') && s.includes('WHERE p.id = $1')) {
      const targetId = Number(params[0]);
      const found = FIXTURE_POSTS.find((p) => p.id === targetId);
      return { rows: found ? [found] : [] };
    }
    if (s.includes('FROM hashtags WHERE LOWER')) {
      const targetTag = String(params[0] || '').toLowerCase();
      const seededHashtags = ['rajinism', 'drandeeviral', 'drandeecreators'];
      return { rows: seededHashtags.includes(targetTag) ? [{ '?column?': 1 }] : [] };
    }
    if (s.includes('FROM users') && s.includes('LOWER(username) = LOWER($1)')) {
      const uname = String(params[0] || '').toLowerCase();
      const found = FIXTURE_USERS.find((u) => u.username.toLowerCase() === uname);
      return { rows: found ? [found] : [] };
    }
    if (s.includes('EXISTS ( SELECT 1 FROM unnest')) {
      const targetTag = String(params[0] || '').toLowerCase();
      const isPublicFixturePost = (p) => !p.is_deleted && !p.is_private;
      const matchesFixtureTag = (p) =>
        (Array.isArray(p.tags) && p.tags.some((t) => String(t).toLowerCase() === targetTag)) ||
        String(p.caption || '').toLowerCase().includes(`#${targetTag}`);
      const cnt = FIXTURE_POSTS.filter((p) => isPublicFixturePost(p) && matchesFixtureTag(p)).length;
      const totalCnt = FIXTURE_POSTS.filter(matchesFixtureTag).length;
      return { rows: [{ cnt, total_cnt: totalCnt }] };
    }
    if (s.includes('FROM follows WHERE following_id')) return { rows: [{ cnt: 140 }] };
    if (s.includes('FROM posts WHERE COALESCE(creator_id, user_id)')) return { rows: [{ cnt: 12 }] };
    if (s.includes('ORDER BY COALESCE(respect_score')) {
      return { rows: FIXTURE_USERS.map((u) => ({ username: u.username, name: u.name })) };
    }
    if (s.includes('GROUP BY TRIM(LEADING')) {
      return {
        rows: [
          { tag_name: 'tamil', cnt: 2, lastmod: new Date('2026-12-28T00:00:00Z') },
          { tag_name: 'chennai', cnt: 1, lastmod: new Date('2026-12-28T00:00:00Z') },
          { tag_name: 'music', cnt: 1, lastmod: new Date('2026-12-27T00:00:00Z') },
        ],
      };
    }
    if (s.includes('FROM users') && s.includes('LIMIT $1')) {
      return { rows: FIXTURE_USERS.map((u) => ({ username: u.username, updated_at: u.updated_at })) };
    }
    if (s.includes('p.video_url IS NOT NULL')) {
      return { rows: FIXTURE_POSTS.filter((p) => !p.is_deleted && !p.is_private && Boolean(p.video_url)) };
    }
    if (s.includes('FROM posts p') && s.includes('LIMIT $1')) {
      return { rows: FIXTURE_POSTS.filter((p) => !p.is_deleted && !p.is_private) };
    }
    return { rows: [] };
  },
};

function fetchLocal(port, reqPath) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: reqPath }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}

function extractJsonLdTypes(html) {
  const types = [];
  const matches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of matches) {
    try {
      const parsed = JSON.parse(m[1]);
      if (parsed && parsed['@type']) types.push(parsed['@type']);
    } catch (_) {}
  }
  return types;
}

(async () => {
  app.set('db', stubDb);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();

  const htmlRoutes = [
    { path: '/', expectedLd: ['Organization', 'WebSite'] },
    { path: '/explore', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/about', expectedLd: ['BreadcrumbList'] },
    { path: '/how-it-works', expectedLd: ['BreadcrumbList'] },
    { path: '/creators', expectedLd: ['BreadcrumbList'] },
    { path: '/for-brands', expectedLd: ['BreadcrumbList'] },
    { path: '/search', expectedLd: ['Organization', 'WebSite'] },
    { path: '/tag/drandee', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/tag/tamil', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/tag/drandeeviral', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/tag/drandeecreators', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/tag/rajinism', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/tag/comedy', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/tag/travel', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/tag/music', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/tag/tech', expectedLd: ['CollectionPage', 'BreadcrumbList'] },
    { path: '/u/alice', expectedLd: ['ProfilePage', 'BreadcrumbList'] },
    { path: '/post/26-my-slug', expectedLd: ['VideoObject', 'BreadcrumbList'] },
    { path: '/post/101', expectedLd: ['VideoObject', 'BreadcrumbList'] },
    { path: '/post/101-chennai-dawn-documentary', expectedLd: ['VideoObject', 'BreadcrumbList'] },
    { path: '/reel/102-monsoon-session', expectedLd: ['VideoObject', 'BreadcrumbList'] },
    { path: '/post/103', expectedLd: ['DiscussionForumPosting', 'BreadcrumbList'] },
  ];

  const xmlRoutes = [
    '/sitemap.xml',
    '/sitemap-index.xml',
    '/sitemap-pages.xml',
    '/sitemap-profiles.xml',
    '/sitemap-tags.xml',
    '/sitemap-videos.xml',
  ];

  let passed = 0;
  let failed = 0;

  try {
    console.log('=== OFFLINE SEO PRERENDER & SITEMAP VERIFICATION ===');

    for (const r of htmlRoutes) {
      const res = await fetchLocal(port, r.path);
      const titleMatch = res.body.match(/<title>([^<]+)<\/title>/i);
      const canonMatch = res.body.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
      const headMatch = res.body.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
      const headHtml = headMatch ? headMatch[1] : '';
      const hasDesc = /<meta\s+name=["']description["']\s+content=["'][^"']+["']/i.test(res.body);
      const hasCanon = Boolean(canonMatch && canonMatch[1]);
      const contentType = String(res.headers['content-type'] || '');
      const hasUtf8Header = /charset=utf-8/i.test(contentType);
      const firstTagMatch = headHtml.trim().match(/^<meta\s+charset=["']utf-8["']\s*\/?>/i);
      const noCorruption = !String(titleMatch?.[1] || '').includes('???');
      const noCraNoscript = !res.body.includes('You need to enable JavaScript to run this app.');
      const noImagekitHead = !headHtml.includes('ik.imagekit.io');
      const ldTypes = extractJsonLdTypes(res.body);
      const missingLd = r.expectedLd.filter((t) => !ldTypes.includes(t));
      const requiredAnchors = [
        '/explore',
        '/creators',
        '/for-brands',
        '/how-it-works',
        '/about',
        '/creator-guidelines',
        '/faq',
        '/terms',
        '/privacy',
      ];
      const hasAllRequiredAnchors = requiredAnchors.every((href) => {
        const re = new RegExp(`<a\\b[^>]*href=["']${href}["'][^>]*>`, 'i');
        const m = re.exec(res.body);
        if (!m) return false;
        const attrs = m[0];
        if (/\bonclick=/i.test(attrs)) return false;
        if (/rel=["'][^"']*nofollow/i.test(attrs)) return false;
        return true;
      });

      let extraOk = true;
      if (r.path === '/u/alice') {
        extraOk =
          String(titleMatch?.[1] || '').includes('alice') &&
          canonMatch?.[1] === 'https://drandee.in/u/alice';
      } else if (r.path === '/tag/drandee' || r.path === '/tag/music') {
        const tName = r.path.slice('/tag/'.length);
        const notNoindex = !/<meta\s+name=["']robots["']\s+content=["'][^"']*noindex/i.test(res.body);
        extraOk = canonMatch?.[1] === `https://drandee.in/tag/${tName}` && notNoindex;
      } else if (
        r.path === '/tag/drandeeviral' ||
        r.path === '/tag/drandeecreators' ||
        r.path === '/tag/rajinism' ||
        r.path === '/tag/comedy' ||
        r.path === '/tag/travel' ||
        r.path === '/tag/tech'
      ) {
        const tName = r.path.slice('/tag/'.length);
        const notNoindex = !/<meta\s+name=["']robots["']\s+content=["'][^"']*noindex/i.test(res.body);
        extraOk =
          canonMatch?.[1] === `https://drandee.in/tag/${tName}` &&
          notNoindex &&
          res.body.includes(`No posts for #${tName} yet. Explore trending topics.`) &&
          res.body.includes('href="/explore"') &&
          res.body.includes(`Browse #${tName} posts and creators on Drandee.`);
      } else if (r.path === '/tag/tamil') {
        extraOk =
          canonMatch?.[1] === 'https://drandee.in/tag/tamil' &&
          res.body.includes('href="/explore"') &&
          !/#tamil#[a-z]/i.test(res.body);
      } else if (r.path === '/post/26-my-slug') {
        extraOk = canonMatch?.[1] === 'https://drandee.in/post/26';
      } else if (r.path === '/post/101-chennai-dawn-documentary') {
        extraOk = canonMatch?.[1] === 'https://drandee.in/post/101';
      } else if (r.path === '/reel/102-monsoon-session') {
        extraOk = canonMatch?.[1] === 'https://drandee.in/reel/102';
      } else if (r.path === '/explore') {
        extraOk = /<h1[^>]*>Explore Drandee<\/h1>/i.test(res.body);
      }

      const ok =
        res.status === 200 &&
        Boolean(titleMatch?.[1]?.trim()) &&
        hasDesc &&
        hasCanon &&
        hasUtf8Header &&
        Boolean(firstTagMatch) &&
        noCorruption &&
        noCraNoscript &&
        noImagekitHead &&
        hasAllRequiredAnchors &&
        extraOk &&
        ldTypes.length > 0 &&
        missingLd.length === 0;

      if (ok) {
        passed++;
        console.log(`PASS  ${r.path} | status=${res.status} | anchors=ok | canonical="${canonMatch[1]}" | JSON-LD=[${ldTypes.join(', ')}]`);
      } else {
        failed++;
        console.error(
          `FAIL  ${r.path} | status=${res.status} | utf8=${hasUtf8Header} | charsetFirst=${Boolean(firstTagMatch)} | noMojibake=${noCorruption} | noCraNs=${noCraNoscript} | noIkHead=${noImagekitHead} | anchors=${hasAllRequiredAnchors} | extraOk=${extraOk} | missingLd=[${missingLd.join(', ')}]`
        );
      }
    }

    // Check /v/:id and /v/:id-:slug keep bare numeric canonical
    for (const [vp, expectedCanon] of [
      ['/v/26', 'https://drandee.in/v/26'],
      ['/v/26-my-slug', 'https://drandee.in/v/26'],
      ['/v/101', 'https://drandee.in/v/101'],
      ['/v/101-chennai-dawn-documentary', 'https://drandee.in/v/101'],
    ]) {
      const vRes = await fetchLocal(port, vp);
      const canonMatch = vRes.body.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
      const noCraNs = !vRes.body.includes('You need to enable JavaScript to run this app.');
      const hasNavAnchors =
        vRes.body.includes('href="/creators"') &&
        vRes.body.includes('href="/explore"') &&
        vRes.body.includes('href="/privacy"');
      const ok = vRes.status === 200 && canonMatch?.[1] === expectedCanon && noCraNs && hasNavAnchors;
      if (ok) {
        passed++;
        console.log(`PASS  ${vp} | status=${vRes.status} | canonical="${canonMatch[1]}"`);
      } else {
        failed++;
        console.error(`FAIL  ${vp} | status=${vRes.status} | canonical="${canonMatch?.[1] || ''}"`);
      }
    }

    // Check 404 routes (soft 404 elimination + no canonical on nonexistent pages)
    for (const missingPath of [
      '/u/unknown-user',
      '/u/nobody-xyz',
      '/creator/unknown-user',
      '/tag/unknown-tag',
      '/tag/nothing-xyz',
      '/post/99999',
      '/post/99999999',
      '/post/not-a-number',
      '/reel/99999999',
      '/reel/not-a-number',
      '/v/99999',
      '/v/99999999',
      '/v/not-a-number',
    ]) {
      const res = await fetchLocal(port, missingPath);
      const titleMatch = res.body.match(/<title>([^<]+)<\/title>/i);
      const hasCanon = /<link\s+rel=["']canonical["']/i.test(res.body);
      const hasNoindex = /<meta\s+name=["']robots["']\s+content=["'][^"']*noindex/i.test(res.body);
      const hasRecoveryLinks = res.body.includes('/explore') && res.body.includes('href="/"');
      const hasNotFoundTitle = /not found/i.test(String(titleMatch?.[1] || ''));
      const ok = res.status === 404 && hasNotFoundTitle && hasNoindex && hasRecoveryLinks && !hasCanon;
      if (ok) {
        passed++;
        console.log(`PASS  ${missingPath} | status=${res.status} | canonical=none | title="${titleMatch[1]}" | noindex=true`);
      } else {
        failed++;
        console.error(`FAIL  ${missingPath} | status=${res.status} | hasCanon=${hasCanon} | title="${titleMatch?.[1] || ''}" | noindex=${hasNoindex} | links=${hasRecoveryLinks}`);
      }
    }

    // Check every URL emitted by /sitemap.xml returns HTTP 200
    const rootSitemapRes = await fetchLocal(port, '/sitemap.xml');
    const sitemapLocs = [...rootSitemapRes.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    let sitemapFailures = 0;
    for (const locUrl of sitemapLocs) {
      const locPath = new URL(locUrl).pathname;
      const pageRes = await fetchLocal(port, locPath);
      if (pageRes.status !== 200) {
        sitemapFailures++;
        console.error(`FAIL  sitemap-200-guard ${locPath} -> ${pageRes.status}`);
      }
    }
    if (sitemapLocs.length > 0 && sitemapFailures === 0) {
      passed++;
      console.log(`PASS  sitemap-200-guard | checked=${sitemapLocs.length} | non200=0`);
    } else {
      failed++;
      console.error(`FAIL  sitemap-200-guard | checked=${sitemapLocs.length} | non200=${sitemapFailures}`);
    }

    for (const xr of xmlRoutes) {
      const res = await fetchLocal(port, xr);
      const hasDecl = res.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>');
      const hasRoot = res.body.includes('<urlset') || res.body.includes('<sitemapindex');
      const locCount = (res.body.match(/<loc>/g) || []).length;
      let extraXmlOk = true;
      if (xr === '/sitemap.xml') {
        extraXmlOk =
          res.body.includes('https://drandee.in/explore') &&
          res.body.includes('https://drandee.in/terms') &&
          res.body.includes('https://drandee.in/privacy') &&
          res.body.includes('https://drandee.in/post/101') &&
          !res.body.includes('2026-11-28') &&
          res.body.includes('<changefreq>hourly</changefreq>');
      } else if (xr === '/sitemap-pages.xml') {
        extraXmlOk = locCount === 11 && res.body.includes('https://drandee.in/terms') && !res.body.includes('2026-11-28');
      }
      const ok = res.status === 200 && hasDecl && hasRoot && locCount > 0 && extraXmlOk;
      if (ok) {
        passed++;
        console.log(`PASS  ${xr} | status=${res.status} | urls=${locCount}`);
      } else {
        failed++;
        console.error(`FAIL  ${xr} | status=${res.status} | hasDecl=${hasDecl} | hasRoot=${hasRoot} | urls=${locCount} | extra=${extraXmlOk}`);
      }
    }

    const idxNowRes = await fetchLocal(port, '/o0gyujneq2s761vklxhmprdf4cw89tb5.txt');
    if (idxNowRes.status === 200 && idxNowRes.body === 'o0gyujneq2s761vklxhmprdf4cw89tb5') {
      passed++;
      console.log(`PASS  /o0gyujneq2s761vklxhmprdf4cw89tb5.txt | status=${idxNowRes.status}`);
    } else {
      failed++;
      console.error(`FAIL  /o0gyujneq2s761vklxhmprdf4cw89tb5.txt | status=${idxNowRes.status}`);
    }

    console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  } finally {
    await new Promise((r) => server.close(r));
    try {
      const { pool } = require('../config/database');
      await pool.end();
    } catch (_) {}
    setImmediate(() => process.exit(failed > 0 ? 1 : 0));
  }
})().catch((err) => {
  console.error('verify_seo_local failed:', err);
  process.exit(1);
});

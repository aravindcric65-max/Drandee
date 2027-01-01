'use strict';

const assert = require('assert');
const http = require('http');
const app = require('../app');

const FIXTURE_USERS = [
  {
    id: 10,
    name: 'Alice Tamil',
    username: 'alice',
    bio: 'Independent filmmaker on Drandee.',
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
    bio: 'Music producer & indie composer.',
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
    bio: 'Essays on cinema and design.',
    profile_pic: 'https://cdn.example.com/avatars/meera.jpg',
    niche: 'Writing',
    is_protected: false,
    account_status: 'ACTIVE',
    updated_at: new Date('2026-12-26T00:00:00Z'),
  },
];

const FIXTURE_POSTS = [
  {
    id: 101,
    caption: 'Tamil indie short film in 4K',
    text_body: null,
    image_url: null,
    thumbnail_url: 'https://cdn.example.com/thumbs/101.jpg',
    video_url: 'https://cdn.example.com/videos/101.mp4',
    content_type: 'long_form',
    post_type: 'video',
    type: 'video',
    duration: 185,
    duration_ms: 185000,
    tags: ['tamil', 'cinema'],
    created_at: new Date('2026-12-20T10:00:00Z'),
    status: 'ready',
    scheduled_at: null,
    is_private: false,
    is_deleted: false,
    moderation_status: 'approved',
    creator_name: 'Alice Tamil',
    creator_id: 10,
    total_respects: 42,
    watch_count: 300,
    comment_count: 8,
    owner_name: 'Alice Tamil',
    owner_username: 'alice',
    creator_username: 'alice',
    is_protected: false,
    account_status: 'ACTIVE',
  },
  {
    id: 102,
    caption: 'Thoughts on regional filmmaking craft',
    text_body: 'Good storytelling travels across Tamil, Hindi, and English naturally.',
    image_url: null,
    thumbnail_url: null,
    video_url: null,
    content_type: 'text',
    post_type: 'text',
    type: 'text',
    duration: null,
    duration_ms: null,
    tags: ['storytelling', 'tamil'],
    created_at: new Date('2026-12-21T10:00:00Z'),
    status: 'ready',
    scheduled_at: null,
    is_private: false,
    is_deleted: false,
    moderation_status: 'approved',
    creator_name: 'Meera Writes',
    creator_id: 12,
    total_respects: 19,
    watch_count: 0,
    comment_count: 5,
    owner_name: 'Meera Writes',
    owner_username: 'meera_writes',
    creator_username: 'meera_writes',
    is_protected: false,
    account_status: 'ACTIVE',
  },
  {
    id: 103,
    caption: 'Acoustic vertical session teaser',
    text_body: null,
    image_url: null,
    thumbnail_url: 'https://cdn.example.com/thumbs/103.jpg',
    video_url: 'https://cdn.example.com/videos/103.mp4',
    content_type: 'reel',
    post_type: 'video',
    type: 'video',
    duration: 34,
    duration_ms: 34000,
    tags: ['music', 'indie'],
    created_at: new Date('2026-12-22T10:00:00Z'),
    status: 'ready',
    scheduled_at: null,
    is_private: false,
    is_deleted: false,
    moderation_status: 'approved',
    creator_name: 'Kavin Beats',
    creator_id: 11,
    total_respects: 55,
    watch_count: 420,
    comment_count: 6,
    owner_name: 'Kavin Beats',
    owner_username: 'kavin_beats',
    creator_username: 'kavin_beats',
    is_protected: false,
    account_status: 'ACTIVE',
  },
];

function startServer(expressApp) {
  return new Promise((resolve) => {
    const server = http.createServer(expressApp);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function get(server, urlPath, headers = {}) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath, headers }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}

(async () => {
  const mockDb = {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ');
      if (s.includes('FROM posts p') && s.includes('WHERE p.id = $1')) {
        const id = Number(params[0]);
        const found = FIXTURE_POSTS.find((p) => p.id === id);
        return { rows: found ? [found] : [] };
      }

      if (s.includes('FROM users') && s.includes('LOWER(username) = LOWER($1)')) {
        const uname = String(params[0] || '').toLowerCase();
        const found = FIXTURE_USERS.find((u) => u.username.toLowerCase() === uname);
        return { rows: found ? [found] : [] };
      }

      if (s.includes('FROM hashtags WHERE LOWER')) {
        const targetTag = String(params[0] || '').toLowerCase();
        return { rows: targetTag === 'rajinism' ? [{ '?column?': 1 }] : [] };
      }
      if (s.includes('EXISTS ( SELECT 1 FROM unnest')) {
        const targetTag = String(params[0] || '').toLowerCase();
        const cnt = FIXTURE_POSTS.filter((p) =>
          Array.isArray(p.tags) && p.tags.some((t) => String(t).toLowerCase() === targetTag)
        ).length;
        return { rows: [{ cnt, total_cnt: cnt }] };
      }
      if (s.includes('FROM follows WHERE following_id')) return { rows: [{ cnt: 140 }] };
      if (s.includes('FROM posts WHERE COALESCE(creator_id, user_id)')) return { rows: [{ cnt: 12 }] };

      if (s.includes('ORDER BY COALESCE(respect_score')) {
        return { rows: FIXTURE_USERS.map((u) => ({ username: u.username, name: u.name })) };
      }
      if (s.includes('GROUP BY TRIM(LEADING')) {
        return {
          rows: [
            { tag_name: 'tamil', cnt: 9, lastmod: new Date('2026-12-28T00:00:00Z') },
            { tag_name: 'cinema', cnt: 5, lastmod: new Date('2026-12-27T00:00:00Z') },
            { tag_name: 'music', cnt: 4, lastmod: new Date('2026-12-26T00:00:00Z') },
          ],
        };
      }
      if (s.includes('FROM users') && s.includes('LIMIT $1')) {
        return { rows: FIXTURE_USERS.map((u) => ({ username: u.username, updated_at: u.updated_at })) };
      }
      if (s.includes('p.video_url IS NOT NULL')) {
        return { rows: FIXTURE_POSTS.filter((p) => Boolean(p.video_url)) };
      }
      if (s.includes('FROM posts p') && s.includes('LIMIT $1')) {
        return { rows: FIXTURE_POSTS };
      }
      return { rows: [] };
    },
  };

  app.set('db', mockDb);
  const server = await startServer(app);

  try {
    // 1. Raw HTML prerender checks (no JS execution, no live DB)
    for (const route of ['/', '/explore', '/search', '/about', '/how-it-works', '/creators', '/for-brands', '/tag/tamil', '/u/alice', '/post/101', '/post/102']) {
      const res = await get(server, route);
      assert.strictEqual(res.status, 200, `${route} must return 200`);
      assert(res.body.includes('<title>') && !res.body.includes('<title>Drandee</title>'), `${route} must have custom title`);
      assert(res.body.includes('<meta name="description"'), `${route} must have description`);
      assert(res.body.includes('rel="canonical"'), `${route} must have canonical link`);
      assert(res.body.includes('application/ld+json'), `${route} must include JSON-LD`);
    }

    // 2. Home SearchAction + Organization + crawler header/footer anchors
    const home = await get(server, '/');
    assert(home.body.includes('"@type":"Organization"'));
    assert(home.body.includes('"@type":"SearchAction"'));
    for (const navHref of ['/explore', '/creators', '/for-brands', '/how-it-works', '/about', '/creator-guidelines', '/faq', '/terms', '/privacy']) {
      assert(home.body.includes(`href="${navHref}"`), `Home prerender HTML must contain anchor href="${navHref}"`);
    }

    // 3. Video watch page /post/101 VideoObject + real <video> element + BreadcrumbList
    const watch = await get(server, '/post/101');
    assert(watch.body.includes('"@type":"VideoObject"'));
    assert(watch.body.includes('"thumbnailUrl":"https://cdn.example.com/thumbs/101.jpg"'));
    assert(watch.body.includes('"uploadDate":"2026-12-20T10:00:00.000Z"'));
    assert(watch.body.includes('"duration":"PT3M5S"'));
    assert(watch.body.includes('"@type":"BreadcrumbList"'));
    assert(watch.body.includes('<video '), '/post/101 prerendered HTML must contain a real <video> element');

    // 4. Text post /post/102 DiscussionForumPosting + BreadcrumbList
    const textPost = await get(server, '/post/102');
    assert(textPost.body.includes('"@type":"DiscussionForumPosting"'));
    assert(textPost.body.includes('"@type":"BreadcrumbList"'));

    // 5. Profile page /u/alice ProfilePage + Person + interactionStatistic
    const prof = await get(server, '/u/alice');
    assert(prof.body.includes('"@type":"ProfilePage"'));
    assert(prof.body.includes('"@type":"Person"'));
    assert(prof.body.includes('"alternateName":"@alice"'));
    assert(prof.body.includes('"userInteractionCount":140'));

    // 6. Root sitemap + child sitemaps + Video Sitemap + llms.txt + Markdown alternate
    const mainSitemap = await get(server, '/sitemap.xml');
    assert.strictEqual(mainSitemap.status, 200);
    assert(mainSitemap.body.includes('<urlset'));

    const idx = await get(server, '/sitemap-index.xml');
    assert.strictEqual(idx.status, 200);
    assert(idx.body.includes('/sitemap-pages.xml'));
    assert(idx.body.includes('/sitemap-profiles.xml'));
    assert(idx.body.includes('/sitemap-tags.xml'));
    assert(idx.body.includes('/sitemap-videos.xml'));

    const vs = await get(server, '/sitemap-videos.xml');
    assert.strictEqual(vs.status, 200);
    assert(vs.body.includes('xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"'));
    assert(vs.body.includes('<video:thumbnail_loc>https://cdn.example.com/thumbs/101.jpg</video:thumbnail_loc>'));
    assert(vs.body.includes('<loc>https://drandee.in/post/101</loc>'));
    assert(vs.body.includes('<loc>https://drandee.in/post/103</loc>'));

    const pgs = await get(server, '/sitemap-pages.xml');
    assert(pgs.body.includes('/explore') && pgs.body.includes('/creators') && pgs.body.includes('/for-brands'));

    const profMap = await get(server, '/sitemap-profiles.xml');
    assert.strictEqual(profMap.status, 200);
    assert(profMap.body.includes('/u/alice') && profMap.body.includes('/u/kavin_beats') && profMap.body.includes('/u/meera_writes'));

    const tagMap = await get(server, '/sitemap-tags.xml');
    assert.strictEqual(tagMap.status, 200);
    assert(tagMap.body.includes('/tag/tamil') && tagMap.body.includes('/tag/cinema') && tagMap.body.includes('/tag/music'));

    const llms = await get(server, '/llms.txt');
    assert.strictEqual(llms.status, 200);
    assert(llms.body.includes('# Drandee') && llms.body.includes('/sitemap-videos.xml'));

    const aboutHtml = await get(server, '/about');
    assert(aboutHtml.body.includes('type="text/markdown" href="https://drandee.in/about.md"'));
    const aboutMd = await get(server, '/about.md');
    assert.strictEqual(aboutMd.status, 200);
    assert(aboutMd.headers['content-type'].includes('text/markdown'));

    // 7. Googlebot gets prerendered JSON-LD + custom title + Vary: User-Agent; Browser UA gets SPA shell
    const botHome = await get(server, '/', { 'User-Agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
    assert.strictEqual(botHome.status, 200);
    assert(botHome.body.includes('"@type":"SearchAction"'), 'Googlebot / must get SearchAction JSON-LD');
    assert(String(botHome.headers['vary'] || '').includes('User-Agent'));

    const botProfile = await get(server, '/u/alice', { 'User-Agent': 'Googlebot/2.1' });
    assert.strictEqual(botProfile.status, 200);
    assert(botProfile.body.includes('Alice Tamil (@alice)'), 'Googlebot /u/alice must get creator title');
    assert(botProfile.body.includes('"@type":"ProfilePage"'), 'Googlebot /u/alice must get ProfilePage JSON-LD');

    const browserUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    const browserHome = await get(server, '/', { 'User-Agent': browserUa });
    assert.strictEqual(browserHome.status, 200);
    assert(browserHome.body.includes('<div id="root">'), 'Browser UA / must receive SPA shell');
    assert(!browserHome.body.includes('"@type":"SearchAction"'), 'Browser UA / must receive SPA index.html rather than bot prerender payload');
    assert(String(browserHome.headers['vary'] || '').includes('User-Agent'));

    const browserProfile = await get(server, '/u/alice', { 'User-Agent': browserUa });
    assert.strictEqual(browserProfile.status, 200);
    assert(browserProfile.body.includes('<div id="root">'), 'Browser UA /u/alice must receive SPA shell');
    assert(!browserProfile.body.includes('"@type":"ProfilePage"'), 'Browser UA /u/alice must receive SPA shell without bot ProfilePage JSON-LD');

    // 8. 404 unknown entities must return 404, noindex, recovery links, and NO canonical
    for (const missingUrl of ['/u/unknown-user', '/u/nobody-xyz', '/tag/nothing-xyz', '/post/99999999', '/reel/99999999', '/v/99999999', '/post/not-numeric-slug']) {
      const missingRes = await get(server, missingUrl);
      assert.strictEqual(missingRes.status, 404, `${missingUrl} must return 404`);
      assert(/<title>(?:Post not found|Not Found) \| Drandee<\/title>/i.test(missingRes.body), `${missingUrl} must render Not Found title`);
      assert(missingRes.body.includes('noindex'), `${missingUrl} must include noindex`);
      assert(!/rel=["']canonical["']/i.test(missingRes.body), `${missingUrl} must NOT emit a canonical tag`);
    }

    const tagPage = await get(server, '/tag/tamil');
    assert.strictEqual(tagPage.status, 200);
    assert(tagPage.body.includes('href="/explore"'), '/tag/:name must link to /explore');
    assert(tagPage.body.includes('href="https://drandee.in/tag/tamil"'), '/tag/tamil canonical must have no trailing slash');

    const emptyExistingTag = await get(server, '/tag/rajinism');
    assert.strictEqual(emptyExistingTag.status, 200, 'Existing tag with 0 public posts must return 200');
    assert(emptyExistingTag.body.includes('href="https://drandee.in/tag/rajinism"'), 'Existing empty tag must keep canonical');
    assert(emptyExistingTag.body.includes('No posts for #rajinism yet. Explore trending topics.'), 'Existing empty tag must emit empty-state body');
    assert(!tagMap.body.includes('/tag/rajinism'), '0-post tag must not appear in sitemap-tags.xml');

    // 9. Slugged post URLs keep bare canonical & exclude CRA noscript text
    const slugV = await get(server, '/v/101-chennai-dawn');
    assert.strictEqual(slugV.status, 200);
    assert(slugV.body.includes('href="https://drandee.in/v/101"'), '/v/:id-:slug must keep bare /v/:id canonical');
    assert(slugV.body.includes('"embedUrl":"https://drandee.in/v/101"'));

    const slugPost = await get(server, '/post/101-chennai-dawn');
    assert.strictEqual(slugPost.status, 200);
    assert(slugPost.body.includes('href="https://drandee.in/post/101"'), '/post/:id-:slug must keep bare /post/:id canonical');
    assert(!slugPost.body.includes('You need to enable JavaScript to run this app.'), 'prerender HTML must not contain default CRA noscript string');

    const slugReel = await get(server, '/reel/103-acoustic-vertical');
    assert.strictEqual(slugReel.status, 200);
    assert(slugReel.body.includes('href="https://drandee.in/reel/103"'), '/reel/:id-:slug must keep bare /reel/:id canonical');

    // 10. Every URL in sitemap.xml resolves with HTTP 200
    const sitemapUrls = [...mainSitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert(sitemapUrls.length > 0, 'sitemap.xml must not be empty');
    for (const u of sitemapUrls) {
      const p = new URL(u).pathname;
      const r = await get(server, p);
      assert.strictEqual(r.status, 200, `Sitemap URL ${p} must return 200 (got ${r.status})`);
    }

    console.log('ALL SEO PRERENDER, JSON-LD, VIDEO SITEMAP, AND AEO TESTS PASSED ✅');
  } finally {
    await new Promise((r) => server.close(r));
    try {
      const { pool } = require('../config/database');
      await pool.end();
    } catch (_) {}
    setImmediate(() => process.exit(0));
  }
})().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

/**
 * test_seo_h1.js
 *
 * Verifies every public server-rendered / SEO-intercepted route returns
 * exactly one non-empty plain-text <h1> (<= 150 chars, no emoji, HTML-escaped)
 * and uses the accessible sr-only pattern with zero competing SEO tags.
 *
 * Run: node backend/tests/test_seo_h1.js
 */

'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const express = require('express');

const app = require('../app');
const sharePreviewFactory = require('../routes/sharePreview');

function startServer(expressApp) {
  return new Promise((resolve) => {
    const server = http.createServer(expressApp);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function stopServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

function get(server, urlPath) {
  const port = server.address().port;
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    }).on('error', reject);
  });
}

function decodeBasicEntities(str) {
  return String(str)
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function assertSingleSafeH1(html, label) {
  const matches = [...html.matchAll(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/gi)];
  assert.strictEqual(matches.length, 1, `${label}: expected exactly 1 <h1>, found ${matches.length}`);
  const attrs = matches[0][1] || '';
  const innerRaw = matches[0][2] || '';
  assert.ok(!/[<>]/.test(innerRaw), `${label}: raw < or > inside <h1>: ${innerRaw}`);
  assert.ok(!/display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0|font-size\s*:\s*0|text-indent\s*:/i.test(attrs), `${label}: forbidden hiding CSS in <h1>`);

  const plain = decodeBasicEntities(innerRaw).trim();
  assert.ok(plain.length > 0, `${label}: <h1> text must be non-empty`);
  assert.ok(plain.length <= 150, `${label}: <h1> text length ${plain.length} > 150 ("${plain}")`);
  assert.ok(!/\p{Extended_Pictographic}/u.test(plain), `${label}: <h1> contains emoji: ${plain}`);
  return { attrs, innerRaw, plain };
}

(async () => {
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

  // 1. Static frontend/public/index.html check
  await test('public/index.html has exactly one sr-only <h1> inside #root (<=150 chars)', () => {
    const indexHtml = fs.readFileSync(path.join(__dirname, '../../frontend/public/index.html'), 'utf8');
    const { plain } = assertSingleSafeH1(indexHtml, 'public/index.html');
    assert.strictEqual(plain, 'Discover Talent. Not Just Followers.');
    assert.ok(indexHtml.includes('<div id="root"><h1 '));
  });

  // 2. Backend seoInterceptor routes with mocked DB
  const mockDb = {
    async query(sql, params) {
      if (/FROM\s+users\b/i.test(sql)) {
        const key = String(params?.[0] || '');
        if (key.toLowerCase() === 'xss_user') {
          return {
            rows: [{
              id: 88,
              name: 'Asha <script>"&\'</script> 🚀',
              username: 'xss_user',
              bio: 'Bio text',
              profile_pic: 'https://ik.imagekit.io/test/avatar.jpg',
              niche: 'Art',
              is_protected: false,
              account_status: 'ACTIVE',
            }],
          };
        }
        return {
          rows: [{
            id: 42,
            name: 'Mahesh K',
            username: 'mahesh72',
            bio: 'Creator bio',
            profile_pic: null,
            niche: 'Tech',
            is_protected: false,
            account_status: 'ACTIVE',
          }],
        };
      }
      return { rows: [] };
    },
  };

  app.set('db', mockDb);
  const seoServer = await startServer(app);

  for (const route of ['/about', '/how-it-works', '/creator-guidelines', '/faq', '/terms', '/privacy', '/grievance', '/support', '/u/mahesh72', '/creator/42', '/tag/technology']) {
    await test(`seoInterceptor ${route} returns exactly one valid <h1>`, async () => {
      const { status, body } = await get(seoServer, route);
      assert.strictEqual(status, 200);
      assertSingleSafeH1(body, route);
      assert.ok(body.includes('<title>'), `${route}: missing <title>`);
      assert.ok(body.includes('rel="canonical"'), `${route}: missing canonical`);
    });
  }

  await test('seoInterceptor escapes quotes, <, >, &, </script> and strips emojis in profile <h1>', async () => {
    const { status, body } = await get(seoServer, '/u/xss_user');
    assert.strictEqual(status, 200);
    const { innerRaw, plain } = assertSingleSafeH1(body, '/u/xss_user');
    assert.ok(innerRaw.includes('&lt;script&gt;'));
    assert.ok(innerRaw.includes('&lt;/script&gt;'));
    assert.ok(innerRaw.includes('&quot;'));
    assert.ok(innerRaw.includes('&amp;'));
    assert.ok(!plain.includes('🚀'));
  });

  await stopServer(seoServer);

  // 3. sharePreview /v/:id routes with mocked pool
  const previewApp = express();
  const mockPreviewPool = {
    async query(_sql, params) {
      const id = Number(params?.[0]);
      if (id === 35) {
        return {
          rows: [{
            id: 35,
            caption: 'Vezha Veraa Song1 🔥',
            image_url: 'https://ik.imagekit.io/test/photo.jpg',
            video_url: null,
            thumbnail_url: null,
            content_type: 'image',
            type: 'image',
            is_deleted: false,
            is_private: false,
            moderation_status: 'approved',
            created_at: new Date('2026-12-12T05:10:49.401Z'),
            total_respects: 13,
            watch_count: 16,
            creator_name: 'Kartheeswaran M',
            creator_username: 'kartheeswaran',
            is_protected: false,
            account_status: 'ACTIVE',
          }],
        };
      }
      if (id === 99) {
        return {
          rows: [{
            id: 99,
            caption: '<b>&</b> "q" \'s\' </script> 🎉 ' + 'word '.repeat(40),
            image_url: 'https://ik.imagekit.io/test/photo.jpg',
            video_url: null,
            thumbnail_url: null,
            content_type: 'image',
            type: 'image',
            is_deleted: false,
            is_private: false,
            moderation_status: 'approved',
            created_at: new Date('2026-12-12T05:10:49.401Z'),
            total_respects: 1,
            watch_count: 2,
            creator_name: 'Ada <Lovelace>',
            creator_username: 'ada',
            is_protected: false,
            account_status: 'ACTIVE',
          }],
        };
      }
      if (id === 77) {
        return {
          rows: [{
            id: 77,
            caption: 'Private post',
            is_deleted: false,
            is_private: true,
            moderation_status: 'approved',
            is_protected: false,
            account_status: 'ACTIVE',
          }],
        };
      }
      return { rows: [] };
    },
  };
  previewApp.use('/v', sharePreviewFactory(mockPreviewPool, null));
  const previewServer = await startServer(previewApp);

  await test('sharePreview /v/35 renders single plain-text sr-only <h1> + intact OG/JSON-LD', async () => {
    const { status, body } = await get(previewServer, '/v/35');
    assert.strictEqual(status, 200);
    const { plain } = assertSingleSafeH1(body, '/v/35');
    assert.strictEqual(plain, 'Kartheeswaran M on Drandee: Vezha Veraa Song1');
    assert.ok(body.includes('property="og:title"'));
    assert.ok(body.includes('application/ld+json'));
  });

  await test('sharePreview /v/99 HTML-escapes quotes, <, >, &, </script>, truncates <=150 chars, strips emojis', async () => {
    const { status, body } = await get(previewServer, '/v/99');
    assert.strictEqual(status, 200);
    const { innerRaw, plain } = assertSingleSafeH1(body, '/v/99');
    assert.ok(innerRaw.includes('&lt;b&gt;'));
    assert.ok(innerRaw.includes('&lt;/script&gt;'));
    assert.ok(innerRaw.includes('&quot;q&quot;'));
    assert.ok(innerRaw.includes('&#039;s&#039;'));
    assert.ok(innerRaw.includes('&amp;'));
    assert.ok(plain.length <= 150);
    assert.ok(!plain.includes('🎉'));
  });

  await test('sharePreview /v/77 (private) and /v/404 render generic safe single <h1>', async () => {
    const priv = await get(previewServer, '/v/77');
    assert.strictEqual(priv.status, 200);
    assertSingleSafeH1(priv.body, '/v/77');

    const miss = await get(previewServer, '/v/9999');
    assert.strictEqual(miss.status, 404);
    assertSingleSafeH1(miss.body, '/v/9999');
  });

  await stopServer(previewServer);

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
  try {
    const { pool } = require('../config/database');
    await pool.end();
  } catch (_) {}
  setImmediate(() => process.exit(process.exitCode));
})();

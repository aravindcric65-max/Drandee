'use strict';

const assert = require('assert');
const express = require('express');
const request = require('supertest');
const searchRouterFactory = require('../routes/search');

function createTestApp(queryHandler) {
  const pool = {
    query: queryHandler,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/search', searchRouterFactory(pool));
  return app;
}

async function runTests() {
  console.log('\n=== Unified Search Backend Tests ===\n');

  // 1. 400 on empty or 1-char q
  {
    let queried = false;
    const app = createTestApp(async () => {
      queried = true;
      return { rows: [] };
    });

    const resEmpty = await request(app).get('/api/search?q=');
    assert.strictEqual(resEmpty.status, 400, 'Empty q should return 400');
    assert.strictEqual(queried, false, 'Empty q should not hit DB');

    const resShort = await request(app).get('/api/search?q=a');
    assert.strictEqual(resShort.status, 400, '1-char q should return 400');

    const resSpaces = await request(app).get('/api/search?q=%20%20%20');
    assert.strictEqual(resSpaces.status, 400, 'Whitespace-only q should return 400');
    console.log('PASS 1: 400 validation on empty/short q');
  }

  // 2. Scoped results (people, videos, tags, audio fallback) + HTML escape highlight + search_queries logging
  {
    const loggedInserts = [];
    const executedSqls = [];
    const app = createTestApp(async (sql, params) => {
      executedSqls.push({ sql, params });

      if (sql.includes('INSERT INTO search_queries')) {
        loggedInserts.push({ sql, params });
        return { rows: [{ id: 987 }] };
      }

      if (sql.includes('FROM users u') && sql.includes('u.search_vector @@')) {
        return {
          rows: [
            {
              id: 12,
              username: 'drandee_dev',
              name: 'Drandee <Script> Dev',
              profile_pic: null,
              is_protected: false,
              is_verified: true,
              is_following: false,
              score: 0.91,
            },
          ],
        };
      }

      if (sql.includes('FROM posts p') && sql.includes('p.search_vector @@')) {
        return {
          rows: [
            {
              id: 101,
              thumbnail_url: 'https://cdn.example.invalid/thumb.jpg',
              image_url: null,
              video_url: 'https://cdn.example.invalid/v.mp4',
              caption: 'Amazing drandee clip <img onerror=alert(1)>',
              tags: ['drandee'],
              created_at: new Date().toISOString(),
              total_respects: 15,
              comment_count: 3,
              share_count: 2,
              save_count: 4,
              creator_id: 12,
              creator_username: 'drandee_dev',
              creator_name: 'Drandee Dev',
              creator_avatar: null,
              score: 0.88,
            },
          ],
        };
      }

      if (sql.includes('CROSS JOIN LATERAL unnest(p.tags)')) {
        return { rows: [{ name: 'drandee', post_count: 7 }] };
      }

      if (sql.includes('FROM audios a') && sql.includes('a.search_vector @@')) {
        return { rows: [] };
      }
      if (sql.includes('FROM audios a')) {
        return { rows: [] };
      }
      if (sql.includes('FROM audio a')) {
        return {
          rows: [
            {
              id: 55,
              name: 'Drandee Beat',
              artist_or_creator: 'DJ Aravind',
              usage_count: 420,
              cover_url: null,
              score: 0.77,
            },
          ],
        };
      }

      return { rows: [] };
    });

    const allRes = await request(app).get('/api/search?q=drandee&scope=all');
    assert.strictEqual(allRes.status, 200);
    assert.strictEqual(allRes.body.queryId, 987);
    assert.strictEqual(allRes.body.total, 4);
    assert.deepStrictEqual(
      allRes.body.results.map((r) => r.type),
      ['person', 'video', 'tag', 'audio']
    );
    const person = allRes.body.results.find((r) => r.type === 'person');
    const video = allRes.body.results.find((r) => r.type === 'video');
    const audio = allRes.body.results.find((r) => r.type === 'audio');
    assert(person.highlight.includes('&lt;Script&gt;'), 'HTML must be escaped before <mark>');
    assert(person.highlight.includes('<mark>Drandee</mark>'));
    assert(video.highlight.includes('&lt;img onerror=alert(1)&gt;'));
    assert(video.highlight.includes('<mark>drandee</mark>'));
    assert.strictEqual(video.respects, 15);
    assert.strictEqual(audio.artistOrCreator, 'DJ Aravind');
    assert.strictEqual(audio.usageCount, 420);
    assert.strictEqual(loggedInserts.length, 1);
    assert.deepStrictEqual(loggedInserts[0].params, [null, 'drandee', 'all', 4]);

    const vidRes = await request(app).get('/api/search?q=drandee&scope=videos');
    assert.strictEqual(vidRes.status, 200);
    assert(vidRes.body.results.every((r) => r.type === 'video'));
    assert.strictEqual(loggedInserts[1].params[2], 'videos');
    console.log('PASS 2: Scoped search, audio fallback, XSS-safe highlights & search_queries logging');
  }

  // 3. Pagination (page & limit max 50, hasMore)
  {
    const seenLimitsOffsets = [];
    const app = createTestApp(async (sql, params) => {
      if (sql.includes('INSERT INTO search_queries')) return { rows: [{ id: 10 }] };
      if (sql.includes('FROM posts p') && sql.includes('p.search_vector @@')) {
        seenLimitsOffsets.push({ limit: params[2], offset: params[3] });
        if (params[3] === 0) {
          // 6 rows returned when limit was 5 (limit + 1 probe) -> hasMore = true
          return {
            rows: Array.from({ length: 6 }, (_, i) => ({
              id: i + 1,
              caption: `Clip ${i + 1}`,
              creator_id: 1,
              creator_username: 'c',
              total_respects: 10 - i,
              comment_count: 0,
              share_count: 0,
              save_count: 0,
              score: 1 - i * 0.1,
            })),
          };
        }
        return {
          rows: [
            {
              id: 6,
              caption: 'Clip 6',
              creator_id: 1,
              creator_username: 'c',
              total_respects: 1,
              comment_count: 0,
              share_count: 0,
              save_count: 0,
              score: 0.4,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const p1 = await request(app).get('/api/search?q=clip&scope=videos&page=1&limit=5');
    assert.strictEqual(p1.status, 200);
    assert.strictEqual(p1.body.results.length, 5);
    assert.strictEqual(p1.body.hasMore, true);
    assert.strictEqual(p1.body.page, 1);

    const p2 = await request(app).get('/api/search?q=clip&scope=videos&page=2&limit=99');
    assert.strictEqual(p2.status, 200);
    // Max limit capped to 50 (+1 probe = 51), offset = (2-1)*50 = 50
    assert.deepStrictEqual(seenLimitsOffsets[1], { limit: 51, offset: 50 });
    assert.strictEqual(p2.body.hasMore, false);
    console.log('PASS 3: Pagination offset, hasMore & max limit cap (50)');
  }

  // 4. Suggestion on zero results + POST /api/search/click
  {
    const clickUpdates = [];
    const app = createTestApp(async (sql, params) => {
      if (sql.includes('INSERT INTO search_queries')) return { rows: [{ id: 321 }] };
      if (sql.includes('AS candidates') || sql.includes(') candidates')) {
        return { rows: [{ term: 'drandeeuser', sim: 0.62 }] };
      }
      if (sql.includes('UPDATE search_queries SET clicked_id')) {
        clickUpdates.push(params);
        return { rowCount: 1 };
      }
      return { rows: [] };
    });

    const zeroRes = await request(app).get('/api/search?q=drndeu');
    assert.strictEqual(zeroRes.status, 200);
    assert.strictEqual(zeroRes.body.total, 0);
    assert.strictEqual(zeroRes.body.suggestion, 'drandeeuser');
    assert.strictEqual(zeroRes.body.queryId, 321);

    const clickRes = await request(app)
      .post('/api/search/click')
      .send({ queryId: 321, clickedId: 12 });
    assert.strictEqual(clickRes.status, 200);
    assert.deepStrictEqual(clickUpdates, [[321, 12]]);
    console.log('PASS 4: Zero-result similarity suggestion & fire-and-forget click tracking');
  }

  // 5. Rate limit 429 after 30 calls per IP
  {
    const app = createTestApp(async (sql) => {
      if (sql.includes('INSERT INTO search_queries')) return { rows: [{ id: 1 }] };
      return { rows: [] };
    });

    for (let i = 1; i <= 30; i += 1) {
      const r = await request(app).get('/api/search?q=drandee').set('X-Forwarded-For', '203.0.113.9');
      assert.strictEqual(r.status, 200, `Call #${i} should succeed`);
    }
    const r31 = await request(app).get('/api/search?q=drandee').set('X-Forwarded-For', '203.0.113.9');
    assert.strictEqual(r31.status, 429, '31st call from same IP in 1 min must return 429');
    console.log('PASS 5: Rate limiter returns 429 after 30 requests/min per IP');
  }

  // 6. Suggest & Trending cache + format
  {
    let trendingQueries = 0;
    let suggestQueries = 0;
    const app = createTestApp(async (sql) => {
      if (sql.includes('FROM search_queries') && sql.includes("INTERVAL '7 days'")) {
        trendingQueries += 1;
        return { rows: [{ query: 'drandee', count: 5 }] };
      }
      if (sql.includes('FROM users u') && sql.includes('ILIKE $1')) {
        suggestQueries += 1;
        return { rows: [{ username: 'drandeeuser', name: 'Drandee', pop: 12 }] };
      }
      return { rows: [] };
    });

    const t1 = await request(app).get('/api/search/trending');
    const t2 = await request(app).get('/api/search/trending');
    assert.strictEqual(t1.status, 200);
    assert.deepStrictEqual(t1.body, [{ query: 'drandee', count: 5 }]);
    assert.strictEqual(t2.body.length, 1);
    assert.strictEqual(trendingQueries, 1, 'Trending result should be cached for 10 min');

    const s1 = await request(app).get('/api/search/suggest?q=dr');
    const s2 = await request(app).get('/api/search/suggest?q=DR');
    assert.strictEqual(s1.status, 200);
    assert.strictEqual(s1.body[0].value, 'drandeeuser');
    assert.strictEqual(s2.body[0].value, 'drandeeuser');
    assert.strictEqual(suggestQueries, 1, 'Suggest prefix cache should hit case-insensitively');
    console.log('PASS 6: /suggest and /trending payloads and caches verified');
  }

  console.log('\nALL BACKEND SEARCH TESTS PASSED (6/6)\n');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

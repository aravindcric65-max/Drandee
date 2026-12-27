'use strict';

const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');
const express = require('express');

const BACKEND_ROOT = path.resolve(__dirname, '..');

function httpPost(port, routePath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: routePath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => resolve({ status: res.statusCode, body: raw }));
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function httpGet(port, routePath) {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${port}${routePath}`, (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(raw) }));
      })
      .on('error', reject);
  });
}

async function runTests() {
  // ── 1. /api/theatre/event contract, swallow-on-error, rate limit ──────────
  const insertedRows = [];
  let shouldFailInsert = false;

  const mockPool = {
    query: async (sql, params = []) => {
      if (shouldFailInsert) {
        throw new Error('simulated feed_events constraint error');
      }
      insertedRows.push({ sql, params });
      return { rows: [] };
    },
  };

  const theatreRouter = require(path.join(BACKEND_ROOT, 'routes', 'theatre.js'));
  theatreRouter.resetRateLimits();

  const app = express();
  app.use(express.json());
  app.set('db', mockPool);
  app.use('/api/theatre', theatreRouter);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = server.address().port;
    const allowedEvents = Array.from(theatreRouter.ALLOWED_EVENTS);
    assert.strictEqual(allowedEvents.length, 9);

    // Every allowed event succeeds with 204 and stores no PII
    for (let i = 0; i < allowedEvents.length; i++) {
      const ev = allowedEvents[i];
      const r = await httpPost(
        port,
        '/api/theatre/event',
        {
          postId: 42 + i,
          event: ev,
          value: i + 1,
          meta: {
            exitMethod: 'escape',
            quality_from: 'Auto',
            quality_to: '720p',
            speed_rate: 1.5,
            watchedSeconds: 12.5,
            type: '20m',
            minutes: 20,
            email: 'secret@example.com',
            ip: '1.2.3.4',
            userAgent: 'Mozilla/5.0',
          },
        },
        {
          'x-forwarded-for': '203.0.113.10',
          'user-agent': 'SecretAgent/1.0',
        }
      );
      assert.strictEqual(r.status, 204, `Event ${ev} should return 204`);
    }

    assert.strictEqual(insertedRows.length, 9);
    for (const row of insertedRows) {
      const serialized = JSON.stringify(row.params);
      assert(!serialized.includes('secret@example.com'), 'Must never store email PII');
      assert(!serialized.includes('203.0.113.10'), 'Must never store IP PII');
      assert(!serialized.includes('SecretAgent'), 'Must never store user-agent PII');
    }

    // Invalid inputs return 400
    const badPostId = await httpPost(port, '/api/theatre/event', { postId: 'x', event: 'open' }, { 'x-forwarded-for': '203.0.113.11' });
    assert.strictEqual(badPostId.status, 400);

    const zeroPostId = await httpPost(port, '/api/theatre/event', { postId: 0, event: 'open' }, { 'x-forwarded-for': '203.0.113.11' });
    assert.strictEqual(zeroPostId.status, 400);

    const unknownEvent = await httpPost(port, '/api/theatre/event', { postId: 42, event: 'unknown_ev' }, { 'x-forwarded-for': '203.0.113.11' });
    assert.strictEqual(unknownEvent.status, 400);

    const badValue = await httpPost(port, '/api/theatre/event', { postId: 42, event: 'completion', value: 'nan_value' }, { 'x-forwarded-for': '203.0.113.11' });
    assert.strictEqual(badValue.status, 400);

    // T6a wellbeing_shown accepted and strips PII
    const wbRes = await httpPost(
      port,
      '/api/theatre/event',
      {
        postId: 42,
        event: 'wellbeing_shown',
        value: 20,
        meta: { type: '20m', minutes: 20, email: 'user@example.com' },
      },
      { 'x-forwarded-for': '203.0.113.14' }
    );
    assert.strictEqual(wbRes.status, 204);
    const wbRow = insertedRows[insertedRows.length - 1];
    assert.strictEqual(wbRow.params[2], 'wellbeing_shown');
    assert(!JSON.stringify(wbRow.params).includes('user@example.com'));

    // DB insert failure still returns 204 quickly
    shouldFailInsert = true;
    const dbFailRes = await httpPost(port, '/api/theatre/event', { postId: 99, event: 'completion', value: 1 }, { 'x-forwarded-for': '203.0.113.12' });
    assert.strictEqual(dbFailRes.status, 204);
    shouldFailInsert = false;

    // Rate limit returns 429 after 120 events/min per IP
    theatreRouter.resetRateLimits();
    for (let i = 0; i < 120; i++) {
      const ok = await httpPost(port, '/api/theatre/event', { postId: 42, event: 'open' }, { 'x-forwarded-for': '203.0.113.55' });
      assert.strictEqual(ok.status, 204, `Request #${i + 1} within limit must return 204`);
    }
    const overLimit = await httpPost(port, '/api/theatre/event', { postId: 42, event: 'open' }, { 'x-forwarded-for': '203.0.113.55' });
    assert.strictEqual(overLimit.status, 429, '121st request in 1 min must return 429');

    // Different IP is unaffected
    const otherIp = await httpPost(port, '/api/theatre/event', { postId: 42, event: 'open' }, { 'x-forwarded-for': '203.0.113.56' });
    assert.strictEqual(otherIp.status, 204);

    console.log('PASS | T5a /api/theatre/event validation, PII-free storage, fail-safe 204, and 120/min 429 rate limit');
  } finally {
    await new Promise((r) => server.close(r));
  }

  // ── 2. T5b Ranking regression, 25% cap, & SQL/Home feed ordering ──────────
  const dbPath = require.resolve(path.join(BACKEND_ROOT, 'config', 'database.js'));
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const homeRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'home.js'));

  const now = new Date();
  const equalBasePostA = {
    id: 201,
    user_id: 31,
    creator_id: 31,
    type: 'video',
    content_type: 'video',
    aspect_ratio: '16:9',
    caption: 'Video A without theatre history',
    video_url: 'https://ik.imagekit.io/drandee/a.mp4',
    thumbnail_url: 'https://ik.imagekit.io/drandee/a.jpg',
    creator_username: 'creator_a',
    creator_display_name: 'Creator A',
    creator_avatar: null,
    is_protected: false,
    is_private: false,
    is_deleted: false,
    moderation_status: 'approved',
    visibility: 'public',
    account_status: 'ACTIVE',
    total_respects: 10,
    comment_count: 2,
    share_count: 1,
    save_count: 1,
    watch_count: 50,
    avg_completion_rate: 0,
    total_watch_time: 0,
    theatre_opens: 0,
    theatre_completions: 0,
    theatre_rewatches: 0,
    upnext_taps: 0,
    early_exits: 0,
    creator_theatre_rate: 0,
    created_at: now,
  };

  const equalBasePostB = {
    ...equalBasePostA,
    id: 202,
    user_id: 32,
    creator_id: 32,
    caption: 'Video B WITH theatre completions',
    video_url: 'https://ik.imagekit.io/drandee/b.mp4',
    thumbnail_url: 'https://ik.imagekit.io/drandee/b.jpg',
    creator_username: 'creator_b',
    creator_display_name: 'Creator B',
    avg_completion_rate: 0.9,
    total_watch_time: 1500,
    theatre_opens: 5,
    theatre_completions: 5,
    theatre_rewatches: 3,
    upnext_taps: 5,
    early_exits: 0,
    creator_theatre_rate: 1.0,
  };

  let capturedFeedSql = '';
  const fakeFeedPool = {
    query: async (sql) => {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/SELECT id, city/i.test(s)) {
        return { rows: [{ id: 10, city: 'Chennai', state: 'TN', country: 'IN', interests: [] }] };
      }
      if (/FROM follows WHERE follower_id/i.test(s)) {
        return { rows: [] };
      }
      if (/WITH theatre_post_stats AS/i.test(s)) {
        capturedFeedSql = s;
        // Return in SQL score order (post 202 above post 201)
        return { rows: [equalBasePostB, equalBasePostA] };
      }
      return { rows: [] };
    },
  };

  const mkModule = (p, exp) => {
    const m = new Module(p);
    m.filename = p;
    m.loaded = true;
    m.exports = exp;
    return m;
  };

  const prevDb = require.cache[dbPath];
  const prevAuth = require.cache[authPath];
  require.cache[dbPath] = mkModule(dbPath, { pool: fakeFeedPool });
  require.cache[authPath] = mkModule(authPath, (req, res, next) => {
    req.auth = { userId: 10, role: 'user', accountStatus: 'ACTIVE' };
    next();
  });
  delete require.cache[homeRoutePath];

  const homeRouter = require(homeRoutePath);

  if (prevDb) require.cache[dbPath] = prevDb;
  else delete require.cache[dbPath];
  if (prevAuth) require.cache[authPath] = prevAuth;
  else delete require.cache[authPath];

  // Zero theatre history regression check
  const zeroRes = homeRouter.computeTheatreScore(
    {
      avg_completion_rate: 0,
      total_watch_time: 0,
      watch_count: 0,
      theatre_completions: 0,
      theatre_rewatches: 0,
      upnext_taps: 0,
      early_exits: 0,
      creator_theatre_rate: 0,
    },
    0.725
  );
  assert.strictEqual(zeroRes.score, 0.725, 'Zero theatre history must preserve exact base score');
  assert.strictEqual(zeroRes.cappedTheatreContribution, 0);

  // 25% cap check with massive theatre numbers
  const runawayRes = homeRouter.computeTheatreScore(
    {
      avg_completion_rate: 0,
      total_watch_time: 0,
      watch_count: 10,
      theatre_completions: 500,
      theatre_rewatches: 500,
      upnext_taps: 500,
      early_exits: 0,
      creator_theatre_rate: 1.0,
    },
    0.8
  );
  assert(
    runawayRes.cappedTheatreContribution <= 0.8 * 0.25 + 1e-12,
    `Theatre contribution ${runawayRes.cappedTheatreContribution} exceeded 25% of baseScore`
  );
  assert.strictEqual(Number(runawayRes.score.toFixed(6)), 1.0);

  // Negative early exits still penalize
  const exitPenaltyRes = homeRouter.computeTheatreScore(
    {
      avg_completion_rate: 0,
      total_watch_time: 0,
      watch_count: 10,
      theatre_completions: 0,
      theatre_rewatches: 0,
      upnext_taps: 0,
      early_exits: 3,
      creator_theatre_rate: 0,
    },
    0.8
  );
  assert(exitPenaltyRes.score < 0.8, 'Early exits must reduce score');

  // Verify SQL uses single-pass CTE and ranks theatre post above equal-base post
  const homeApp = express();
  homeApp.use('/api/home', homeRouter);
  const homeServer = await new Promise((resolve) => {
    const s = homeApp.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const feedRes = await httpGet(homeServer.address().port, '/api/home/feed?mode=for_you&limit=10');
    assert.strictEqual(feedRes.status, 200);
    const items = feedRes.json?.data?.items || [];
    assert.strictEqual(items.length, 2);
    assert.strictEqual(items[0].id, 202, 'Post with theatre completions must rank above equal-base post without history');
    assert.strictEqual(items[1].id, 201);

    const feScans = capturedFeedSql.match(/\bFROM\s+feed_events\b/gi) || [];
    assert.strictEqual(feScans.length, 1, 'Main query must scan feed_events at most once in a CTE');
    assert(/COALESCE\(ts\.theatre_completions,\s*0\)/i.test(capturedFeedSql), 'Must COALESCE theatre metrics');
    assert(/LEAST\(sc\.raw_theatre_contribution,\s*0\.25\s*\*\s*GREATEST\(sc\.base_score,\s*0\)\)/i.test(capturedFeedSql), 'Must cap theatre contribution at 25% of base_score in SQL');

    console.log('PASS | T5b zero-history regression, 25% theatre bonus cap, single feed_events CTE, and Home feed ordering');
  } finally {
    await new Promise((r) => homeServer.close(r));
  }

  // ── 3. T6c Echo-chamber (>70% -> force 2 diff tags) & Creator Cap (2/20) + T6d Flag ──
  const dominantHistory = Array.from({ length: 40 }, () => 'drandee').concat(
    Array.from({ length: 10 }, () => 'music')
  ); // 80% 'drandee' (>70%)
  const guardCandidates = [
    { id: 1, user_id: 1, tags: ['drandee'], finalScore: 0.99 },
    { id: 2, user_id: 2, tags: ['drandee'], finalScore: 0.98 },
    { id: 3, user_id: 3, tags: ['travel'], finalScore: 0.85 },
    { id: 4, user_id: 4, tags: ['science'], finalScore: 0.80 },
    { id: 5, user_id: 5, tags: ['drandee'], finalScore: 0.95 },
  ];
  const guardedEcho = homeRouter.applyEchoChamberAndCreatorGuard(guardCandidates, dominantHistory);
  assert.strictEqual(guardedEcho[0].id, 3, 'First injected item must differ from dominant tag drandee');
  assert.strictEqual(guardedEcho[1].id, 4, 'Second injected item must differ from dominant tag drandee');
  assert.strictEqual(guardedEcho[2].id, 1, 'After 2 injected items, top score drandee resumes');

  // Creator cap: max 2 items per creator in any 20 consecutive items
  const singleCreatorSpam = Array.from({ length: 8 }, (_, idx) => ({
    id: 10 + idx,
    user_id: 777,
    tags: [`t${idx}`],
    finalScore: 0.9 - idx * 0.01,
  })).concat([
    { id: 50, user_id: 888, tags: ['art'], finalScore: 0.5 },
  ]);
  const creatorCapped = homeRouter.applyEchoChamberAndCreatorGuard(singleCreatorSpam, []);
  const creator777Count = creatorCapped.filter((p) => p.user_id === 777).length;
  assert.strictEqual(creator777Count, 2, 'Single creator must appear at most 2 times in a 20-item window');

  // T6d: THEATRE_BONUS_ENABLED=false yields zero theatre contribution
  const prevFlag = process.env.THEATRE_BONUS_ENABLED;
  process.env.THEATRE_BONUS_ENABLED = 'false';
  const flagOffScore = homeRouter.computeTheatreScore(
    {
      avg_completion_rate: 0.9,
      total_watch_time: 1000,
      watch_count: 10,
      theatre_completions: 5,
      theatre_rewatches: 3,
      upnext_taps: 5,
      early_exits: 0,
      creator_theatre_rate: 1.0,
    },
    0.75
  );
  if (prevFlag === undefined) delete process.env.THEATRE_BONUS_ENABLED;
  else process.env.THEATRE_BONUS_ENABLED = prevFlag;
  assert.strictEqual(flagOffScore.theatreBonus, 0);
  assert.strictEqual(flagOffScore.cappedTheatreContribution, 0);
  assert.strictEqual(flagOffScore.score, Number((0.75 + 0.2 * flagOffScore.engagementValue).toFixed(15)));

  // T6b: 7-day suppression written to user_content_preferences & honored by safetyFilter
  const safetyFilterPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'safetyFilter.js'));
  const engagementPath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'engagement.js'));
  const capturedPrefInserts = [];
  const negMockPool = {
    query: async (sql, params = []) => {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/SELECT COALESCE\(creator_id, user_id\)/i.test(s)) {
        return { rows: [{ creator_id: 91, tags: ['comedy'], category: null }] };
      }
      if (/INSERT INTO user_content_preferences/i.test(s)) {
        capturedPrefInserts.push(params);
        return { rows: [] };
      }
      if (/FROM user_content_preferences/i.test(s)) {
        return { rows: [{ hidden_category: 't6_suppress:91:comedy' }] };
      }
      return { rows: [] };
    },
  };
  const prevDb2 = require.cache[dbPath];
  const prevAuth2 = require.cache[authPath];
  require.cache[dbPath] = mkModule(dbPath, { pool: negMockPool });
  require.cache[authPath] = mkModule(authPath, (req, _res, next) => {
    req.auth = { userId: 44, role: 'user', accountStatus: 'ACTIVE' };
    next();
  });
  delete require.cache[safetyFilterPath];
  delete require.cache[engagementPath];
  const { filterCandidates, loadUserSafetyLists } = require(safetyFilterPath);
  const engagementRouterFactory = require(engagementPath);
  const negApp = express();
  negApp.use(express.json());
  negApp.use('/api/engagement', engagementRouterFactory(negMockPool));
  const negServer = await new Promise((resolve) => {
    const s = negApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const niRes = await httpPost(negServer.address().port, '/api/engagement/not-interested/505', {});
    assert.strictEqual(niRes.status, 200);
    assert(
      capturedPrefInserts.some((p) => p[1] === 't6_suppress:91:comedy'),
      'Not interested must persist 7-day creator+tag suppression key in user_content_preferences'
    );
    const safety = await loadUserSafetyLists(negMockPool, 44);
    const kept = filterCandidates(
      [
        { id: 601, user_id: 91, tags: ['comedy'], moderation_status: 'approved' },
        { id: 602, user_id: 91, tags: ['travel'], moderation_status: 'approved' },
        { id: 603, user_id: 92, tags: ['comedy'], moderation_status: 'approved' },
      ],
      safety
    );
    assert.deepStrictEqual(
      kept.map((p) => p.id),
      [602, 603],
      'safetyFilter must suppress 7-day matching creator+tag posts while allowing other combinations'
    );
  } finally {
    if (prevDb2) require.cache[dbPath] = prevDb2;
    else delete require.cache[dbPath];
    if (prevAuth2) require.cache[authPath] = prevAuth2;
    else delete require.cache[authPath];
    await new Promise((r) => negServer.close(r));
  }

  console.log('PASS | T6a/T6b/T6c/T6d backend wellbeing event, 7-day suppression, echo-chamber guard, creator cap, & flag');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});

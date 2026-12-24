'use strict';

/**
 * test_studio_rollup.js
 *
 * Verifies:
 *   1. Profile visit logging on GET /api/user/:id and GET /api/user/username/:username
 *      (counts anonymous & non-owner visits, skips owner self-views, never fails on DB errors).
 *   2. Runtime information_schema.columns discovery in studioRollup & studioBackfill:
 *      - omits updated_at when absent from live schema
 *      - includes updated_at = NOW() when present
 *   3. Daily rollup (backend/jobs/studioRollup.js):
 *      - respect, share, save, watch_session events are reflected in daily_post_stats and daily_creator_stats
 *      - unique_respecters uses COUNT(DISTINCT user_id) across creator posts
 *      - profile_visits increment daily_creator_stats.profile_visits and weighted rank_score (3*respects + 1*views + 2*profile_visits)
 *      - running rollup twice produces identical rows (idempotent ON CONFLICT DO UPDATE)
 *      - graceful error handling (logs and continues on failures / 42P01 fallback)
 *   4. Historical backfill (backend/jobs/studioBackfill.js):
 *      - seeds daily_post_stats & daily_creator_stats from posts.watch_count / total_respects / share_count / save_count
 *      - running backfill twice produces identical rows (idempotent)
 *
 * Run: node backend/tests/test_studio_rollup.js
 */

const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');
const express = require('express');

const BACKEND_ROOT = path.resolve(__dirname, '..');

const {
  RANK_WEIGHTS,
  getTableColumns,
  buildPostRollupSql,
  buildCreatorRollupSql,
  resolveTargetDate,
  runStudioRollup,
} = require(path.join(BACKEND_ROOT, 'jobs', 'studioRollup.js'));

const {
  buildPostBackfillSql,
  buildCreatorBackfillSql,
  runStudioBackfill,
} = require(path.join(BACKEND_ROOT, 'jobs', 'studioBackfill.js'));

function createInMemoryAnalyticsDb({ hasUpdatedAt = true } = {}) {
  const basePostCols = ['post_id', 'stat_date', 'views', 'respects', 'shares', 'saves'];
  const baseCreatorCols = ['creator_id', 'stat_date', 'views', 'respects', 'profile_visits', 'unique_respecters', 'rank_score'];

  const state = {
    tableColumns: {
      daily_post_stats: hasUpdatedAt ? [...basePostCols, 'updated_at'] : [...basePostCols],
      daily_creator_stats: hasUpdatedAt ? [...baseCreatorCols, 'updated_at'] : [...baseCreatorCols],
    },
    users: [
      { id: 10, name: 'Creator One', username: 'creator_one', is_protected: false, account_status: 'ACTIVE', role: 'user' },
      { id: 11, name: 'Viewer Two', username: 'viewer_two', is_protected: false, account_status: 'ACTIVE', role: 'user' },
      { id: 12, name: 'Viewer Three', username: 'viewer_three', is_protected: false, account_status: 'ACTIVE', role: 'user' },
    ],
    posts: [
      {
        id: 101,
        user_id: 10,
        creator_id: 10,
        is_deleted: false,
        watch_count: 15,
        total_respects: 4,
        share_count: 2,
        save_count: 3,
        created_at: '2026-12-20T10:00:00.000Z',
      },
      {
        id: 102,
        user_id: null,
        creator_id: 10,
        is_deleted: false,
        watch_count: 5,
        total_respects: 1,
        share_count: 0,
        save_count: 1,
        created_at: '2026-12-20T14:00:00.000Z',
      },
      {
        id: 103,
        user_id: 10,
        creator_id: 10,
        is_deleted: true, // must be excluded from rollups and backfill
        watch_count: 999,
        total_respects: 999,
        share_count: 999,
        save_count: 999,
        created_at: '2026-12-20T15:00:00.000Z',
      },
    ],
    watch_sessions: [],
    respects: [],
    shares: [],
    saved_posts: [],
    profile_visits: [],
    daily_post_stats: new Map(),     // key: `${post_id}:${stat_date}`
    daily_creator_stats: new Map(),  // key: `${creator_id}:${stat_date}`
    simulateProfileVisitsMissing: false,
  };

  let nextVisitId = 1;
  const toDateStr = (val) => new Date(val).toISOString().slice(0, 10);

  const assertSchemaRespected = (sql, tableName) => {
    const allowedCols = new Set(state.tableColumns[tableName] || []);
    if (!allowedCols.has('updated_at')) {
      assert(
        !/\bupdated_at\b/i.test(sql),
        `SQL for ${tableName} referenced "updated_at" even though information_schema omits it`
      );
    }
  };

  const pool = {
    state,
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();

      // --- Schema column discovery ---
      if (/FROM information_schema\.columns/i.test(s)) {
        const tableName = String(params[0] || '');
        const cols = state.tableColumns[tableName] || [];
        return { rows: cols.map((column_name) => ({ column_name })) };
      }

      // --- User route queries ---
      if (/FROM user_blocks/i.test(s)) {
        return { rows: [] };
      }
      if (/FROM follows WHERE follower_id = \$1 AND following_id = \$2/i.test(s)) {
        return { rows: [] };
      }
      if (/FROM users u WHERE LOWER\(u\.username\) = LOWER\(\$1\)/i.test(s)) {
        const target = String(params[0] || '').toLowerCase();
        const u = state.users.find((x) => x.username.toLowerCase() === target);
        return { rows: u ? [{ ...u, followers_count: 0, following_count: 0, total_respects: 0 }] : [] };
      }
      if (/FROM users u WHERE u\.id = \$1/i.test(s)) {
        const id = Number(params[0]);
        const u = state.users.find((x) => Number(x.id) === id);
        return { rows: u ? [{ ...u, followers_count: 0, following_count: 0, total_respects: 0 }] : [] };
      }
      if (/^INSERT INTO profile_visits/i.test(s)) {
        if (state.simulateProfileVisitsMissing) {
          const err = new Error('relation "profile_visits" does not exist');
          err.code = '42P01';
          throw err;
        }
        const row = {
          id: nextVisitId++,
          profile_user_id: Number(params[0]),
          visitor_user_id: params[1] != null ? Number(params[1]) : null,
          created_at: new Date().toISOString(),
        };
        state.profile_visits.push(row);
        return { rows: [row], rowCount: 1 };
      }

      // --- Studio daily_post_stats rollup ---
      if (/INSERT INTO daily_post_stats/i.test(s) && /WITH post_views AS/i.test(s)) {
        assertSchemaRespected(s, 'daily_post_stats');
        assert(s.includes('ON CONFLICT (post_id, stat_date) DO UPDATE'), 'daily_post_stats rollup must use ON CONFLICT DO UPDATE');
        const targetDate = String(params[0]);
        let affected = 0;

        for (const p of state.posts) {
          if (p.is_deleted) continue;
          const views = state.watch_sessions.filter((w) => w.post_id === p.id && toDateStr(w.created_at) === targetDate).length;
          const respects = state.respects.filter((r) => r.post_id === p.id && toDateStr(r.created_at) === targetDate).length;
          const shares = state.shares.filter((sh) => sh.post_id === p.id && toDateStr(sh.created_at) === targetDate).length;
          const saves = state.saved_posts.filter((sv) => sv.post_id === p.id && toDateStr(sv.created_at) === targetDate).length;

          if (views > 0 || respects > 0 || shares > 0 || saves > 0) {
            const key = `${p.id}:${targetDate}`;
            state.daily_post_stats.set(key, {
              post_id: p.id,
              stat_date: targetDate,
              views,
              respects,
              shares,
              saves,
            });
            affected++;
          }
        }
        return { rows: [], rowCount: affected };
      }

      // --- Studio daily_creator_stats rollup ---
      if (/INSERT INTO daily_creator_stats/i.test(s) && /WITH creator_views AS/i.test(s)) {
        assertSchemaRespected(s, 'daily_creator_stats');
        assert(s.includes('ON CONFLICT (creator_id, stat_date) DO UPDATE'), 'daily_creator_stats rollup must use ON CONFLICT DO UPDATE');
        const usesProfileVisitsTable = /FROM profile_visits pv/i.test(s);
        if (usesProfileVisitsTable && state.simulateProfileVisitsMissing) {
          const err = new Error('relation "profile_visits" does not exist');
          err.code = '42P01';
          throw err;
        }

        const targetDate = String(params[0]);
        const activePostsById = new Map(
          state.posts.filter((p) => !p.is_deleted).map((p) => [p.id, p])
        );
        let affected = 0;

        for (const u of state.users) {
          const creatorId = u.id;
          const creatorPostIds = new Set(
            state.posts
              .filter((p) => !p.is_deleted && (p.creator_id ?? p.user_id) === creatorId)
              .map((p) => p.id)
          );

          const views = state.watch_sessions.filter(
            (w) => creatorPostIds.has(w.post_id) && toDateStr(w.created_at) === targetDate
          ).length;

          const dayRespects = state.respects.filter(
            (r) => creatorPostIds.has(r.post_id) && activePostsById.has(r.post_id) && toDateStr(r.created_at) === targetDate
          );
          const respects = dayRespects.length;
          const uniqueRespecters = new Set(dayRespects.map((r) => r.user_id)).size;

          const profileVisits = usesProfileVisitsTable
            ? state.profile_visits.filter(
                (v) => v.profile_user_id === creatorId && toDateStr(v.created_at) === targetDate
              ).length
            : 0;

          if (views > 0 || respects > 0 || profileVisits > 0) {
            const rankScore =
              respects * RANK_WEIGHTS.respects +
              views * RANK_WEIGHTS.views +
              profileVisits * RANK_WEIGHTS.profile_visits;

            const key = `${creatorId}:${targetDate}`;
            state.daily_creator_stats.set(key, {
              creator_id: creatorId,
              stat_date: targetDate,
              views,
              respects,
              profile_visits: profileVisits,
              unique_respecters: uniqueRespecters,
              rank_score: rankScore.toFixed(2),
            });
            affected++;
          }
        }
        return { rows: [], rowCount: affected };
      }

      // --- Backfill daily_post_stats ---
      if (/INSERT INTO daily_post_stats/i.test(s) && /FROM posts p/i.test(s)) {
        assertSchemaRespected(s, 'daily_post_stats');
        assert(s.includes('ON CONFLICT (post_id, stat_date) DO UPDATE'), 'daily_post_stats backfill must use ON CONFLICT DO UPDATE');
        let affected = 0;
        for (const p of state.posts) {
          if (p.is_deleted || (p.creator_id ?? p.user_id) == null) continue;
          const views = p.watch_count || 0;
          const respects = p.total_respects || 0;
          const shares = p.share_count || 0;
          const saves = p.save_count || 0;
          if (views === 0 && respects === 0 && shares === 0 && saves === 0) continue;

          const statDate = toDateStr(p.created_at);
          const key = `${p.id}:${statDate}`;
          const prev = state.daily_post_stats.get(key) || { views: 0, respects: 0, shares: 0, saves: 0 };
          state.daily_post_stats.set(key, {
            post_id: p.id,
            stat_date: statDate,
            views: Math.max(prev.views, views),
            respects: Math.max(prev.respects, respects),
            shares: Math.max(prev.shares, shares),
            saves: Math.max(prev.saves, saves),
          });
          affected++;
        }
        return { rows: [], rowCount: affected };
      }

      // --- Backfill daily_creator_stats ---
      if (/INSERT INTO daily_creator_stats/i.test(s) && /WITH creator_post_totals AS/i.test(s)) {
        assertSchemaRespected(s, 'daily_creator_stats');
        assert(s.includes('ON CONFLICT (creator_id, stat_date) DO UPDATE'), 'daily_creator_stats backfill must use ON CONFLICT DO UPDATE');
        const grouped = new Map();
        for (const p of state.posts) {
          const cid = p.creator_id ?? p.user_id;
          if (p.is_deleted || !cid || !state.users.some((u) => u.id === cid)) continue;
          if ((p.watch_count || 0) === 0 && (p.total_respects || 0) === 0) continue;
          const statDate = toDateStr(p.created_at);
          const key = `${cid}:${statDate}`;
          const cur = grouped.get(key) || { creator_id: cid, stat_date: statDate, views: 0, respects: 0 };
          cur.views += p.watch_count || 0;
          cur.respects += p.total_respects || 0;
          grouped.set(key, cur);
        }

        let affected = 0;
        for (const [key, grp] of grouped.entries()) {
          const rankScore = grp.respects * RANK_WEIGHTS.respects + grp.views * RANK_WEIGHTS.views;
          const prev = state.daily_creator_stats.get(key);
          state.daily_creator_stats.set(key, {
            creator_id: grp.creator_id,
            stat_date: grp.stat_date,
            views: Math.max(prev ? prev.views : 0, grp.views),
            respects: Math.max(prev ? prev.respects : 0, grp.respects),
            profile_visits: prev ? prev.profile_visits : 0,
            unique_respecters: prev ? prev.unique_respecters : 0,
            rank_score: Math.max(prev ? Number(prev.rank_score) : 0, rankScore).toFixed(2),
          });
          affected++;
        }
        return { rows: [], rowCount: affected };
      }

      return { rows: [] };
    },
  };

  return { pool, state };
}

function loadUserRouter(pool) {
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const ratePath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'rateLimiters.js'));
  const notifyPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'notify.js'));
  const notifSvcPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'notificationService.js'));
  const visPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'visibility.js'));
  const userRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'user.js'));

  delete require.cache[userRoutePath];
  delete require.cache[visPath];

  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => next();
  require.cache[authPath] = fakeAuth;

  const pass = (req, res, next) => next();
  const fakeRate = new Module(ratePath);
  fakeRate.filename = ratePath;
  fakeRate.loaded = true;
  fakeRate.exports = { usernameCheckLimiter: pass, followRequestLimiter: pass };
  require.cache[ratePath] = fakeRate;

  const fakeNotify = new Module(notifyPath);
  fakeNotify.filename = notifyPath;
  fakeNotify.loaded = true;
  fakeNotify.exports = { sendNotification: async () => ({}) };
  require.cache[notifyPath] = fakeNotify;

  const fakeNotifSvc = new Module(notifSvcPath);
  fakeNotifSvc.filename = notifSvcPath;
  fakeNotifSvc.loaded = true;
  fakeNotifSvc.exports = { NOTIFICATION_TYPES: {}, createNotification: async () => ({}) };
  require.cache[notifSvcPath] = fakeNotifSvc;

  const realVis = require(visPath);
  const patchedVis = new Module(visPath);
  patchedVis.filename = visPath;
  patchedVis.loaded = true;
  patchedVis.exports = {
    ...realVis,
    resolveOptionalViewer: async (req) => {
      const raw = req.headers['x-test-viewer-id'];
      const id = raw != null ? parseInt(raw, 10) : null;
      return { userId: Number.isInteger(id) ? id : null, role: 'user', isPrivileged: false };
    },
  };
  require.cache[visPath] = patchedVis;

  const userRoutesFactory = require(userRoutePath);
  const app = express();
  app.use(express.json());
  app.use('/api/user', userRoutesFactory(pool));
  return app;
}

function httpGet(server, reqPath, headers = {}) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method: 'GET', headers },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, json: JSON.parse(body) });
          } catch {
            resolve({ status: res.statusCode, json: null });
          }
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function runTests() {
  console.log('\n======================================');
  console.log('Studio Analytics Rollup & Backfill Tests');
  console.log('======================================\n');

  // Test 1: Dynamic schema SQL builder with and without updated_at
  assert.deepStrictEqual(RANK_WEIGHTS, { respects: 3, views: 1, profile_visits: 2 });

  const postColsNoUpdated = new Set(['post_id', 'stat_date', 'views', 'respects', 'shares', 'saves']);
  const creatorColsNoUpdated = new Set(['creator_id', 'stat_date', 'views', 'respects', 'profile_visits', 'unique_respecters', 'rank_score']);
  assert(!/\bupdated_at\b/i.test(buildPostRollupSql(postColsNoUpdated)));
  assert(!/\bupdated_at\b/i.test(buildCreatorRollupSql(creatorColsNoUpdated)));
  assert(!/\bupdated_at\b/i.test(buildPostBackfillSql(postColsNoUpdated)));
  assert(!/\bupdated_at\b/i.test(buildCreatorBackfillSql(creatorColsNoUpdated)));

  const postColsWithUpdated = new Set([...postColsNoUpdated, 'updated_at']);
  const creatorColsWithUpdated = new Set([...creatorColsNoUpdated, 'updated_at']);
  assert(/\bupdated_at\b/i.test(buildPostRollupSql(postColsWithUpdated)));
  assert(/\bupdated_at\b/i.test(buildCreatorRollupSql(creatorColsWithUpdated)));
  assert(/\bupdated_at\b/i.test(buildPostBackfillSql(postColsWithUpdated)));
  assert(/\bupdated_at\b/i.test(buildCreatorBackfillSql(creatorColsWithUpdated)));

  assert.strictEqual(resolveTargetDate('2026-12-24'), '2026-12-24');
  assert.throws(() => resolveTargetDate('not-a-date'));
  console.log('PASS 1: Runtime schema SQL builder (with/without updated_at), weights, and date validation verified.');

  // Run full end-to-end against schema WITHOUT updated_at first (simulating pre-migration live DB)
  const noUpdated = createInMemoryAnalyticsDb({ hasUpdatedAt: false });
  const colsCheck = await getTableColumns(noUpdated.pool, 'daily_post_stats');
  assert.strictEqual(colsCheck.has('updated_at'), false);
  noUpdated.state.watch_sessions.push({ user_id: 11, post_id: 101, created_at: '2026-12-24T10:00:00.000Z' });
  const noUpdBackfill = await runStudioBackfill({ pool: noUpdated.pool });
  const noUpdRollup = await runStudioRollup({ pool: noUpdated.pool, targetDate: '2026-12-24' });
  assert.strictEqual(noUpdBackfill.errors.length, 0);
  assert.strictEqual(noUpdRollup.errors.length, 0);
  assert.strictEqual(noUpdBackfill.postStatsRows, 2);
  assert.strictEqual(noUpdRollup.postStatsRows, 1);
  console.log('PASS 2: Backfill & rollup succeeded on live-like schema without updated_at.');

  // Full suite with updated_at present
  const { pool, state } = createInMemoryAnalyticsDb({ hasUpdatedAt: true });
  const today = new Date().toISOString().slice(0, 10);
  const targetTs = `${today}T12:00:00.000Z`;
  const otherDayTs = '2026-12-01T12:00:00.000Z';

  // Test 3: Profile visits logged via GET /api/user/:id and GET /api/user/username/:username
  const app = loadUserRouter(pool);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const resById = await httpGet(server, '/api/user/10', { 'x-test-viewer-id': '11' });
    assert.strictEqual(resById.status, 200);
    assert.strictEqual(resById.json.success, true);

    const resAnonByUsername = await httpGet(server, '/api/user/username/creator_one');
    assert.strictEqual(resAnonByUsername.status, 200);
    assert.strictEqual(resAnonByUsername.json.success, true);

    const resAuthByUsername = await httpGet(server, '/api/user/username/creator_one', { 'x-test-viewer-id': '12' });
    assert.strictEqual(resAuthByUsername.status, 200);

    const resSelfById = await httpGet(server, '/api/user/10', { 'x-test-viewer-id': '10' });
    const resSelfByUsername = await httpGet(server, '/api/user/username/creator_one', { 'x-test-viewer-id': '10' });
    assert.strictEqual(resSelfById.status, 200);
    assert.strictEqual(resSelfByUsername.status, 200);

    assert.strictEqual(state.profile_visits.length, 3, 'Should record 3 non-owner profile visits');
    assert.strictEqual(state.profile_visits[0].visitor_user_id, 11);
    assert.strictEqual(state.profile_visits[1].visitor_user_id, null);
    assert.strictEqual(state.profile_visits[2].visitor_user_id, 12);

    state.simulateProfileVisitsMissing = true;
    const silentWarn = [];
    const origWarn = console.warn;
    console.warn = (...args) => silentWarn.push(args.join(' '));
    try {
      const resGraceful = await httpGet(server, '/api/user/10', { 'x-test-viewer-id': '11' });
      assert.strictEqual(resGraceful.status, 200, 'Profile fetch must succeed even if profile_visits fails');
      assert.strictEqual(silentWarn.length, 1);
    } finally {
      console.warn = origWarn;
      state.simulateProfileVisitsMissing = false;
    }
    console.log('PASS 3: Profile visit logging verified (id + username routes, anonymous + authed, owner excluded, non-blocking error recovery).');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Test 4: Seed watch_sessions, respects, shares, saved_posts and verify rollup
  state.watch_sessions.push(
    { user_id: 11, post_id: 101, created_at: targetTs },
    { user_id: 12, post_id: 101, created_at: targetTs },
    { user_id: 11, post_id: 102, created_at: targetTs },
    { user_id: 11, post_id: 103, created_at: targetTs },
    { user_id: 11, post_id: 101, created_at: otherDayTs }
  );
  state.respects.push(
    { user_id: 11, post_id: 101, created_at: targetTs },
    { user_id: 12, post_id: 101, created_at: targetTs },
    { user_id: 11, post_id: 102, created_at: targetTs },
    { user_id: 12, post_id: 103, created_at: targetTs },
    { user_id: 12, post_id: 101, created_at: otherDayTs }
  );
  state.shares.push(
    { user_id: 11, post_id: 101, platform: 'copy', created_at: targetTs },
    { user_id: 11, post_id: 101, platform: 'whatsapp', created_at: otherDayTs }
  );
  state.saved_posts.push(
    { user_id: 12, post_id: 101, created_at: targetTs },
    { user_id: 11, post_id: 101, created_at: otherDayTs }
  );

  const run1 = await runStudioRollup({ pool, targetDate: today });
  assert.strictEqual(run1.errors.length, 0);
  assert.strictEqual(run1.postStatsRows, 2);
  assert.strictEqual(run1.creatorStatsRows, 1);

  assert.deepStrictEqual(state.daily_post_stats.get(`101:${today}`), {
    post_id: 101,
    stat_date: today,
    views: 2,
    respects: 2,
    shares: 1,
    saves: 1,
  });
  assert.deepStrictEqual(state.daily_post_stats.get(`102:${today}`), {
    post_id: 102,
    stat_date: today,
    views: 1,
    respects: 1,
    shares: 0,
    saves: 0,
  });
  assert.strictEqual(state.daily_post_stats.has(`103:${today}`), false, 'Deleted post must be excluded');

  const creatorStatsRun1 = { ...state.daily_creator_stats.get(`10:${today}`) };
  assert.deepStrictEqual(creatorStatsRun1, {
    creator_id: 10,
    stat_date: today,
    views: 3,
    respects: 3,
    profile_visits: 3,
    unique_respecters: 2,
    rank_score: '18.00',
  });
  console.log('PASS 4: Respect/share/save/watch, unique_respecters, profile_visits, and weighted rank_score verified.');

  // Test 5: Idempotency — running rollup twice produces identical values
  const snapshotPost101 = { ...state.daily_post_stats.get(`101:${today}`) };
  const snapshotPost102 = { ...state.daily_post_stats.get(`102:${today}`) };
  const snapshotCreator = { ...state.daily_creator_stats.get(`10:${today}`) };

  const run2 = await runStudioRollup({ pool, targetDate: today });
  assert.strictEqual(run2.errors.length, 0);
  assert.deepStrictEqual(state.daily_post_stats.get(`101:${today}`), snapshotPost101);
  assert.deepStrictEqual(state.daily_post_stats.get(`102:${today}`), snapshotPost102);
  assert.deepStrictEqual(state.daily_creator_stats.get(`10:${today}`), snapshotCreator);
  console.log('PASS 5: Running studioRollup twice yielded identical counts (idempotent).');

  // Test 6: Backfill seeds historical stats from posts.* and is idempotent
  const bf1 = await runStudioBackfill({ pool });
  assert.strictEqual(bf1.errors.length, 0);
  assert.strictEqual(bf1.postStatsRows, 2);
  assert.strictEqual(bf1.creatorStatsRows, 1);

  assert.deepStrictEqual(state.daily_post_stats.get('101:2026-12-20'), {
    post_id: 101,
    stat_date: '2026-12-20',
    views: 15,
    respects: 4,
    shares: 2,
    saves: 3,
  });
  assert.deepStrictEqual(state.daily_post_stats.get('102:2026-12-20'), {
    post_id: 102,
    stat_date: '2026-12-20',
    views: 5,
    respects: 1,
    shares: 0,
    saves: 1,
  });
  assert.strictEqual(state.daily_post_stats.has('103:2026-12-20'), false, 'Deleted post must be excluded from backfill');

  const bfCreatorSnap = { ...state.daily_creator_stats.get('10:2026-12-20') };
  assert.deepStrictEqual(bfCreatorSnap, {
    creator_id: 10,
    stat_date: '2026-12-20',
    views: 20,
    respects: 5,
    profile_visits: 0,
    unique_respecters: 0,
    rank_score: '35.00',
  });

  const bf2 = await runStudioBackfill({ pool });
  assert.strictEqual(bf2.errors.length, 0);
  assert.deepStrictEqual(state.daily_creator_stats.get('10:2026-12-20'), bfCreatorSnap);
  console.log('PASS 6: Running studioBackfill twice seeded historical stats idempotently.');

  // Test 7: Rollup fault-tolerance (logs error and continues)
  const quietLogger = { error: () => {}, warn: () => {} };
  const failingPool = {
    async query(sql, params) {
      if (/FROM information_schema\.columns/i.test(sql)) {
        const t = String(params[0] || '');
        const cols = t === 'daily_post_stats' ? [...postColsWithUpdated] : [...creatorColsWithUpdated];
        return { rows: cols.map((column_name) => ({ column_name })) };
      }
      if (/INSERT INTO daily_post_stats/i.test(sql)) {
        throw new Error('simulated post rollup failure');
      }
      if (/FROM profile_visits pv/i.test(sql)) {
        const e = new Error('relation "profile_visits" does not exist');
        e.code = '42P01';
        throw e;
      }
      return { rows: [], rowCount: 1 };
    },
  };
  const errSummary = await runStudioRollup({ pool: failingPool, targetDate: today, logger: quietLogger });
  assert.strictEqual(errSummary.errors.length, 1);
  assert.strictEqual(errSummary.errors[0].step, 'daily_post_stats');
  assert.strictEqual(errSummary.creatorStatsRows, 1, 'Creator rollup fallback must still run when post rollup fails');
  console.log('PASS 7: Rollup error wrapping & missing-table fallback verified.');

  console.log('\nALL STUDIO ROLLUP TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

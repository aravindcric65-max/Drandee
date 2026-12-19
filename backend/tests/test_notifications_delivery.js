'use strict';

const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');

const BACKEND_ROOT = path.resolve(__dirname, '..');

// Exact production notifications table columns (NO comment_id, NO metadata, NO read_at)
const PROD_NOTIFICATION_COLS = new Set([
  'id',
  'user_id',
  'type',
  'actor_id',
  'actor_name',
  'actor_avatar',
  'title',
  'message',
  'post_id',
  'read',
  'created_at',
]);

function assertOnlyValidNotificationColumns(sql) {
  const s = String(sql).replace(/\s+/g, ' ').trim();
  const insertMatch = s.match(/INSERT INTO notifications\s*\(([^)]+)\)/i);
  if (insertMatch) {
    const cols = insertMatch[1].split(',').map((c) => c.trim().toLowerCase());
    for (const col of cols) {
      if (!PROD_NOTIFICATION_COLS.has(col)) {
        const err = new Error(`column "${col}" of relation "notifications" does not exist`);
        err.code = '42703';
        throw err;
      }
    }
  }
  const updateMatch = s.match(/UPDATE notifications\s+SET\s+(.+?)\s+WHERE/i);
  if (updateMatch) {
    const sets = updateMatch[1].split(',').map((part) => part.split('=')[0].trim().toLowerCase());
    for (const col of sets) {
      if (!PROD_NOTIFICATION_COLS.has(col)) {
        const err = new Error(`column "${col}" of relation "notifications" does not exist`);
        err.code = '42703';
        throw err;
      }
    }
  }
}

function createStrictPool({ prefsByUser = {}, users = [] } = {}) {
  const rows = [];
  const nextId = () => rows.length + 1;

  const query = async (sql, params = []) => {
    const s = String(sql).replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)/i.test(s)) return { rows: [] };

    if (/notifications/i.test(s)) {
      assertOnlyValidNotificationColumns(s);
    }

    if (/FROM notification_preferences/i.test(s)) {
      const uid = Number(params[0]);
      const p = prefsByUser[uid];
      return { rows: p ? [p] : [] };
    }

    if (/SELECT name, profile_pic FROM users WHERE id = \$1/i.test(s)) {
      const u = users.find((x) => Number(x.id) === Number(params[0]));
      return { rows: u ? [{ name: u.name, profile_pic: u.profile_pic }] : [] };
    }

    if (/^INSERT INTO notifications/i.test(s)) {
      const colMatch = s.match(/INSERT INTO notifications\s*\(([^)]+)\)/i);
      const cols = colMatch[1].split(',').map((c) => c.trim());
      const row = { id: nextId(), read: false, created_at: new Date() };
      let pIdx = 0;
      const valuesPart = s.match(/VALUES\s*\(([^)]+)\)/i)?.[1] || '';
      const valueTokens = valuesPart.split(',').map((v) => v.trim());
      cols.forEach((col, i) => {
        const tok = valueTokens[i];
        if (tok && tok.startsWith('$')) {
          row[col] = params[pIdx++];
        } else if (tok === 'false') {
          row[col] = false;
        } else if (/^NOW\(\)$/i.test(tok)) {
          row[col] = new Date();
        }
      });
      rows.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (/^UPDATE notifications/i.test(s)) {
      return { rows: [{ id: 1 }], rowCount: 1 };
    }

    return { rows: [] };
  };

  return {
    query,
    connect: async () => ({ query, release: () => {} }),
    rows,
  };
}

function loadRouteWithMockPool({ users = [], prefsByUser = {} }) {
  const express = require('express');
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const dbPath = require.resolve(path.join(BACKEND_ROOT, 'config', 'database.js'));
  const velPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'engagementVelocity.js'));
  const engVelPath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'engagement.js'));

  const pool = createStrictPool({ prefsByUser, users });
  const followRequests = [];
  const follows = [];
  const posts = [{ id: 500, user_id: 2, is_deleted: false, total_respects: 0, comment_count: 0 }];

  const baseQuery = pool.query;
  const routeQuery = async (sql, params = []) => {
    const s = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM notification_preferences|INSERT INTO notifications|UPDATE notifications|SELECT name, profile_pic FROM users/i.test(s)) {
      return baseQuery(sql, params);
    }
    if (/SELECT id,(?: account_status,)? is_protected FROM users WHERE id = \$1/i.test(s)) {
      const u = users.find((x) => Number(x.id) === Number(params[0]));
      return { rows: u ? [{ ...u }] : [] };
    }
    if (/FROM user_blocks/i.test(s)) return { rows: [] };
    if (/SELECT 1 FROM follows/i.test(s)) {
      const hit = follows.some((f) => Number(f.follower_id) === Number(params[0]) && Number(f.following_id) === Number(params[1]));
      return { rows: hit ? [{ '?column?': 1 }] : [] };
    }
    if (/FROM follow_requests/i.test(s) && /^SELECT/i.test(s)) {
      if (/WHERE id = \$1 AND target_id = \$2/i.test(s)) {
        const hit = followRequests.find((r) => r.id === Number(params[0]) && r.target_id === Number(params[1]));
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/WHERE requester_id = \$1 AND target_id = \$2/i.test(s)) {
        const hit = followRequests.find((r) => r.requester_id === Number(params[0]) && r.target_id === Number(params[1]));
        return { rows: hit ? [{ ...hit, in_cooldown: false, cooldown_until: null }] : [] };
      }
      return { rows: [] };
    }
    if (/DELETE FROM follow_requests/i.test(s)) return { rows: [] };
    if (/INSERT INTO follow_requests/i.test(s)) {
      const row = { id: followRequests.length + 1, requester_id: Number(params[0]), target_id: Number(params[1]), status: 'pending' };
      followRequests.push(row);
      return { rows: [row] };
    }
    if (/UPDATE follow_requests SET status = 'accepted'/i.test(s)) {
      const r = followRequests.find((x) => x.id === Number(params[0]));
      if (r) r.status = 'accepted';
      return { rows: r ? [r] : [] };
    }
    if (/INSERT INTO follows/i.test(s)) {
      const row = { follower_id: Number(params[0]), following_id: Number(params[1]) };
      follows.push(row);
      return { rows: [row] };
    }
    if (/COUNT\(\*\) FROM follows/i.test(s) || /followers_count/i.test(s)) {
      return { rows: [{ followers_count: follows.length, following_count: 0 }] };
    }
    if (/FROM posts WHERE id = \$1/i.test(s) && /^SELECT/i.test(s)) {
      const p = posts.find((x) => x.id === Number(params[0]));
      return { rows: p ? [{ ...p }] : [] };
    }
    if (/FROM respects WHERE user_id = \$1/i.test(s)) return { rows: [] };
    if (/INSERT INTO respects/i.test(s)) return { rows: [] };
    if (/UPDATE posts SET total_respects/i.test(s)) return { rows: [{ total_respects: 1 }] };
    if (/INSERT INTO comments/i.test(s)) {
      return { rows: [{ id: 700, user_id: Number(params[0]), text: params[2], created_at: new Date(), parent_comment_id: null }] };
    }
    if (/UPDATE posts SET comment_count/i.test(s)) return { rows: [{ comment_count: 1 }] };
    if (/SELECT name FROM users WHERE id = \$1/i.test(s)) {
      const u = users.find((x) => Number(x.id) === Number(params[0]));
      return { rows: u ? [{ name: u.name }] : [] };
    }
    return { rows: [] };
  };

  const wrappedPool = {
    query: routeQuery,
    connect: async () => ({ query: routeQuery, release: () => {} }),
    rows: pool.rows,
  };

  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    const id = parseInt((req.headers.authorization || '').replace('Bearer user-', ''), 10);
    req.auth = { userId: id, role: 'user', accountStatus: 'ACTIVE' };
    next();
  };

  const fakeDb = new Module(dbPath);
  fakeDb.filename = dbPath;
  fakeDb.loaded = true;
  fakeDb.exports = { pool: wrappedPool };

  const fakeVel = new Module(velPath);
  fakeVel.filename = velPath;
  fakeVel.loaded = true;
  fakeVel.exports = () => ({ trackAction: async () => {}, calculateVelocity: async () => null });

  const prevAuth = require.cache[authPath];
  const prevDb = require.cache[dbPath];
  const prevVel = require.cache[velPath];

  require.cache[authPath] = fakeAuth;
  require.cache[dbPath] = fakeDb;
  require.cache[velPath] = fakeVel;

  const userRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'user.js'));
  const notifyPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'notify.js'));
  const visPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'visibility.js'));
  delete require.cache[userRoutePath];
  delete require.cache[engVelPath];
  delete require.cache[notifyPath];

  // Temporarily allow private-post visibility check pass in test
  const userFactory = require(userRoutePath);
  const { sendNotification } = require(notifyPath);
  const notifService = require(path.join(BACKEND_ROOT, 'utils', 'notificationService.js'));

  if (prevAuth) require.cache[authPath] = prevAuth; else delete require.cache[authPath];
  if (prevDb) require.cache[dbPath] = prevDb; else delete require.cache[dbPath];
  if (prevVel) require.cache[velPath] = prevVel; else delete require.cache[velPath];

  const app = express();
  app.use(express.json());
  app.use('/api/user', userFactory(wrappedPool));
  return { app, wrappedPool, followRequests, sendNotification, notifService };
}

function request(server, method, urlPath, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        path: urlPath,
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(raw || '{}') }));
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const results = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push({ status: 'PASS', name });
    } catch (err) {
      results.push({ status: 'FAIL', name, detail: err.message });
    }
  };

  const users = [
    { id: 1, name: 'Requester Asha', profile_pic: 'https://ik.imagekit.io/drandee/asha.jpg', is_protected: false, account_status: 'ACTIVE' },
    { id: 2, name: 'Private Vikram', profile_pic: 'https://ik.imagekit.io/drandee/vikram.jpg', is_protected: true, account_status: 'ACTIVE' },
    { id: 3, name: 'Public Meera', profile_pic: 'https://ik.imagekit.io/drandee/meera.jpg', is_protected: false, account_status: 'ACTIVE' },
  ];

  await check('1. createNotification rejects zero unknown columns (strict mock) across follow_request, follow_request_accepted, follow, like/respect, and comment', async () => {
    const { sendNotification, notifService, wrappedPool } = loadRouteWithMockPool({ users });

    const r1 = await notifService.createNotification(wrappedPool, {
      userId: 2,
      actorId: 1,
      type: notifService.NOTIFICATION_TYPES.FOLLOW_REQUEST,
      message: 'requested to follow you',
      commentId: 99,
      metadata: { requestId: 5 },
    });
    assert.strictEqual(r1.type, 'follow_request');
    assert.strictEqual(r1.actor_name, 'Requester Asha');

    const r2 = await notifService.createNotification(wrappedPool, {
      userId: 1,
      actorId: 2,
      type: notifService.NOTIFICATION_TYPES.FOLLOW_REQUEST_ACCEPTED,
      message: 'accepted your follow request',
    });
    assert.strictEqual(r2.type, 'follow_request_accepted');
    assert.strictEqual(r2.actor_name, 'Private Vikram');

    const r3 = await sendNotification({ userId: 3, actorId: 1, type: 'follow', message: 'started following you' }, wrappedPool);
    assert.strictEqual(r3.type, 'follow');

    const r4 = await sendNotification({ userId: 3, actorId: 1, type: 'like', postId: 500, message: 'respected your post' }, wrappedPool);
    assert.strictEqual(r4.type, 'respect');
    assert.strictEqual(r4.post_id, 500);

    const r5 = await sendNotification({ userId: 3, actorId: 1, type: 'comment', postId: 500, message: 'Great reel!' }, wrappedPool);
    assert.strictEqual(r5.type, 'comment');
    assert.strictEqual(r5.message, 'Great reel!');
    assert.strictEqual(wrappedPool.rows.length, 5);
  });

  await check('2. notification_preferences disables suppressed types and allows enabled types', async () => {
    const prefsByUser = {
      2: {
        respect_enabled: false,
        comment_enabled: false,
        reply_enabled: true,
        follow_enabled: false,
        mention_enabled: true,
        system_enabled: true,
      },
    };
    const pool = createStrictPool({ prefsByUser, users });
    const notifService = require(path.join(BACKEND_ROOT, 'utils', 'notificationService.js'));

    const suppressedFollowReq = await notifService.createNotification(pool, {
      userId: 2, actorId: 1, type: 'follow_request', message: 'requested to follow you',
    });
    const suppressedLike = await notifService.createNotification(pool, {
      userId: 2, actorId: 1, type: 'respect', postId: 10, message: 'respected your post',
    });
    const suppressedComment = await notifService.createNotification(pool, {
      userId: 2, actorId: 1, type: 'comment', postId: 10, message: 'Nice!',
    });
    const allowedMention = await notifService.createNotification(pool, {
      userId: 2, actorId: 1, type: 'mention', postId: 10, message: 'mentioned you',
    });

    assert.strictEqual(suppressedFollowReq, null);
    assert.strictEqual(suppressedLike, null);
    assert.strictEqual(suppressedComment, null);
    assert.strictEqual(allowedMention.type, 'mention');
    assert.strictEqual(pool.rows.length, 1);
  });

  await check('3. POST /api/user/follow/:id -> approve delivers follow_request then follow_request_accepted to requester without 42703', async () => {
    const { app, wrappedPool, followRequests } = loadRouteWithMockPool({ users });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const reqRes = await request(server, 'POST', '/api/user/follow/2', { token: 'user-1' });
      assert.strictEqual(reqRes.status, 200);
      assert.strictEqual(reqRes.json.requestPending, true);
      assert.strictEqual(followRequests.length, 1);

      // Approve passing actor_id as :id + targetUserId body (Item 2 compatibility)
      const appRes = await request(server, 'POST', '/api/user/follow-requests/1/approve', {
        token: 'user-2',
        body: { targetUserId: 1 },
      });
      assert.strictEqual(appRes.status, 200);
      assert.strictEqual(appRes.json.approved, true);

      const followReqNotif = wrappedPool.rows.find((r) => r.type === 'follow_request');
      const acceptedNotif = wrappedPool.rows.find((r) => r.type === 'follow_request_accepted');
      assert(followReqNotif, 'follow_request notification must persist');
      assert.strictEqual(Number(followReqNotif.user_id), 2);
      assert.strictEqual(Number(followReqNotif.actor_id), 1);

      assert(acceptedNotif, 'follow_request_accepted notification must persist');
      assert.strictEqual(Number(acceptedNotif.user_id), 1);
      assert.strictEqual(Number(acceptedNotif.actor_id), 2);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  for (const r of results) {
    console.log(`${r.status} | ${r.name}${r.detail ? ' :: ' + r.detail : ''}`);
  }
  const failCount = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSUMMARY: passed=${results.length - failCount}/${results.length}, failed=${failCount}`);
  process.exit(failCount > 0 ? 1 : 0);
})();

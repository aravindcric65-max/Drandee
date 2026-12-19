'use strict';

const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');

const BACKEND_ROOT = path.resolve(__dirname, '..');

function loadUserRouterWithLiveCountsMock() {
  const express = require('express');
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const ratePath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'rateLimiters.js'));
  const notifyPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'notify.js'));
  const notifSvcPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'notificationService.js'));

  const USERS = [
    {
      id: 1,
      name: 'Public Owner',
      username: 'pub_owner',
      email: 'pub@example.invalid',
      bio: 'Public bio',
      is_protected: false,
      account_status: 'ACTIVE',
      role: 'user',
      identity_level: 'Rising',
      // Deliberately stale cached columns to prove routes use COUNT(*) on follows
      followers_count: 999,
      following_count: 888,
      onboarding_completed: true,
      username_set: true,
      created_at: new Date('2026-01-01T00:00:00Z'),
    },
    {
      id: 2,
      name: 'Private Owner',
      username: 'priv_owner',
      email: 'priv@example.invalid',
      bio: 'Private bio',
      is_protected: true,
      account_status: 'ACTIVE',
      role: 'user',
      identity_level: 'Rising',
      followers_count: 777,
      following_count: 666,
      onboarding_completed: true,
      username_set: true,
      created_at: new Date('2026-01-01T00:00:00Z'),
    },
    {
      id: 3,
      name: 'Viewer Fan',
      username: 'viewer_fan',
      email: 'fan@example.invalid',
      bio: 'Fan bio',
      is_protected: false,
      account_status: 'ACTIVE',
      role: 'user',
      identity_level: 'Emerging',
      followers_count: 555,
      following_count: 444,
      onboarding_completed: true,
      username_set: true,
      created_at: new Date('2026-01-01T00:00:00Z'),
    },
  ];

  let FOLLOWS = [];
  let FOLLOW_REQUESTS = [];
  let nextReqId = 10;

  const countFollowers = (uid) => FOLLOWS.filter((f) => Number(f.following_id) === Number(uid)).length;
  const countFollowing = (uid) => FOLLOWS.filter((f) => Number(f.follower_id) === Number(uid)).length;

  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return res.status(401).json({ success: false, error: 'Auth required' });
    const id = parseInt(token.replace('user-', ''), 10);
    req.auth = { userId: Number.isInteger(id) ? id : null, role: 'user', accountStatus: 'ACTIVE' };
    next();
  };

  const passLimiter = (req, res, next) => next();
  const fakeRate = new Module(ratePath);
  fakeRate.filename = ratePath;
  fakeRate.loaded = true;
  fakeRate.exports = { usernameCheckLimiter: passLimiter, followRequestLimiter: passLimiter };

  const fakeNotify = new Module(notifyPath);
  fakeNotify.filename = notifyPath;
  fakeNotify.loaded = true;
  fakeNotify.exports = { sendNotification: async () => ({ id: 1 }) };

  const fakeNotifSvc = new Module(notifSvcPath);
  fakeNotifSvc.filename = notifSvcPath;
  fakeNotifSvc.loaded = true;
  fakeNotifSvc.exports = {
    createNotification: async () => ({ id: 1 }),
    NOTIFICATION_TYPES: {
      FOLLOW_REQUEST: 'follow_request',
      FOLLOW_REQUEST_ACCEPTED: 'follow_request_accepted',
    },
  };

  const prevAuth = require.cache[authPath];
  const prevRate = require.cache[ratePath];
  const prevNotify = require.cache[notifyPath];
  const prevNotifSvc = require.cache[notifSvcPath];
  require.cache[authPath] = fakeAuth;
  require.cache[ratePath] = fakeRate;
  require.cache[notifyPath] = fakeNotify;
  require.cache[notifSvcPath] = fakeNotifSvc;

  const userRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'user.js'));
  delete require.cache[userRoutePath];
  const userFactory = require(userRoutePath);

  if (prevAuth) require.cache[authPath] = prevAuth; else delete require.cache[authPath];
  if (prevRate) require.cache[ratePath] = prevRate; else delete require.cache[ratePath];
  if (prevNotify) require.cache[notifyPath] = prevNotify; else delete require.cache[notifyPath];
  if (prevNotifSvc) require.cache[notifSvcPath] = prevNotifSvc; else delete require.cache[notifSvcPath];

  const runSql = async (sql, params = []) => {
    const s = String(sql).replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i.test(s)) return { rows: [] };

    // Optional token lookup in visibility helper
    if (/SELECT id, role, account_status FROM users WHERE firebase_uid = \$1/i.test(s)) {
      const uidNum = parseInt(String(params[0] || '').replace('token-user-', ''), 10);
      const u = USERS.find((x) => Number(x.id) === uidNum);
      return { rows: u ? [{ id: u.id, role: u.role, account_status: u.account_status }] : [] };
    }

    if (/SELECT 1 FROM user_blocks/i.test(s)) return { rows: [] };

    // Owner/viewer follow check
    if (/SELECT 1 FROM follows WHERE follower_id = \$1 AND following_id = \$2/i.test(s)) {
      const hit = FOLLOWS.some(
        (f) => Number(f.follower_id) === Number(params[0]) && Number(f.following_id) === Number(params[1])
      );
      return { rows: hit ? [{ 1: 1 }] : [] };
    }

    // Profile queries must count from follows, not stale u.followers_count / u.following_count
    if (/FROM users u WHERE u\.id = \$1/i.test(s) && /SELECT COUNT\(\*\) FROM follows/i.test(s)) {
      assert(!/u\.followers_count|u\.following_count/i.test(s), 'must compute counts from follows table');
      const u = USERS.find((x) => Number(x.id) === Number(params[0]));
      if (!u) return { rows: [] };
      return {
        rows: [
          {
            ...u,
            followers_count: countFollowers(u.id),
            following_count: countFollowing(u.id),
            total_respects: 0,
          },
        ],
      };
    }

    if (/FROM users u WHERE LOWER\(u\.username\) = LOWER\(\$1\)/i.test(s)) {
      assert(/SELECT COUNT\(\*\) FROM follows/i.test(s), 'username profile query must count from follows');
      assert(!/u\.followers_count|u\.following_count/i.test(s), 'must compute counts from follows table');
      const uname = String(params[0] || '').toLowerCase();
      const u = USERS.find((x) => x.username.toLowerCase() === uname);
      if (!u) return { rows: [] };
      return {
        rows: [
          {
            ...u,
            followers_count: countFollowers(u.id),
            following_count: countFollowing(u.id),
            total_respects: 0,
          },
        ],
      };
    }

    // getFollowCounts helper
    if (/SELECT \( SELECT COUNT\(\*\) FROM follows WHERE following_id = \$1 \) AS followers_count/i.test(s)) {
      const uid = Number(params[0]);
      return { rows: [{ followers_count: countFollowers(uid), following_count: countFollowing(uid) }] };
    }

    // Target lookup on follow/privacy
    if (/SELECT id, is_protected(?:, account_status)? FROM users WHERE id = \$1/i.test(s) ||
        /SELECT is_protected FROM users WHERE id = \$1/i.test(s)) {
      const u = USERS.find((x) => Number(x.id) === Number(params[0]));
      return { rows: u ? [{ ...u }] : [] };
    }

    // Follow requests queries
    if (/FROM follow_requests WHERE requester_id = \$1 AND target_id = \$2/i.test(s) && /in_cooldown/i.test(s)) {
      const r = FOLLOW_REQUESTS.find(
        (x) => Number(x.requester_id) === Number(params[0]) && Number(x.target_id) === Number(params[1])
      );
      return {
        rows: r ? [{ id: r.id, status: r.status, in_cooldown: false, cooldown_until: null }] : [],
      };
    }

    if (/SELECT 1 FROM follow_requests WHERE requester_id = \$1 AND target_id = \$2 AND status = 'pending'/i.test(s)) {
      const hit = FOLLOW_REQUESTS.some(
        (x) => Number(x.requester_id) === Number(params[0]) && Number(x.target_id) === Number(params[1]) && x.status === 'pending'
      );
      return { rows: hit ? [{ 1: 1 }] : [] };
    }

    if (/INSERT INTO follow_requests/i.test(s)) {
      const reqId = Number(params[0]);
      const tgtId = Number(params[1]);
      let existing = FOLLOW_REQUESTS.find((x) => x.requester_id === reqId && x.target_id === tgtId);
      if (existing) {
        return { rows: [] };
      }
      existing = { id: nextReqId++, requester_id: reqId, target_id: tgtId, status: 'pending', rejected_at: null };
      FOLLOW_REQUESTS.push(existing);
      return { rows: [{ id: existing.id }] };
    }

    if (/SELECT id, requester_id, target_id, status FROM follow_requests WHERE id = \$1 AND target_id = \$2/i.test(s)) {
      const r = FOLLOW_REQUESTS.find(
        (x) => Number(x.id) === Number(params[0]) && Number(x.target_id) === Number(params[1])
      );
      return { rows: r ? [{ ...r }] : [] };
    }

    if (/SELECT id, requester_id, target_id, status FROM follow_requests WHERE requester_id = \$1 AND target_id = \$2/i.test(s)) {
      const r = FOLLOW_REQUESTS.find(
        (x) => Number(x.requester_id) === Number(params[0]) && Number(x.target_id) === Number(params[1]) && x.status === 'pending'
      );
      return { rows: r ? [{ ...r }] : [] };
    }

    if (/UPDATE follow_requests SET status = 'accepted'/i.test(s)) {
      const r = FOLLOW_REQUESTS.find((x) => Number(x.id) === Number(params[0]));
      if (r) r.status = 'accepted';
      return { rows: r ? [{ ...r }] : [] };
    }

    // follows mutations
    if (/INSERT INTO follows/i.test(s)) {
      const followerId = Number(params[0]);
      const followingId = Number(params[1]);
      const exists = FOLLOWS.some((f) => f.follower_id === followerId && f.following_id === followingId);
      if (!exists) FOLLOWS.push({ follower_id: followerId, following_id: followingId, created_at: new Date() });
      return { rows: exists ? [] : [{ follower_id: followerId, following_id: followingId }] };
    }

    if (/DELETE FROM follows WHERE follower_id = \$1 AND following_id = \$2/i.test(s)) {
      const followerId = Number(params[0]);
      const followingId = Number(params[1]);
      const idx = FOLLOWS.findIndex((f) => f.follower_id === followerId && f.following_id === followingId);
      if (idx === -1) return { rows: [] };
      const [removed] = FOLLOWS.splice(idx, 1);
      return { rows: [{ follower_id: removed.follower_id }] };
    }

    if (/DELETE FROM follow_requests WHERE requester_id = \$1 AND target_id = \$2/i.test(s)) {
      const reqId = Number(params[0]);
      const tgtId = Number(params[1]);
      const before = FOLLOW_REQUESTS.length;
      FOLLOW_REQUESTS = FOLLOW_REQUESTS.filter((r) => !(Number(r.requester_id) === reqId && Number(r.target_id) === tgtId));
      return { rows: before !== FOLLOW_REQUESTS.length ? [{ id: 1 }] : [] };
    }

    throw new Error(`Unhandled SQL in test_profile_follow_counts: ${s}`);
  };

  const mockPool = {
    query: runSql,
    connect: async () => ({ query: runSql, release: () => {} }),
  };

  const app = express();
  app.use(express.json());
  app.use('/api/user', userFactory(mockPool));
  return { app, getState: () => ({ FOLLOWS, FOLLOW_REQUESTS }) };
}

function request(server, method, urlPath, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = http.request(
      { hostname: '127.0.0.1', port: server.address().port, path: urlPath, method, headers },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(raw) }));
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const { app } = loadUserRouterWithLiveCountsMock();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    // 1. Initial counts come from COUNT(*) on empty follows (not stale cached 999/888)
    const ownInit = await request(server, 'GET', '/api/user/profile', { token: 'user-1' });
    assert.strictEqual(ownInit.status, 200);
    assert.strictEqual(ownInit.json.user.followersCount, 0);
    assert.strictEqual(ownInit.json.user.followingCount, 0);

    const byUsernameInit = await request(server, 'GET', '/api/user/username/pub_owner');
    assert.strictEqual(byUsernameInit.json.user.followersCount, 0);

    // 2. Follow public account -> target followersCount=1, viewer followingCount=1
    const followPub = await request(server, 'POST', '/api/user/follow/1', { token: 'user-3' });
    assert.strictEqual(followPub.status, 200);
    assert.strictEqual(followPub.json.following, true);
    assert.strictEqual(followPub.json.followersCount, 1);

    const pubAfterFollow = await request(server, 'GET', '/api/user/1');
    assert.strictEqual(pubAfterFollow.json.user.followersCount, 1);
    const fanAfterFollow = await request(server, 'GET', '/api/user/profile', { token: 'user-3' });
    assert.strictEqual(fanAfterFollow.json.user.followingCount, 1);

    // 3. Unfollow public account -> both counts drop back to 0
    const unfollowPub = await request(server, 'DELETE', '/api/user/follow/1', { token: 'user-3' });
    assert.strictEqual(unfollowPub.status, 200);
    assert.strictEqual(unfollowPub.json.following, false);
    assert.strictEqual(unfollowPub.json.followersCount, 0);

    const pubAfterUnfollow = await request(server, 'GET', '/api/user/username/pub_owner');
    assert.strictEqual(pubAfterUnfollow.json.user.followersCount, 0);
    const fanAfterUnfollow = await request(server, 'GET', '/api/user/profile', { token: 'user-3' });
    assert.strictEqual(fanAfterUnfollow.json.user.followingCount, 0);

    // 4. Follow private account creates pending request (count stays 0); Approve increments count to 1
    const reqPriv = await request(server, 'POST', '/api/user/follow/2', { token: 'user-3' });
    assert.strictEqual(reqPriv.status, 200);
    assert.strictEqual(reqPriv.json.requestPending, true);
    assert.strictEqual(reqPriv.json.followersCount, 0);

    const approvePriv = await request(server, 'POST', `/api/user/follow-requests/${reqPriv.json.requestId}/approve`, {
      token: 'user-2',
    });
    assert.strictEqual(approvePriv.status, 200);
    assert.strictEqual(approvePriv.json.followersCount, 1);

    const privProfileAfterApprove = await request(server, 'GET', '/api/user/profile', { token: 'user-2' });
    assert.strictEqual(privProfileAfterApprove.json.user.followersCount, 1);
    const fanProfileAfterApprove = await request(server, 'GET', '/api/user/profile', { token: 'user-3' });
    assert.strictEqual(fanProfileAfterApprove.json.user.followingCount, 1);

    // 5. Remove follower -> count drops back to 0 on both owner and follower
    const remFollower = await request(server, 'DELETE', '/api/user/followers/3', { token: 'user-2' });
    assert.strictEqual(remFollower.status, 200);
    assert.strictEqual(remFollower.json.removed, true);
    assert.strictEqual(remFollower.json.followersCount, 0);

    const privAfterRemove = await request(server, 'GET', '/api/user/2');
    assert.strictEqual(privAfterRemove.json.user.followersCount, 0);
    const fanAfterRemove = await request(server, 'GET', '/api/user/profile', { token: 'user-3' });
    assert.strictEqual(fanAfterRemove.json.user.followingCount, 0);

    console.log('PASS | Live follow/unfollow/approve/remove-follower counts use COUNT(*) on follows');
  } finally {
    await new Promise((r) => server.close(r));
  }
})();

'use strict';

/**
 * Automated IDOR & Central Authorisation Matrix Test (D1)
 *
 * Verifies User A cannot read, mutate, or delete User B's resources across:
 *  - Posts (private post GET/PUT/DELETE -> 404, public post mutation -> 403/404)
 *  - Drafts (GET / POST update / DELETE -> 404)
 *  - Saved Searches (PATCH / DELETE -> 404)
 *  - Notifications (PUT read / DELETE -> 404)
 *  - Bookmark Collections (PUT / DELETE -> 404)
 *  - Profile Links (GET protected -> masked, PUT -> 403, DELETE -> 404)
 *  - Data Export Jobs (GET download -> 404)
 *  - Comments (PUT / DELETE / respect on private post -> 403/404)
 *  - DB-verified requireRole / requireRole.strict + cache invalidation on privacy flip
 */

const assert = require('assert');
const http = require('http');
const path = require('path');
const express = require('express');
const Module = require('module');

function request(server, method, reqPath, { token = null, body = null, headers = {} } = {}) {
  const port = server.address().port;
  return new Promise((resolve, reject) => {
    const hdrs = { ...headers };
    let payload = null;
    if (body != null) {
      payload = JSON.stringify(body);
      hdrs['Content-Type'] = 'application/json';
      hdrs['Content-Length'] = Buffer.byteLength(payload);
    }
    if (token) hdrs.Authorization = `Bearer ${token}`;

    const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method, headers: hdrs }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, json, body: data });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const authPath = path.resolve(__dirname, '../middleware/auth.js');
  const dbPath = path.resolve(__dirname, '../config/database.js');
  const prevAuth = require.cache[authPath];
  const prevDb = require.cache[dbPath];

  const USERS = {
    10: { id: 10, role: 'USER', account_status: 'ACTIVE', is_protected: false },
    20: { id: 20, role: 'USER', account_status: 'ACTIVE', is_protected: true },
    30: { id: 30, role: 'ADMIN', account_status: 'ACTIVE', is_protected: false },
    31: { id: 31, role: 'USER', account_status: 'ACTIVE', is_protected: false }, // demoted admin in DB
    32: { id: 32, role: 'ADMIN', account_status: 'SUSPENDED', is_protected: false },
  };

  const POSTS = {
    101: { id: 101, user_id: 20, creator_id: 20, is_deleted: false, is_private: true, moderation_status: 'approved', status: 'ready' },
    102: { id: 102, user_id: 20, creator_id: 20, is_deleted: false, is_private: false, moderation_status: 'approved', status: 'ready' },
  };

  const DRAFTS = { 201: { id: 201, user_id: 20, caption: 'Secret draft' } };
  const SAVED_SEARCHES = { 301: { id: 301, user_id: 20, label: 'Secret search' } };
  const NOTIFICATIONS = { 401: { id: 401, user_id: 20, read: false } };
  const COLLECTIONS = { 501: { id: 501, user_id: 20, name: 'Private collection' } };
  const LINKS = { 601: { id: 601, user_id: 20, title: 'Secret link', url: 'https://drandee.in', is_active: true } };
  const EXPORTS = { 'job-b-1': { id: 'job-b-1', user_id: 20, status: 'COMPLETED', file_url: '/tmp/no.json', expires_at: new Date(Date.now() + 60000).toISOString() } };
  const COMMENTS = {
    701: { id: 701, user_id: 20, post_id: 101, text: 'Private comment', post_owner_id: 20 },
    702: { id: 702, user_id: 20, post_id: 102, text: 'Public comment', post_owner_id: 20 },
  };

  const mockPool = {
    async connect() {
      return {
        query: (...args) => mockPool.query(...args),
        release() {},
      };
    },
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();

      if (s === 'begin' || s === 'commit' || s === 'rollback' || s.startsWith('savepoint') || s.startsWith('release savepoint') || s.startsWith('rollback to savepoint')) {
        return { rows: [], rowCount: 0 };
      }

      if (s.includes('select role, account_status from users where id = $1')) {
        const u = USERS[Number(params[0])];
        return u ? { rows: [{ role: u.role, account_status: u.account_status }] } : { rows: [] };
      }

      if (s.includes('select id, is_protected, account_status from users where id = $1')) {
        const u = USERS[Number(params[0])];
        return u ? { rows: [u] } : { rows: [] };
      }

      if (s.includes('select is_protected from users where id = $1')) {
        const u = USERS[Number(params[0])];
        return u ? { rows: [{ is_protected: u.is_protected }] } : { rows: [] };
      }

      if (s.includes('from user_blocks')) return { rows: [] };
      if (s.includes('from follows')) return { rows: [] };

      if (s.includes('from posts p') && s.includes('where p.id = $1')) {
        const p = POSTS[Number(params[0])];
        if (!p) return { rows: [] };
        const u = USERS[p.user_id];
        // For getPostById with visibility predicate, if post is private or user is protected and viewer !== 20 -> empty
        if (s.includes('p.is_private') && params.length >= 2) {
          const viewerId = params[1];
          if ((p.is_private || u.is_protected) && String(viewerId) !== String(p.user_id)) {
            return { rows: [] };
          }
        }
        return {
          rows: [{
            ...p,
            owner_id: p.user_id,
            target_user_id: u.id,
            is_protected: u.is_protected,
            account_status: u.account_status,
          }],
        };
      }

      if (s.startsWith('update posts set') && s.includes('where id = $')) {
        // Owner check in WHERE fails for User A (10) vs User B (20)
        return { rows: [], rowCount: 0 };
      }

      if (s.includes('from posts where id = $1')) {
        const p = POSTS[Number(params[0])];
        return p ? { rows: [p], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (s.includes('from drafts where id = $1 and user_id = $2')) {
        const d = DRAFTS[Number(params[0])];
        return d && Number(params[1]) === d.user_id ? { rows: [d] } : { rows: [] };
      }
      if (s.startsWith('update drafts set') && s.includes('where id = $9 and user_id = $10')) {
        const d = DRAFTS[Number(params[8])];
        return d && Number(params[9]) === d.user_id ? { rows: [d] } : { rows: [] };
      }
      if (s.startsWith('delete from drafts where id = $1 and user_id = $2')) {
        const d = DRAFTS[Number(params[0])];
        return d && Number(params[1]) === d.user_id ? { rows: [{ id: d.id }] } : { rows: [] };
      }

      if (s.startsWith('update saved_searches set label = $1 where id = $2 and user_id = $3')) {
        const item = SAVED_SEARCHES[Number(params[1])];
        return item && Number(params[2]) === item.user_id ? { rows: [item] } : { rows: [] };
      }
      if (s.startsWith('delete from saved_searches where id = $1 and user_id = $2')) {
        const item = SAVED_SEARCHES[Number(params[0])];
        return item && Number(params[1]) === item.user_id ? { rows: [{ id: item.id }] } : { rows: [] };
      }

      if (s.startsWith('update notifications set read = true where id = $1 and user_id = $2')) {
        const item = NOTIFICATIONS[Number(params[0])];
        return item && Number(params[1]) === item.user_id ? { rows: [{ id: item.id }] } : { rows: [] };
      }
      if (s.startsWith('delete from notifications where id = $1 and user_id = $2')) {
        const item = NOTIFICATIONS[Number(params[0])];
        return item && Number(params[1]) === item.user_id ? { rows: [{ id: item.id }] } : { rows: [] };
      }

      if (s.startsWith('update bookmark_collections') && s.includes('where id = $4 and user_id = $5')) {
        const item = COLLECTIONS[Number(params[3])];
        return item && Number(params[4]) === item.user_id ? { rows: [item] } : { rows: [] };
      }
      if (s.startsWith('delete from bookmark_collections where id = $1 and user_id = $2')) {
        const item = COLLECTIONS[Number(params[0])];
        return item && Number(params[1]) === item.user_id ? { rows: [{ id: item.id }] } : { rows: [] };
      }

      if (s.includes('from user_links where id = $1 and user_id = $2')) {
        const item = LINKS[Number(params[0])];
        return item && Number(params[1]) === item.user_id ? { rows: [item] } : { rows: [] };
      }
      if (s.startsWith('delete from user_links where id = $1 and user_id = $2')) {
        const item = LINKS[Number(params[0])];
        return item && Number(params[1]) === item.user_id ? { rows: [{ id: item.id }] } : { rows: [] };
      }
      if (s.includes('from user_links where user_id = $1')) {
        return { rows: Object.values(LINKS).filter((l) => l.user_id === Number(params[0])) };
      }

      if (s.includes('from data_export_jobs where id = $1')) {
        const job = EXPORTS[String(params[0])];
        return job ? { rows: [job] } : { rows: [] };
      }

      if (s.includes('from comments c left join posts p')) {
        const c = COMMENTS[Number(params[0])];
        return c ? { rows: [c] } : { rows: [] };
      }
      if (s.includes('select user_id, post_id from comments where id = $1')) {
        const c = COMMENTS[Number(params[0])];
        return c ? { rows: [{ user_id: c.user_id, post_id: c.post_id }] } : { rows: [] };
      }
      if (s.includes('select post_id from comments where id = $1')) {
        const c = COMMENTS[Number(params[0])];
        return c ? { rows: [{ post_id: c.post_id }] } : { rows: [] };
      }

      if (s.includes('from privacy_settings where user_id = $1')) {
        return { rows: [{ user_id: Number(params[0]), private_account: false }] };
      }
      if (s.startsWith('update privacy_settings set')) {
        return { rows: [{ user_id: Number(params[params.length - 1]), private_account: Boolean(params[0]) }] };
      }
      if (s.startsWith('update users set is_protected = $1')) {
        const u = USERS[Number(params[1])];
        if (u) u.is_protected = Boolean(params[0]);
        return { rows: [u], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
  };

  // Stub auth & db modules cleanly
  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    const hdr = String(req.headers.authorization || '');
    const m = hdr.match(/^Bearer user-(\d+)(?:-role-([a-zA-Z]+))?$/);
    if (!m) return res.status(401).json({ success: false, error: 'Authentication required' });
    req.auth = {
      userId: Number(m[1]),
      role: (m[2] || USERS[Number(m[1])]?.role || 'USER').toUpperCase(),
      accountStatus: 'ACTIVE',
    };
    next();
  };
  require.cache[authPath] = fakeAuth;

  const fakeDb = new Module(dbPath);
  fakeDb.filename = dbPath;
  fakeDb.loaded = true;
  fakeDb.exports = { pool: mockPool };
  require.cache[dbPath] = fakeDb;

  try {
    const routeModules = [
      '../routes/posts.js',
      '../routes/drafts.js',
      '../routes/search.js',
      '../routes/notifications.js',
      '../routes/bookmarks.js',
      '../routes/profile.js',
      '../routes/data.js',
      '../routes/engagement.js',
      '../routes/privacy.js',
      '../routes/admin.js',
      '../middleware/role.js',
    ];
    for (const rel of routeModules) {
      delete require.cache[path.resolve(__dirname, rel)];
    }

    const postsRouter = require('../routes/posts')(mockPool);
    const draftsRouter = require('../routes/drafts')(mockPool);
    const searchRouter = require('../routes/search')(mockPool);
    const notificationsRouter = require('../routes/notifications')(mockPool);
    const bookmarksRouter = require('../routes/bookmarks')(mockPool);
    const profileRouter = require('../routes/profile')(mockPool);
    const dataRouter = require('../routes/data');
    const engagementRouter = require('../routes/engagement')(mockPool);
    const privacyRouter = require('../routes/privacy');
    const adminRouter = require('../routes/admin')(mockPool);
    const requireRole = require('../middleware/role');
    const { TTLCache } = require('../utils/ttlCache');

    const app = express();
    app.set('db', mockPool);
    app.use(express.json());
    app.use('/api/posts', postsRouter);
    app.use('/api/drafts', draftsRouter);
    app.use('/api/search', searchRouter);
    app.use('/api/notifications', notificationsRouter);
    app.use('/api/bookmarks', bookmarksRouter);
    app.use('/api/profile', profileRouter);
    app.use('/api/data', dataRouter);
    app.use('/api/engagement', engagementRouter);
    app.use('/api/privacy', privacyRouter);
    app.use('/api/admin', adminRouter);
    app.get('/api/admin-strict-check', fakeAuth.exports, requireRole.strict('ADMIN'), (req, res) => {
      res.json({ ok: true, userId: req.auth.userId });
    });

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const userAToken = 'user-10';

      // 1. Private post of User B (id=101, user 20 protected)
      const rPrivGet = await request(server, 'GET', '/api/posts/101', { token: userAToken });
      assert.strictEqual(rPrivGet.status, 404, 'GET private post by non-owner must be 404');
      const rPrivPut = await request(server, 'PUT', '/api/posts/101/privacy', { token: userAToken, body: { hideRespectCount: true } });
      assert.strictEqual(rPrivPut.status, 404, 'PUT private post privacy by non-owner must be 404');
      const rPrivDel = await request(server, 'DELETE', '/api/posts/101', { token: userAToken });
      assert.strictEqual(rPrivDel.status, 404, 'DELETE private post by non-owner must be 404');

      // 2. Public post of User B (id=102, user 20 protected still hides via visibility or 403/404)
      const rPubPut = await request(server, 'PUT', '/api/posts/102/privacy', { token: userAToken, body: { hideRespectCount: true } });
      assert([403, 404].includes(rPubPut.status), `PUT post privacy by non-owner must be 403/404, got ${rPubPut.status}`);
      const rPubDel = await request(server, 'DELETE', '/api/posts/102', { token: userAToken });
      assert([403, 404].includes(rPubDel.status), `DELETE post by non-owner must be 403/404, got ${rPubDel.status}`);

      // 3. Drafts of User B (id=201)
      assert.strictEqual((await request(server, 'GET', '/api/drafts/201', { token: userAToken })).status, 404);
      assert.strictEqual((await request(server, 'POST', '/api/drafts', { token: userAToken, body: { draftId: 201, caption: 'hijack' } })).status, 404);
      assert.strictEqual((await request(server, 'DELETE', '/api/drafts/201', { token: userAToken })).status, 404);

      // 4. Saved searches of User B (id=301)
      assert.strictEqual((await request(server, 'PATCH', '/api/search/saved/301', { token: userAToken, body: { label: 'x' } })).status, 404);
      assert.strictEqual((await request(server, 'DELETE', '/api/search/saved/301', { token: userAToken })).status, 404);

      // 5. Notifications of User B (id=401)
      assert.strictEqual((await request(server, 'PUT', '/api/notifications/401/read', { token: userAToken })).status, 404);
      assert.strictEqual((await request(server, 'DELETE', '/api/notifications/401', { token: userAToken })).status, 404);

      // 6. Bookmark collections of User B (id=501)
      assert.strictEqual((await request(server, 'PUT', '/api/bookmarks/collections/501', { token: userAToken, body: { name: 'x' } })).status, 404);
      assert.strictEqual((await request(server, 'DELETE', '/api/bookmarks/collections/501', { token: userAToken })).status, 404);

      // 7. Profile links of protected User B (id=601)
      const rLinksGet = await request(server, 'GET', '/api/profile/links/20', { token: userAToken });
      assert.strictEqual(rLinksGet.status, 200);
      assert.strictEqual(rLinksGet.json.isProtected, true);
      assert.deepStrictEqual(rLinksGet.json.links, []);
      assert.strictEqual((await request(server, 'PUT', '/api/profile/links/601', { token: userAToken, body: { title: 'hijack' } })).status, 403);
      assert.strictEqual((await request(server, 'DELETE', '/api/profile/links/601', { token: userAToken })).status, 404);

      // 8. Data export job of User B (job-b-1) -> 404 (existence hidden)
      assert.strictEqual((await request(server, 'GET', '/api/data/export/job-b-1/download', { token: userAToken })).status, 404);

      // 9. Comments on User B's posts
      assert.strictEqual((await request(server, 'PUT', '/api/engagement/comments/701', { token: userAToken, body: { text: 'hijack' } })).status, 404);
      assert.strictEqual((await request(server, 'DELETE', '/api/engagement/comments/701', { token: userAToken })).status, 404);
      assert.strictEqual((await request(server, 'POST', '/api/engagement/comments/701/respect', { token: userAToken })).status, 404);
      assert.strictEqual((await request(server, 'PUT', '/api/engagement/comments/702', { token: userAToken, body: { text: 'hijack' } })).status, 404);

      // 10. DB-verified admin check (stale token claiming ADMIN vs DB demoted to USER / SUSPENDED)
      assert.strictEqual((await request(server, 'GET', '/api/admin-strict-check', { token: 'user-30' })).status, 200);
      assert.strictEqual((await request(server, 'GET', '/api/admin-strict-check', { token: 'user-31-role-ADMIN' })).status, 403, 'Demoted DB role must override token');
      assert.strictEqual((await request(server, 'GET', '/api/admin-strict-check', { token: 'user-32' })).status, 403, 'Suspended ADMIN must be rejected');
      assert.strictEqual((await request(server, 'GET', '/api/admin/dashboard?role=ADMIN', { token: userAToken, headers: { 'x-role': 'ADMIN' } })).status, 403);

      // 11. Privacy toggle must invalidate public TTL caches and sync is_protected
      const dummyCache = new TTLCache({ maxEntries: 10, defaultTtlMs: 60000 });
      dummyCache.set('public-feed-u10', { items: [1] });
      assert.strictEqual(dummyCache.size(), 1);
      const rPrivFlip = await request(server, 'PUT', '/api/privacy', {
        token: userAToken,
        body: { private_account: true },
      });
      assert.strictEqual(rPrivFlip.status, 200);
      assert.strictEqual(USERS[10].is_protected, true);
      assert.strictEqual(dummyCache.size(), 0, 'Toggling private_account must clear public caches');

      console.log('ALL IDOR MATRIX & CENTRAL AUTHORISATION TESTS PASSED ✅');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    if (prevAuth) require.cache[authPath] = prevAuth;
    else delete require.cache[authPath];
    if (prevDb) require.cache[dbPath] = prevDb;
    else delete require.cache[dbPath];
  }
  process.exit(0);
})().catch((err) => {
  console.error('IDOR MATRIX TEST FAILED:', err);
  process.exit(1);
});

'use strict';

const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');

const BACKEND_ROOT = path.resolve(__dirname, '..');

(async () => {
  const express = require('express');
  const dbPath = require.resolve(path.join(BACKEND_ROOT, 'config', 'database.js'));
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const homeRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'home.js'));

  const sqlCalls = [];
  const fakePool = {
    query: async (sql, params = []) => {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      sqlCalls.push({ sql: s, params });
      if (/SELECT id, city, state, country, interests FROM users WHERE id = \$1/i.test(s)) {
        return { rows: [{ id: 10, city: 'Chennai', state: 'Tamil Nadu', country: 'IN', interests: ['cinema'] }] };
      }
      if (/FROM follows WHERE follower_id = \$1/i.test(s)) {
        return { rows: [{ following_id: 21 }] };
      }
      if (/FROM posts p\s+(?:LEFT\s+)?JOIN users u/i.test(s)) {
        // Must not contain correlated scalar subqueries for city/state in local mode
        assert(!/SELECT city FROM users/i.test(s), 'local query must NOT run correlated SELECT city subqueries');
        assert(!/SELECT state FROM users/i.test(s), 'local query must NOT run correlated SELECT state subqueries');
        return {
          rows: [
            {
              id: 88,
              user_id: 21,
              type: 'image',
              content_type: 'image',
              caption: 'Chennai sunrise',
              image_url: 'https://ik.imagekit.io/drandee/c88.jpg',
              creator_username: 'chennai_cam',
              creator_display_name: 'Karthik',
              creator_avatar: 'https://ik.imagekit.io/drandee/k.jpg',
              is_protected: false,
              is_private: false,
              is_deleted: false,
              moderation_status: 'approved',
              account_status: 'ACTIVE',
              created_at: new Date(),
            },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const fakeDb = new Module(dbPath);
  fakeDb.filename = dbPath;
  fakeDb.loaded = true;
  fakeDb.exports = { pool: fakePool };

  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    req.auth = { userId: 10, role: 'user', accountStatus: 'ACTIVE' };
    next();
  };

  const prevDb = require.cache[dbPath];
  const prevAuth = require.cache[authPath];
  require.cache[dbPath] = fakeDb;
  require.cache[authPath] = fakeAuth;
  delete require.cache[homeRoutePath];

  const homeRouter = require(homeRoutePath);

  if (prevDb) require.cache[dbPath] = prevDb; else delete require.cache[dbPath];
  if (prevAuth) require.cache[authPath] = prevAuth; else delete require.cache[authPath];

  const app = express();
  app.use('/api/home', homeRouter);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const res = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${server.address().port}/api/home/feed?mode=local&limit=10&cursor=90`, (r) => {
        let raw = '';
        r.on('data', (c) => (raw += c));
        r.on('end', () => resolve({ status: r.statusCode, json: JSON.parse(raw) }));
      }).on('error', reject);
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.success, true);
    assert.strictEqual(res.json.data.items.length, 1);
    assert.strictEqual(res.json.data.items[0].id, 88);

    // Confirm narrowed user SELECT and cursor predicate used
    assert(!sqlCalls.some((c) => /SELECT \* FROM users/i.test(c.sql)), 'must not SELECT * FROM users');
    const postQuery = sqlCalls.find((c) => /FROM posts p\s+(?:LEFT\s+)?JOIN users u/i.test(c.sql));
    assert(postQuery && /p\.id < \$\d+/i.test(postQuery.sql), 'cursor pagination must filter p.id < $N');
    assert(postQuery.params.includes(90), 'cursor param 90 must be passed');
    console.log('PASS | GET /api/home/feed avoids SELECT *, removes correlated city/state subqueries, supports cursor pagination');
  } finally {
    await new Promise((r) => server.close(r));
  }
})();

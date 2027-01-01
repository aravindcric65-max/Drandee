'use strict';

/**
 * Phase C regression tests:
 *  - Concurrent signup/onboarding race ("Alice_Race" vs "alice_race") -> one 200, one 409
 *  - Reserved / invalid / consecutive-underscore usernames -> 400
 *  - GET /api/username/available?u=... responses + 20/min/IP rate limit -> 429
 */

const assert = require('assert');
const http = require('http');
const express = require('express');
const Module = require('module');
const path = require('path');

function request(server, method, reqPath, { token = null, body = null } = {}) {
  const port = server.address().port;
  return new Promise((resolve, reject) => {
    const headers = {};
    let payload = null;
    if (body != null) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (token) headers.Authorization = `Bearer ${token}`;

    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method, headers },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(data); } catch {}
          resolve({ status: res.statusCode, json, body: data });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const dbPath = path.resolve(__dirname, '../config/database.js');
  const authPath = path.resolve(__dirname, '../middleware/auth.js');
  const userRoutePath = path.resolve(__dirname, '../routes/user.js');
  const usernameRoutePath = path.resolve(__dirname, '../routes/username.js');

  const users = [
    { id: 1, name: 'U1', username: 'user_one_tmp', onboarding_completed: false, username_set: false, account_status: 'ACTIVE' },
    { id: 2, name: 'U2', username: 'user_two_tmp', onboarding_completed: false, username_set: false, account_status: 'ACTIVE' },
    { id: 3, name: 'U3', username: 'existing_hero', onboarding_completed: true, username_set: true, account_status: 'ACTIVE' },
  ];

  // Mock pool simulating atomic LOWER(username) unique constraint on UPDATE
  const fakePool = {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      const low = s.toLowerCase();

      if (low.startsWith('select username from users where id = $1')) {
        const u = users.find((x) => x.id === Number(params[0]));
        return { rows: u ? [{ username: u.username }] : [] };
      }

      if (low.startsWith('select id from users where lower(username) = $1 and id != $2')) {
        // Yield once to maximize race overlap between concurrent requests
        await new Promise((r) => setImmediate(r));
        const target = String(params[0] || '').toLowerCase();
        const selfId = Number(params[1]);
        const hits = users.filter((x) => x.username && x.username.toLowerCase() === target && x.id !== selfId);
        return { rows: hits.map((x) => ({ id: x.id })) };
      }

      if (low.startsWith('select id from users where lower(username) = $1')) {
        const target = String(params[0] || '').toLowerCase();
        const hits = users.filter((x) => x.username && x.username.toLowerCase() === target);
        return { rows: hits.map((x) => ({ id: x.id })) };
      }

      if (low.startsWith('update users set ')) {
        const uid = Number(params[params.length - 1]);
        const u = users.find((x) => x.id === uid);
        if (!u) return { rows: [], rowCount: 0 };
        if (/username\s*=\s*\$1/i.test(low)) {
          const nextName = String(params[0] || '').toLowerCase();
          const conflict = users.find((x) => x.id !== uid && x.username && x.username.toLowerCase() === nextName);
          if (conflict) {
            const err = new Error('duplicate key value violates unique constraint "users_username_lower_uniq"');
            err.code = '23505';
            throw err;
          }
          u.username = nextName;
          u.username_set = true;
        }
        return { rows: [u], rowCount: 1 };
      }

      if (low.startsWith('select * from users where id = $1')) {
        const u = users.find((x) => x.id === Number(params[0]));
        return { rows: u ? [u] : [] };
      }

      return { rows: [] };
    },
  };

  const fakeDbMod = new Module(dbPath);
  fakeDbMod.filename = dbPath;
  fakeDbMod.loaded = true;
  fakeDbMod.exports = { pool: fakePool };

  const fakeAuthMod = new Module(authPath);
  fakeAuthMod.filename = authPath;
  fakeAuthMod.loaded = true;
  fakeAuthMod.exports = (req, res, next) => {
    const authHdr = String(req.headers.authorization || '');
    const m = authHdr.match(/^Bearer user-(\d+)$/);
    if (!m) return res.status(401).json({ success: false, error: 'Unauthorized' });
    req.auth = { userId: Number(m[1]), role: 'USER', accountStatus: 'ACTIVE' };
    next();
  };

  const prevDb = require.cache[dbPath];
  const prevAuth = require.cache[authPath];
  require.cache[dbPath] = fakeDbMod;
  require.cache[authPath] = fakeAuthMod;
  delete require.cache[userRoutePath];
  delete require.cache[usernameRoutePath];

  const userRouter = require(userRoutePath)(fakePool);
  const usernameRouter = require(usernameRoutePath)(fakePool);

  if (prevDb) require.cache[dbPath] = prevDb; else delete require.cache[dbPath];
  if (prevAuth) require.cache[authPath] = prevAuth; else delete require.cache[authPath];

  const app = express();
  app.set('db', fakePool);
  app.use(express.json());
  app.use('/api/user', userRouter);
  app.use('/api/username', usernameRouter);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    // 1. Concurrent race: "Alice_Race" vs "alice_race"
    const [r1, r2] = await Promise.all([
      request(server, 'POST', '/api/user/onboarding', { token: 'user-1', body: { username: 'Alice_Race' } }),
      request(server, 'POST', '/api/user/onboarding', { token: 'user-2', body: { username: 'alice_race' } }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepStrictEqual(statuses, [200, 409], `Concurrent same-name race must give 200+409, got ${statuses}`);
    const takenCount = users.filter((u) => u.username && u.username.toLowerCase() === 'alice_race').length;
    assert.strictEqual(takenCount, 1);
    console.log('PASS 1: Concurrent case-insensitive race produces one 200 and one 409');

    // 2. Reserved and invalid rules
    for (const bad of ['admin', 'Admin', 'u', 'v', '__bad', 'bad_', 'a__b']) {
      const rBad = await request(server, 'POST', '/api/user/onboarding', { token: 'user-2', body: { username: bad } });
      assert.strictEqual(rBad.status, 400, `Expected 400 for "${bad}", got ${rBad.status}`);
    }
    console.log('PASS 2: Reserved & invalid separator usernames rejected with 400');

    // 3. Availability endpoint + rate limiting (20/min/IP)
    const rAvail = await request(server, 'GET', '/api/username/available?u=Fresh_Creator_1');
    assert.strictEqual(rAvail.status, 200);
    assert.strictEqual(rAvail.json.available, true);

    const rRes = await request(server, 'GET', '/api/username/available?u=Admin');
    assert.strictEqual(rRes.status, 200);
    assert.strictEqual(rRes.json.available, false);
    assert.strictEqual(rRes.json.reason, 'reserved');

    const rTaken = await request(server, 'GET', '/api/username/available?u=existing_hero');
    assert.strictEqual(rTaken.status, 200);
    assert.strictEqual(rTaken.json.available, false);
    assert.strictEqual(rTaken.json.reason, 'taken');

    const rInv = await request(server, 'GET', '/api/username/available?u=ab');
    assert.strictEqual(rInv.status, 200);
    assert.strictEqual(rInv.json.available, false);
    assert.strictEqual(rInv.json.reason, 'invalid');

    // Exhaust 20/min limiter (4 already used -> 16 more 200s, 21st -> 429)
    let hit429 = false;
    for (let i = 0; i < 20; i += 1) {
      const rr = await request(server, 'GET', `/api/username/available?u=rate_chk_${i}`);
      if (rr.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.strictEqual(hit429, true, 'Expected 429 after >20 req/min on /api/username/available');
    console.log('PASS 3: /api/username/available returns taken/reserved/invalid cleanly and rate-limits at 20/min/IP');

    console.log('\nALL PHASE C USERNAME UNIQUENESS TESTS PASSED ✅');
  } finally {
    await new Promise((r) => server.close(r));
  }
  process.exit(0);
})().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

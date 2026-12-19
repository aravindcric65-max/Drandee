'use strict';

const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');

const BACKEND_ROOT = path.resolve(__dirname, '..');

(async () => {
  const express = require('express');
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const userRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'user.js'));

  const userState = { id: 10, city: null, state: null };

  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    req.auth = { userId: 10, role: 'user', accountStatus: 'ACTIVE' };
    next();
  };

  const prevAuth = require.cache[authPath];
  require.cache[authPath] = fakeAuth;
  delete require.cache[userRoutePath];
  const userFactory = require(userRoutePath);
  if (prevAuth) require.cache[authPath] = prevAuth; else delete require.cache[authPath];

  const mockPool = {
    query: async (sql, params = []) => {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/UPDATE users SET city = \$1, state = \$2/i.test(s)) {
        assert(!/lat|lng|latitude|longitude|coords/i.test(s), 'must never persist precise coordinates');
        userState.city = params[0];
        userState.state = params[1];
        return { rows: [{ ...userState }] };
      }
      return { rows: [] };
    },
  };

  const app = express();
  app.use(express.json());
  app.use('/api/user', userFactory(mockPool));

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const callPut = (body) =>
    new Promise((resolve, reject) => {
      const payload = JSON.stringify(body);
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path: '/api/user/location',
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(raw) }));
        }
      );
      req.on('error', reject);
      req.write(payload);
      req.end();
    });

  try {
    const r1 = await callPut({ city: 'Chennai', state: 'Tamil Nadu', latitude: 13.0827, longitude: 80.2707 });
    assert.strictEqual(r1.status, 200);
    assert.deepStrictEqual(r1.json.location, { city: 'Chennai', state: 'Tamil Nadu' });
    assert.strictEqual(userState.city, 'Chennai');
    assert.strictEqual(userState.state, 'Tamil Nadu');

    const rClear = await callPut({ clearLocation: true });
    assert.strictEqual(rClear.status, 200);
    assert.deepStrictEqual(rClear.json.location, { city: '', state: '' });
    assert.strictEqual(userState.city, null);
    console.log('PASS | PUT /api/user/location stores only city/state and clears cleanly');
  } finally {
    await new Promise((r) => server.close(r));
  }
})();

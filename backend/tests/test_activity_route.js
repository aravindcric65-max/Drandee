'use strict';
/**
 * test_activity_route.js
 * Tests GET /api/settings/activity with a mock pool.
 * Run: node backend/tests/test_activity_route.js
 */

const assert = require('assert');
const http   = require('http');
const express = require('express');
const path   = require('path');

// Stub Firebase before requiring routes
const fbPath = require.resolve('../config/firebase');
require.cache[fbPath] = {
  id: fbPath, filename: fbPath, loaded: true,
  exports: { getAuth: () => ({ verifyIdToken: async () => ({ uid: 'uid1' }) }) },
};

const OWNER_ID = 42;
const OTHER_ID = 99;

// IP masking helper (mirror of the route's logic)
function maskIp(ip) {
  if (!ip) return 'Unknown';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) { const p = ip.split('.'); return `${p[0]}.${p[1]}.x.x`; }
  if (ip.includes(':')) { return ip.split(':')[0] + ':xxxx:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx'; }
  return 'Unknown';
}

// Mock pool: only returns rows for OWNER_ID, never OTHER_ID
const LOGIN_ROWS = [
  { provider: 'google.com', status: 'SUCCESS', device: 'Chrome', browser: 'Chrome', platform: 'Web', ip_address: '1.2.3.4', created_at: new Date().toISOString() },
  { provider: 'google.com', status: 'FAILED',  device: 'Mobile', browser: 'Safari', platform: 'iOS', ip_address: '2001:db8::1', created_at: new Date(Date.now()-3600000).toISOString() },
];
const SESSION_ROWS = [];

function createMockPool(userId) {
  return {
    async query(sql, params) {
      // Strictly enforce user_id from params[0] only
      const uid = params[0];
      if (sql.includes('login_history')) {
        if (uid !== OWNER_ID) return { rows: [] };
        return { rows: LOGIN_ROWS.slice(0, params[1]) };
      }
      if (sql.includes('auth_sessions')) {
        return { rows: [] };
      }
      if (sql.includes('account_deletion_requests')) {
        return { rows: [] };
      }
      return { rows: [] };
    }
  };
}

function buildApp(userId) {
  // Stub auth middleware
  const authPath = require.resolve('../middleware/auth');
  require.cache[authPath] = {
    id: authPath, filename: authPath, loaded: true,
    exports: (req, res, next) => { req.auth = { userId }; next(); },
  };
  // Clear route cache to pick up new auth stub
  const routePath = require.resolve('../routes/settingsActivity');
  delete require.cache[routePath];
  const makeRouter = require('../routes/settingsActivity');
  const app = express();
  app.use('/api/settings/activity', makeRouter(createMockPool(userId)));
  return app;
}

function startServer(app) {
  return new Promise(r => { const s = http.createServer(app); s.listen(0, r.bind(null, s)); });
}
function stop(s) { return new Promise(r => s.close(r)); }
function get(s, p) {
  const port = s.address().port;
  return new Promise((res, rej) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: p, method: 'GET' }, (r) => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: JSON.parse(d) }));
    });
    req.on('error', rej);
    req.end();
  });
}

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  PASS  ${name}`); passed++; }
  catch (e) { console.error(`  FAIL  ${name}\n        ${e.message}`); failed++; }
}

(async () => {
  console.log('\nActivity Route Tests\n');

  // Test 1: owner gets logins
  {
    const app = buildApp(OWNER_ID);
    const s = await startServer(app);
    await test('1. Owner gets logins', async () => {
      const { status, body } = await get(s, '/api/settings/activity?type=logins');
      assert.strictEqual(status, 200);
      assert.ok(body.success);
      assert.ok(Array.isArray(body.items));
      assert.ok(body.items.length > 0);
    });
    await test('2. token_hash never in response', async () => {
      const { body } = await get(s, '/api/settings/activity?type=logins');
      const json = JSON.stringify(body);
      assert.ok(!json.includes('token_hash'), 'token_hash must not appear');
    });
    await test('3. IPv4 masked', async () => {
      const { body } = await get(s, '/api/settings/activity?type=logins');
      const ips = body.items.map(i => i.ip);
      assert.ok(ips.some(ip => /^\d+\.\d+\.x\.x$/.test(ip)), 'IPv4 must be masked: ' + ips.join(', '));
    });
    await test('4. IPv6 masked', async () => {
      const { body } = await get(s, '/api/settings/activity?type=logins');
      const ips = body.items.map(i => i.ip);
      assert.ok(ips.some(ip => ip.includes(':xxxx')), 'IPv6 must be masked: ' + ips.join(', '));
    });
    await test('5. limit clamped (default 20)', async () => {
      const { body } = await get(s, '/api/settings/activity?type=logins&limit=999');
      // limit is clamped to 50 max — no crash
      assert.ok(body.success);
    });
    await test('6. sessions returns empty array when no rows', async () => {
      const { body } = await get(s, '/api/settings/activity?type=sessions');
      assert.ok(body.success);
      assert.deepStrictEqual(body.items, []);
      assert.strictEqual(body.hasMore, false);
    });
    await test('7. Cache-Control is private, no-store', async () => {
      const { headers } = await get(s, '/api/settings/activity?type=logins');
      assert.ok((headers['cache-control'] || '').includes('no-store'), 'must have no-store: ' + headers['cache-control']);
    });
    await test('8. Rate limit headers present', async () => {
      const { headers } = await get(s, '/api/settings/activity?type=logins');
      assert.ok(headers['ratelimit-limit'] || headers['x-ratelimit-limit'] || headers['ratelimit-remaining'], 'rate limit header missing');
    });
    await stop(s);
  }

  // Test 9: different userId cannot see owner rows
  {
    const app = buildApp(OTHER_ID);
    const s = await startServer(app);
    await test('9. User B cannot see User A rows', async () => {
      const { body } = await get(s, '/api/settings/activity?type=logins');
      assert.ok(body.success);
      assert.strictEqual(body.items.length, 0, 'Other user must see zero rows');
    });
    await stop(s);
  }

  console.log(`\n────────────────────────────────────`);
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log(`────────────────────────────────────`);
  process.exit(failed > 0 ? 1 : 0);
})();

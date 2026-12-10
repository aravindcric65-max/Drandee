'use strict';
/**
 * test_activity_app_integration.js
 *
 * Loads the real backend/app.js (same pattern as test_sitemap.js) and verifies:
 *  1. GET /api/settings/activity without a token returns 401 (not 404, not 500)
 *  2. The settingsActivityRoutes mount is ordered before settingsRoutes
 *     (the more-specific path in router precedes the generic one)
 *
 * Run: node backend/tests/test_activity_app_integration.js
 */

const assert = require('assert');
const http   = require('http');

const app = require('../app');

// Inject a minimal mock DB so app.js does not crash on queries
const mockDb = {
  async query(sql, params) {
    return { rows: [] };
  },
};
app.set('db', mockDb);

async function startServer(app, port = 0) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

async function stopServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function get(server, pathReq) {
  const port = server.address().port;
  return new Promise((resolve, reject) => {
    const opts = { hostname: '127.0.0.1', port, path: pathReq, method: 'GET' };
    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let body = {};
        try { body = JSON.parse(data); } catch (_) {}
        resolve({ status: res.statusCode, body });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err.message}`);
    failed++;
  }
}

(async () => {
  console.log('\nActivity App Integration Tests\n');

  const server = await startServer(app);

  await test('1. GET /api/settings/activity without token = 401 (not 404 or500)', async () => {
    const { status, body } = await get(server, '/api/settings/activity');
    assert.strictEqual(status, 401, `Got ${status} instead of 401; body: ${JSON.stringify(body)}`);
  });

  await test('2. GET /api/settings/activity?type=logins without token = 401', async () => {
    const { status } = await get(server, '/api/settings/activity?type=logins');
    assert.strictEqual(status, 401);
  });

  await test('3. /api/settings (without /activity) still returns non-500 (mount order ok)', async () => {
    const { status } = await get(server, '/api/settings/profile');
    // 401 because no auth token - that means settingsRoutes still reached
    assert.ok(status !== 500, `Got 500 for settings/profile`);
    assert.ok(status !== 404, `Got 404 for settings/profile - settingsRoutes is missing`);
  });

  await stopServer(server);

  console.log(`\n-----------------------------------\n  Results: ${passed} passed, ${failed} failed\n-----------------------------------`);

  try {
    const { pool } = require('../config/database');
    await pool.end();
  } catch (_) {}
  setImmediate(() => process.exit(failed > 0 ? 1 : 0));
})();

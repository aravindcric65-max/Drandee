'use strict';

/**
 * test_cron_endpoint.js
 *
 * Verifies:
 *   a. Missing or wrong x-cron-secret header returns 401 { error: 'Unauthorized' } (no jobs run).
 *   b. Correct x-cron-secret returns 200 { success: true, backfill, rollup } for GET and POST,
 *      invoking backfill before rollup with the configured pool.
 *   c. Unset CRON_SECRET env var returns 401 { error: 'Unauthorized' } even when header is provided.
 *   d. Job failures return 500 with error message without leaking secret.
 *
 * Run: node backend/tests/test_cron_endpoint.js
 */

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const Module = require('module');
const express = require('express');

const BACKEND_ROOT = path.resolve(__dirname, '..');

function loadCronApp({ backfillImpl, rollupImpl, pool }) {
  const backfillPath = require.resolve(path.join(BACKEND_ROOT, 'jobs', 'studioBackfill.js'));
  const rollupPath = require.resolve(path.join(BACKEND_ROOT, 'jobs', 'studioRollup.js'));
  const cronRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'cron.js'));

  const origBackfill = require.cache[backfillPath];
  const origRollup = require.cache[rollupPath];
  const origCron = require.cache[cronRoutePath];

  delete require.cache[cronRoutePath];

  const fakeBackfill = new Module(backfillPath);
  fakeBackfill.filename = backfillPath;
  fakeBackfill.loaded = true;
  fakeBackfill.exports = { runStudioBackfill: backfillImpl };
  require.cache[backfillPath] = fakeBackfill;

  const fakeRollup = new Module(rollupPath);
  fakeRollup.filename = rollupPath;
  fakeRollup.loaded = true;
  fakeRollup.exports = { runStudioRollup: rollupImpl };
  require.cache[rollupPath] = fakeRollup;

  const cronRouter = require(cronRoutePath);
  const app = express();
  app.set('db', pool);
  app.use('/api/cron', cronRouter);

  const restore = () => {
    if (origBackfill) require.cache[backfillPath] = origBackfill; else delete require.cache[backfillPath];
    if (origRollup) require.cache[rollupPath] = origRollup; else delete require.cache[rollupPath];
    if (origCron) require.cache[cronRoutePath] = origCron; else delete require.cache[cronRoutePath];
  };

  return { app, restore };
}

function sendReq(server, method, reqPath, headers = {}) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method, headers },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, json: JSON.parse(body), raw: body });
          } catch {
            resolve({ status: res.statusCode, json: null, raw: body });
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
  console.log('Cron Endpoint Tests');
  console.log('======================================\n');

  const cronSrc = fs.readFileSync(path.join(BACKEND_ROOT, 'routes', 'cron.js'), 'utf8');
  assert(cronSrc.includes('crypto.timingSafeEqual'), 'routes/cron.js must use crypto.timingSafeEqual');
  const appSrc = fs.readFileSync(path.join(BACKEND_ROOT, 'app.js'), 'utf8');
  assert(appSrc.includes("app.use('/api/cron', require('./routes/cron'));"), 'app.js must mount /api/cron');

  const calls = [];
  const fakePool = { tag: 'mock-pool' };
  let failNextRollup = false;

  const { app, restore } = loadCronApp({
    pool: fakePool,
    backfillImpl: async ({ pool }) => {
      assert.strictEqual(pool, fakePool);
      calls.push('backfill');
      return { postStatsRows: 10, creatorStatsRows: 7, errors: [] };
    },
    rollupImpl: async ({ pool }) => {
      assert.strictEqual(pool, fakePool);
      calls.push('rollup');
      if (failNextRollup) {
        throw new Error('simulated rollup error');
      }
      return { statDate: '2026-12-23', postStatsRows: 2, creatorStatsRows: 1, errors: [] };
    },
  });

  const origSecret = process.env.CRON_SECRET;
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    // c. CRON_SECRET unset -> 401 even if header sent
    delete process.env.CRON_SECRET;
    const resUnset = await sendReq(server, 'GET', '/api/cron/daily-task', { 'x-cron-secret': 'anything' });
    assert.strictEqual(resUnset.status, 401);
    assert.deepStrictEqual(resUnset.json, { error: 'Unauthorized' });
    assert.strictEqual(calls.length, 0);
    console.log('PASS 1: Unset CRON_SECRET returns 401 and does not run jobs.');

    // a. Missing & wrong secret -> 401
    process.env.CRON_SECRET = 'super-secret-token-12345';

    const resMissing = await sendReq(server, 'GET', '/api/cron/daily-task');
    assert.strictEqual(resMissing.status, 401);
    assert.deepStrictEqual(resMissing.json, { error: 'Unauthorized' });

    const resWrongSameLen = await sendReq(server, 'POST', '/api/cron/daily-task', {
      'x-cron-secret': 'super-secret-token-99999',
    });
    assert.strictEqual(resWrongSameLen.status, 401);
    assert.deepStrictEqual(resWrongSameLen.json, { error: 'Unauthorized' });

    const resWrongDiffLen = await sendReq(server, 'GET', '/api/cron/daily-task', {
      'x-cron-secret': 'short',
    });
    assert.strictEqual(resWrongDiffLen.status, 401);
    assert.strictEqual(calls.length, 0);
    console.log('PASS 2: Missing/wrong x-cron-secret (same length & different length) returns 401.');

    // b. Correct secret -> 200 on GET and POST, runs backfill then rollup
    const resGetOk = await sendReq(server, 'GET', '/api/cron/daily-task', {
      'x-cron-secret': 'super-secret-token-12345',
    });
    assert.strictEqual(resGetOk.status, 200);
    assert.strictEqual(resGetOk.json.success, true);
    assert.deepStrictEqual(resGetOk.json.backfill, { postStatsRows: 10, creatorStatsRows: 7, errors: [] });
    assert.deepStrictEqual(resGetOk.json.rollup, {
      statDate: '2026-12-23',
      postStatsRows: 2,
      creatorStatsRows: 1,
      errors: [],
    });
    assert.deepStrictEqual(calls, ['backfill', 'rollup']);

    const resPostOk = await sendReq(server, 'POST', '/api/cron/daily-task', {
      'x-cron-secret': 'super-secret-token-12345',
    });
    assert.strictEqual(resPostOk.status, 200);
    assert.strictEqual(resPostOk.json.success, true);
    assert.deepStrictEqual(calls, ['backfill', 'rollup', 'backfill', 'rollup']);
    console.log('PASS 3: Valid x-cron-secret returns 200 for GET and POST and runs backfill then rollup.');

    // d. Job error returns 500 without leaking secret
    failNextRollup = true;
    const origErr = console.error;
    console.error = () => {};
    try {
      const resFail = await sendReq(server, 'POST', '/api/cron/daily-task', {
        'x-cron-secret': 'super-secret-token-12345',
      });
      assert.strictEqual(resFail.status, 500);
      assert.strictEqual(resFail.json.error, 'simulated rollup error');
      assert(!resFail.raw.includes('super-secret-token-12345'));
    } finally {
      console.error = origErr;
      failNextRollup = false;
    }
    console.log('PASS 4: Job failure returns 500 with error message and never exposes secret.');

    console.log('\nALL CRON ENDPOINT TESTS PASSED.');
  } finally {
    if (origSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = origSecret;
    await new Promise((resolve) => server.close(resolve));
    restore();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

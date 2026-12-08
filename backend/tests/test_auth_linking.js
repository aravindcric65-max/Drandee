'use strict';
/**
 * test_auth_linking.js
 * Unit tests for the email-based account linking path in POST /firebase-login.
 * Uses in-process mocks — no live DB or Firebase credentials needed.
 *
 * Run: node backend/tests/test_auth_linking.js
 */

const assert = require('assert');

// ── Helpers ─────────────────────────────────────────────────────────────────

function makePool(rows = [], updateRows = []) {
  const queries = [];
  const client = {
    _queries: [],
    query: async (sql, params) => {
      client._queries.push({ sql: sql.trim().replace(/\s+/g, ' '), params });
      const s = sql.trim().toUpperCase();
      if (s.startsWith('BEGIN') || s.startsWith('ROLLBACK') || s.startsWith('COMMIT')) {
        return { rows: [] };
      }
      if (s.includes('FOR UPDATE')) return { rows };
      if (s.startsWith('UPDATE')) return { rows: updateRows };
      if (s.startsWith('INSERT')) return { rows: [] };
      return { rows: [] };
    },
    release: () => {},
  };
  return {
    _client: client,
    connect: async () => client,
    query: async (sql, params) => {
      queries.push({ sql: sql.trim().replace(/\s+/g, ' '), params });
      const s = sql.trim().toUpperCase();
      if (s.includes('WHERE FIREBASE_UID')) return { rows: [] }; // primary uid lookup: not found
      if (s.includes('LOGIN_HISTORY')) return { rows: [] };
      if (s.includes('LOWER(USERNAME)')) return { rows: [] }; // username uniqueness
      if (s.includes('INSERT INTO USERS')) return { rows: [{ id: 99, name: 'New', username: 'u_new', email: 'new@e.com', role: 'USER', bio: '', profile_pic: null, respects: 0, level: 1, tier: 'free', onboarding_completed: false, username_set: false, interests: null }] };
      return { rows: [] };
    },
    _queries: queries,
  };
}

function makeAuth(email_verified = true, uid = 'uid_google') {
  return {
    verifyIdToken: async () => ({ uid, email: 'user@example.com', name: 'User', picture: null, email_verified }),
  };
}

function makeReq(overrides = {}) {
  return {
    headers: { authorization: 'Bearer fake_token' },
    body: {},
    app: {
      get: (key) => key === 'db' ? overrides.pool : null,
    },
    ...overrides,
  };
}

function makeRes() {
  const res = { _status: 200, _body: null };
  res.status = (s) => { res._status = s; return res; };
  res.json = (b) => { res._body = b; return res; };
  return res;
}

// Dynamically re-require auth route with injected firebase mock
function loadRoute(authMock) {
  // Clear module cache so we can inject different auth mocks
  const path = require('path');
  const routePath = path.resolve(__dirname, '../routes/auth.js');
  delete require.cache[routePath];
  // Temporarily override firebase config require
  const configPath = path.resolve(__dirname, '../config/firebase.js');
  delete require.cache[configPath];
  require.cache[configPath] = {
    id: configPath,
    filename: configPath,
    loaded: true,
    exports: { getAuth: () => authMock },
  };
  const router = require(routePath);
  return router;
}

// Extract the route handler function
function getHandler(router) {
  // Find the POST /firebase-login handler in the router stack
  const layer = router.stack.find(l => l.route && l.route.path === '/firebase-login');
  if (!layer) throw new Error('Route not found');
  // The last handler in the stack is our async function (after loginLimiter)
  const handlers = layer.route.stack;
  return handlers[handlers.length - 1].handle;
}

// ── Test runner ──────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

// ── Shared user fixtures ─────────────────────────────────────────────────────

const unlinkedUser = {
  id: 1, name: 'Alice', username: 'alice', email: 'user@example.com',
  firebase_uid: null, account_status: 'ACTIVE', role: 'USER',
  bio: '', profile_pic: null, respects: 0, level: 1, tier: 'free',
  onboarding_completed: true, username_set: true, interests: null,
};

const linkedUser = { ...unlinkedUser, firebase_uid: 'uid_google' };
const suspendedUser = { ...unlinkedUser, account_status: 'SUSPENDED' };
const differentUidUser = { ...unlinkedUser, firebase_uid: 'uid_other' };

// ── Tests ────────────────────────────────────────────────────────────────────

console.log('\ntest_auth_linking.js — 5 cases\n');

(async () => {
  // Case 1: Verified email, unlinked account → links, LINKED logged
  await test('Case 1: verified email + unlinked account → 200, LINKED logged', async () => {
    const pool = makePool([unlinkedUser], [linkedUser]);
    const handler = getHandler(loadRoute(makeAuth(true)));
    const req = makeReq({ pool });
    const res = makeRes();
    await handler(req, res);
    assert.strictEqual(res._body?.success, true, 'response success must be true');
    // The LINKED status is passed as a query parameter, not embedded in the SQL text
    const hasLinkedInsert = pool._client._queries.some(
      q => q.sql.toUpperCase().includes('LOGIN_HISTORY') && Array.isArray(q.params) && q.params.includes('LINKED')
    );
    assert.ok(hasLinkedInsert, 'LINKED login_history entry must be inserted');
  });

  // Case 2: Unverified email → 403, no UPDATE
  await test('Case 2: unverified email → 403, no UPDATE', async () => {
    const pool = makePool([unlinkedUser], [linkedUser]);
    const handler = getHandler(loadRoute(makeAuth(false)));
    const req = makeReq({ pool });
    const res = makeRes();
    await handler(req, res);
    assert.strictEqual(res._status, 403, 'must return 403');
    assert.strictEqual(res._body?.code, 'EMAIL_NOT_VERIFIED');
    const clientQueries = pool._client._queries.map(q => q.sql.toUpperCase());
    const hasUpdate = clientQueries.some(s => s.startsWith('UPDATE'));
    assert.ok(!hasUpdate, 'UPDATE must not run on unverified email');
  });

  // Case 3: Email matches account with different firebase_uid → 409, no UPDATE
  await test('Case 3: different firebase_uid on existing account → 409, no UPDATE', async () => {
    const pool = makePool([differentUidUser], []);
    const handler = getHandler(loadRoute(makeAuth(true)));
    const req = makeReq({ pool });
    const res = makeRes();
    await handler(req, res);
    assert.strictEqual(res._status, 409, 'must return 409');
    assert.strictEqual(res._body?.code, 'EMAIL_ALREADY_LINKED');
    const clientQueries = pool._client._queries.map(q => q.sql.toUpperCase());
    const hasUpdate = clientQueries.some(s => s.startsWith('UPDATE'));
    assert.ok(!hasUpdate, 'UPDATE must not run when uid conflicts');
  });

  // Case 4: Second concurrent link attempt → idempotent (UPDATE returns 0 rows) → 409
  await test('Case 4: concurrent second link → UPDATE returns 0 rows → 409', async () => {
    // Simulate: row exists but UPDATE WHERE firebase_uid IS NULL returns 0 rows
    // (the first concurrent request already claimed it)
    const pool = makePool([unlinkedUser], []); // updateRows empty = 0 rows updated
    const handler = getHandler(loadRoute(makeAuth(true)));
    const req = makeReq({ pool });
    const res = makeRes();
    await handler(req, res);
    // With 0 rows from UPDATE, the route should return 409
    assert.strictEqual(res._status, 409, 'must return 409 when UPDATE returns 0 rows');
    assert.strictEqual(res._body?.code, 'EMAIL_ALREADY_LINKED');
  });

  // Case 5: Suspended account → 403, no UPDATE
  await test('Case 5: suspended account → 403, no UPDATE', async () => {
    const pool = makePool([suspendedUser], []);
    const handler = getHandler(loadRoute(makeAuth(true)));
    const req = makeReq({ pool });
    const res = makeRes();
    await handler(req, res);
    assert.strictEqual(res._status, 403, 'must return 403 for suspended account');
    assert.strictEqual(res._body?.code, 'ACCOUNT_NOT_ACTIVE');
    const clientQueries = pool._client._queries.map(q => q.sql.toUpperCase());
    const hasUpdate = clientQueries.some(s => s.startsWith('UPDATE'));
    assert.ok(!hasUpdate, 'UPDATE must not run for suspended account');
  });

  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
})();

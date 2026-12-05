/**
 * test_public_profile_privacy.js
 *
 * Verifies that public profile endpoints do not leak owner-only fields
 * (email, phone, gender, birthday, internal analytics) to non-owners,
 * while the owner still receives their own full profile.
 *
 * Run: node backend/tests/test_public_profile_privacy.js
 */
'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const path = require('path');

// ── Stub Firebase BEFORE requiring routes/user (which requires config/firebase) ──
const firebasePath = require.resolve('../config/firebase');
const TEST_UID = 'test-uid-privacy-1';
require.cache[firebasePath] = {
  id: firebasePath,
  filename: firebasePath,
  loaded: true,
  exports: {
    getAuth: () => ({
      verifyIdToken: async (token) => {
        if (token === 'valid-owner-token') return { uid: TEST_UID };
        throw new Error('invalid token');
      },
    }),
  },
};

const OWNER_ID = 25;

// A full user row as SELECT u.* would return it
const FULL_ROW = {
  id: OWNER_ID,
  name: 'Alice Example',
  username: 'alice',
  email: 'alice-secret@example.com',
  phone: '+911111111111',
  gender: 'female',
  birthday: '1998-04-01',
  bio: 'creator',
  profile_pic: null,
  niche: null,
  city: 'Tenkasi',
  state: 'TN',
  country: 'IN',
  role: 'USER',
  is_protected: false,
  is_verified: false,
  current_badge: null,
  joined_since: new Date('2026-11-01'),
  star_friends: null,
  identity_level: 'Emerging',
  profile_theme: 'default',
  tier: 'free',
  featured_posts: null,
  custom_badges: null,
  followers_count: 3,
  following_count: 2,
  total_respects: 5,
  current_streak: 4,
  avg_dopamine_score: 7.2,
  current_velocity_score: 1.23,
  peak_velocity_24h: 2.5,
  avg_velocity_7d: 1.1,
  total_watch_time: 999,
  onboarding_completed: true,
  username_set: true,
  interests: null,
  account_status: 'ACTIVE',
  firebase_uid: TEST_UID,
};

// Mock pool routes queries by inspecting SQL text
function createMockPool() {
  return {
    async query(sql, params) {
      if (sql.includes('FROM users WHERE firebase_uid')) {
        return { rows: [{ id: OWNER_ID }] };
      }
      if (sql.includes('user_blocks')) {
        return { rows: [] };
      }
      if (sql.includes('LOWER(u.username)')) {
        return { rows: params[0] === 'alice' ? [FULL_ROW] : [] };
      }
      if (sql.includes('WHERE u.id = $1')) {
        return { rows: [FULL_ROW] };
      }
      return { rows: [] };
    },
  };
}

function startServer(app) {
  return new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, () => resolve(s));
  });
}
function stop(s) { return new Promise((r) => s.close(r)); }
function get(s, p, token) {
  const port = s.address().port;
  return new Promise((resolve, reject) => {
    const opts = { hostname: '127.0.0.1', port, path: p, method: 'GET' };
    if (token) opts.headers = { authorization: `Bearer ${token}` };
    const req = http.request(opts, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject);
    req.end();
  });
}

const OWNER_ONLY = ['email', 'phone', 'gender', 'birthday',
  'avgDopamineScore', 'currentVelocityScore', 'peakVelocity24h',
  'avgVelocity7d', 'currentStreak', 'totalWatchTime'];
const PUBLIC_MUST = ['id', 'name', 'username', 'bio', 'city',
  'identityLevel', 'followersCount', 'followingCount', 'totalRespects'];

(async () => {
  let passed = 0, failed = 0;
  const test = async (name, fn) => {
    try { await fn(); console.log(`  PASS  ${name}`); passed++; }
    catch (e) { console.error(`  FAIL  ${name}\n        ${e.message}`); failed++; }
  };

  const userRoutes = require('../routes/user');
  const router = userRoutes(createMockPool(), null);
  const app = express();
  app.use('/api/user', router);
  const server = await startServer(app);

  await test('1. Anonymous /username/:username — no owner-only fields', async () => {
    const { status, body } = await get(server, '/api/user/username/alice', null);
    assert.strictEqual(status, 200);
    const data = JSON.parse(body);
    assert.ok(data.success && data.user, 'response must contain user');
    for (const f of OWNER_ONLY) {
      assert.ok(!(f in data.user), `LEAK: "${f}" present in anonymous response`);
    }
  });

  await test('2. Anonymous /username/:username — public fields present', async () => {
    const { body } = await get(server, '/api/user/username/alice', null);
    const u = JSON.parse(body).user;
    for (const f of PUBLIC_MUST) {
      assert.ok(f in u, `MISSING public field "${f}"`);
    }
  });

  await test('3. Owner (valid token) /username/:username — keeps own email/phone', async () => {
    const { status, body } = await get(server, '/api/user/username/alice', 'valid-owner-token');
    assert.strictEqual(status, 200);
    const u = JSON.parse(body).user;
    assert.strictEqual(u.email, 'alice-secret@example.com');
    assert.strictEqual(u.phone, '+911111111111');
  });

  await test('4. Anonymous /:id — no owner-only fields', async () => {
    const { status, body } = await get(server, `/api/user/${OWNER_ID}`, null);
    assert.strictEqual(status, 200);
    const u = JSON.parse(body).user;
    for (const f of OWNER_ONLY) {
      assert.ok(!(f in u), `LEAK: "${f}" present in anonymous /:id response`);
    }
  });

  await test('5. Owner (valid token) /:id — keeps own email/phone', async () => {
    const { body } = await get(server, `/api/user/${OWNER_ID}`, 'valid-owner-token');
    const u = JSON.parse(body).user;
    assert.strictEqual(u.email, 'alice-secret@example.com');
    assert.strictEqual(u.phone, '+911111111111');
  });

  await test('6. Sanitizer unit: non-owner strips, owner no-op', () => {
    const full = { id: 1, email: 'x@y.z', phone: '1', name: 'N', followersCount: 0 };
    const anon = router.sanitizePublicUser(full, false);
    assert.ok(!('email' in anon) && !('phone' in anon) && anon.name === 'N');
    const own = router.sanitizePublicUser(full, true);
    assert.strictEqual(own.email, 'x@y.z');
  });

  await stop(server);

  console.log('\n────────────────────────────────────');
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log('────────────────────────────────────');
  process.exit(failed > 0 ? 1 : 0);
})();

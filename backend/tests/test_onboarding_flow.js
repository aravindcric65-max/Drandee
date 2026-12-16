'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const FRONTEND_RULES_PATH = path.resolve(BACKEND_ROOT, '..', 'frontend', 'src', 'utils', 'usernameRules.js');
const backendRules = require(path.join(BACKEND_ROOT, 'utils', 'usernameRules'));

function loadRoutesWithMocks({ usersSeed = [], simulate23505 = false }) {
  const express = require('express');
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const ratePath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'rateLimiters.js'));

  const USERS = usersSeed.map((u) => ({ ...u }));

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
  fakeRate.exports = {
    usernameCheckLimiter: passLimiter,
    followRequestLimiter: passLimiter,
  };

  const prevAuth = require.cache[authPath];
  const prevRate = require.cache[ratePath];
  require.cache[authPath] = fakeAuth;
  require.cache[ratePath] = fakeRate;

  const userRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'user.js'));
  const settingsRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'settings.js'));
  delete require.cache[userRoutePath];
  delete require.cache[settingsRoutePath];

  const userRouterFactory = require(userRoutePath);
  const settingsRouterFactory = require(settingsRoutePath);

  if (prevAuth) require.cache[authPath] = prevAuth; else delete require.cache[authPath];
  if (prevRate) require.cache[ratePath] = prevRate; else delete require.cache[ratePath];

  let next23505 = simulate23505;
  const runSql = async (sql, params = []) => {
    const s = String(sql).replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i.test(s)) return { rows: [] };

    if (/SELECT LOWER\(username\) AS uname FROM users WHERE LOWER\(username\) = ANY\(\$1::text\[\]\)/i.test(s)) {
      const list = new Set((params[0] || []).map((x) => String(x).toLowerCase()));
      const rows = USERS.filter((u) => list.has(String(u.username || '').toLowerCase())).map((u) => ({
        uname: String(u.username).toLowerCase(),
      }));
      return { rows };
    }

    if (/SELECT id FROM users WHERE LOWER\(username\) = \$1 AND id != \$2/i.test(s)) {
      const uname = String(params[0] || '').toLowerCase();
      const uid = Number(params[1]);
      const rows = USERS.filter((u) => String(u.username || '').toLowerCase() === uname && Number(u.id) !== uid);
      return { rows: rows.map((u) => ({ id: u.id })) };
    }

    if (/SELECT username FROM users WHERE id = \$1/i.test(s)) {
      const u = USERS.find((x) => Number(x.id) === Number(params[0]));
      return { rows: u ? [{ username: u.username }] : [] };
    }

    if (/SELECT id, name, username, email, profile_pic, bio, city, is_protected, is_verified, created_at FROM users WHERE id = \$1/i.test(s)) {
      const u = USERS.find((x) => Number(x.id) === Number(params[0]));
      return { rows: u ? [{ ...u }] : [] };
    }

    if (/SELECT \* FROM users WHERE id = \$1/i.test(s)) {
      const u = USERS.find((x) => Number(x.id) === Number(params[0]));
      return { rows: u ? [{ ...u }] : [] };
    }

    if (/^UPDATE users SET /i.test(s)) {
      if (next23505 && /username =/i.test(s)) {
        next23505 = false;
        const err = new Error('duplicate key value violates unique constraint');
        err.code = '23505';
        throw err;
      }

      // PUT /settings/profile update
      if (/username_set = CASE WHEN/i.test(s)) {
        const [cName, cUser, cBio, cPic, cCity, cBday, cNiche, uId, uFlag] = params;
        const target = USERS.find((x) => Number(x.id) === Number(uId));
        if (!target) return { rows: [] };
        if (cName !== undefined) target.name = cName;
        if (cUser !== undefined) target.username = cUser;
        if (uFlag) target.username_set = true;
        if (cBio !== undefined) target.bio = cBio;
        if (cPic !== undefined) target.profile_pic = cPic;
        if (cCity !== undefined) target.city = cCity;
        if (cBday !== undefined) target.birthday = cBday;
        if (cNiche !== undefined) target.niche = cNiche;
        return { rows: [{ ...target }] };
      }

      // PUT /settings/username update
      if (/SET username = \$1, username_set = true/i.test(s)) {
        const [newU, uId] = params;
        const target = USERS.find((x) => Number(x.id) === Number(uId));
        if (!target) return { rows: [] };
        target.username = newU;
        target.username_set = true;
        return { rows: [{ ...target }] };
      }

      const uid = Number(params[params.length - 1]);
      const user = USERS.find((x) => Number(x.id) === uid);
      if (!user) return { rows: [] };

      if (/is_protected =/i.test(s)) return { rows: [{ ...user }] };

      // Onboarding partial update
      if (/FROM users/i.test(s) === false && !/RETURNING/i.test(s)) {
        const setClause = s.replace(/^UPDATE users SET\s+/i, '').replace(/\s+WHERE id = \$\d+$/i, '');
        const assigns = setClause.split(',').map((p) => p.trim());
        for (const a of assigns) {
          const m = a.match(/^([a-z_]+)\s*=\s*\$(\d+)(?:::jsonb)?$/i);
          if (m) {
            const col = m[1];
            const val = params[Number(m[2]) - 1];
            user[col] = col === 'interests' ? JSON.parse(val) : val;
          } else if (/^username_set\s*=\s*true$/i.test(a)) {
            user.username_set = true;
          } else if (/^onboarding_completed\s*=\s*true$/i.test(a)) {
            user.onboarding_completed = true;
          }
        }
        return { rows: [] };
      }
    }

    return { rows: [] };
  };

  const mockPool = {
    query: runSql,
    connect: async () => ({ query: runSql, release: () => {} }),
  };

  const app = express();
  app.use(express.json());
  app.use('/api/user', userRouterFactory(mockPool));
  app.use('/api/settings', settingsRouterFactory(mockPool));
  return { app, USERS };
}

function request(server, method, urlPath, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: urlPath,
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(raw); } catch (_) {}
          resolve({ status: res.statusCode, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const results = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push({ status: 'PASS', name });
    } catch (err) {
      results.push({ status: 'FAIL', name, detail: err.message });
    }
  };

  await check('1. Shared usernameRules parity between backend and frontend modules', async () => {
    const feSrc = fs.readFileSync(FRONTEND_RULES_PATH, 'utf8');
    // Verify frontend module defines matching constants & all reserved words from backend
    assert(feSrc.includes('USERNAME_MIN = 3'));
    assert(feSrc.includes('USERNAME_MAX = 20'));
    assert(feSrc.includes('/^[a-z0-9_]+$/'));
    for (const rw of backendRules.RESERVED_USERNAMES) {
      assert(feSrc.includes(`'${rw}'`), `Frontend missing reserved word: ${rw}`);
    }
    assert.strictEqual(backendRules.validateUsername('admin').reason, 'reserved');
    assert.strictEqual(backendRules.validateUsername('Drandee').reason, 'reserved');
    assert.strictEqual(backendRules.validateUsername('support').reason, 'reserved');
    assert.strictEqual(backendRules.validateUsername('settings').reason, 'reserved');
    assert.strictEqual(backendRules.validateUsername('api').reason, 'reserved');
    assert.strictEqual(backendRules.validateUsername('ab').reason, 'length');
    assert.strictEqual(backendRules.validateUsername('a'.repeat(21)).reason, 'length');
    assert.strictEqual(backendRules.validateUsername('john.doe').reason, 'invalid_chars');
    assert.deepStrictEqual(backendRules.validateUsername('  Valid_User_9  '), {
      valid: true,
      reason: null,
      error: null,
      normalized: 'valid_user_9',
    });
  });

  const { app } = loadRoutesWithMocks({
    usersSeed: [
      { id: 1, name: 'User', username: 'user_abc123', email: 'new@example.com', onboarding_completed: false, username_set: false, interests: [] },
      { id: 2, name: 'Existing Hero', username: 'Hero_One', email: 'hero@example.com', onboarding_completed: true, username_set: true },
      { id: 3, name: 'Legacy Dotted', username: 'john.doe', email: 'john@example.com', onboarding_completed: true, username_set: true, bio: 'Old bio' },
      { id: 4, name: 'Biz User', username: 'businessapp858_oaihyp', email: 'biz@example.com', onboarding_completed: false, username_set: false, interests: [] },
      { id: 5, name: 'Upper User', username: 'LegacyUpper_2025', email: 'up@example.com', onboarding_completed: false, username_set: false, interests: [] },
    ],
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    await check('2. GET /api/user/check-username validates reserved, taken (case-insensitive), and returns up to 3 suggestions', async () => {
      const rAvail = await request(server, 'GET', '/api/user/check-username?username=Fresh_Voice', { token: 'user-1' });
      assert.strictEqual(rAvail.status, 200);
      assert.strictEqual(rAvail.json.available, true);
      assert.deepStrictEqual(rAvail.json.suggestions, []);

      // Taken case-insensitively ('hero_one' matches 'Hero_One')
      const rTaken = await request(server, 'GET', '/api/user/check-username?username=hero_one', { token: 'user-1' });
      assert.strictEqual(rTaken.status, 200);
      assert.strictEqual(rTaken.json.available, false);
      assert.strictEqual(rTaken.json.reason, 'taken');
      assert(Array.isArray(rTaken.json.suggestions));
      assert(rTaken.json.suggestions.length >= 1 && rTaken.json.suggestions.length <= 3);
      assert(rTaken.json.suggestions.every((s) => backendRules.validateUsername(s).valid));

      // Reserved word
      const rRes = await request(server, 'GET', '/api/user/check-username?username=drandee', { token: 'user-1' });
      assert.strictEqual(rRes.status, 200);
      assert.strictEqual(rRes.json.available, false);
      assert.strictEqual(rRes.json.reason, 'reserved');
      assert(rRes.json.suggestions.length >= 1 && rRes.json.suggestions.length <= 3);

      // Invalid chars
      const rBad = await request(server, 'GET', '/api/user/check-username?username=bad.name', { token: 'user-1' });
      assert.strictEqual(rBad.status, 200);
      assert.strictEqual(rBad.json.available, false);
      assert.strictEqual(rBad.json.reason, 'invalid_chars');
    });

    await check('3. POST /api/user/onboarding partial saves never set onboarding_completed=true until complete:true', async () => {
      // Step 1: username save
      const r1 = await request(server, 'POST', '/api/user/onboarding', { token: 'user-1', body: { username: 'creator_one' } });
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.json.user.username, 'creator_one');
      assert.strictEqual(r1.json.user.usernameSet, true);
      assert.strictEqual(r1.json.user.onboardingCompleted, false);

      // Step 2: name, bio, profilePic save
      const r2 = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-1',
        body: { name: 'Aarav', bio: 'Indie filmmaker', profilePic: 'https://ik.imagekit.io/drandee/a.jpg' },
      });
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r2.json.user.name, 'Aarav');
      assert.strictEqual(r2.json.user.bio, 'Indie filmmaker');
      assert.strictEqual(r2.json.user.onboardingCompleted, false);

      // Step 3: interests save MUST NOT mark onboardingCompleted=true
      const r3 = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-1',
        body: { interests: ['music', 'photography', 'travel'] },
      });
      assert.strictEqual(r3.status, 200);
      assert.deepStrictEqual(r3.json.user.interests, ['music', 'photography', 'travel']);
      assert.strictEqual(r3.json.user.onboardingCompleted, false);

      // Step 4: complete:true marks onboardingCompleted=true
      const r4 = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-1',
        body: { complete: true },
      });
      assert.strictEqual(r4.status, 200);
      assert.strictEqual(r4.json.user.onboardingCompleted, true);
    });

    await check('4. Existing dotted handles stay valid when kept, while new username changes enforce rules', async () => {
      // Legacy user editing bio while sending same dotted username 'john.doe' succeeds
      const rKeep = await request(server, 'PUT', '/api/settings/profile', {
        token: 'user-3',
        body: { name: 'John Doe', username: 'john.doe', bio: 'Updated bio' },
      });
      assert.strictEqual(rKeep.status, 200);
      assert.strictEqual(rKeep.json.profile.username, 'john.doe');

      // Changing to invalid dotted handle fails 400
      const rDotNew = await request(server, 'PUT', '/api/settings/username', {
        token: 'user-3',
        body: { username: 'new.dot' },
      });
      assert.strictEqual(rDotNew.status, 400);

      // Changing to reserved word fails 400
      const rResNew = await request(server, 'PUT', '/api/settings/username', {
        token: 'user-3',
        body: { username: 'admin' },
      });
      assert.strictEqual(rResNew.status, 400);

      // Case-insensitive collision fails 409
      const rCol = await request(server, 'PUT', '/api/settings/username', {
        token: 'user-3',
        body: { username: 'hero_one' },
      });
      assert.strictEqual(rCol.status, 409);
    });

    await check('5. Unchanged legacy handles (21-char, uppercase, dotted) pass check-username & onboarding; changes enforce 400/409', async () => {
      // Unauthenticated caller still blocked with 401
      const rUnauth = await request(server, 'GET', '/api/user/check-username?username=businessapp858_oaihyp');
      assert.strictEqual(rUnauth.status, 401);

      // Own legacy 21-char handle in check-username returns { available: true, reason: 'current', suggestions: [] }
      const rChk21 = await request(server, 'GET', '/api/user/check-username?username=businessapp858_oaihyp', { token: 'user-4' });
      assert.strictEqual(rChk21.status, 200);
      assert.deepStrictEqual(rChk21.json, { available: true, reason: 'current', suggestions: [] });

      // Own uppercase handle (case-insensitive) in check-username
      const rChkUp = await request(server, 'GET', '/api/user/check-username?username=legacyupper_2025', { token: 'user-5' });
      assert.strictEqual(rChkUp.status, 200);
      assert.deepStrictEqual(rChkUp.json, { available: true, reason: 'current', suggestions: [] });

      // Own dotted handle (case-insensitive) in check-username
      const rChkDot = await request(server, 'GET', '/api/user/check-username?username=John.Doe', { token: 'user-3' });
      assert.strictEqual(rChkDot.status, 200);
      assert.deepStrictEqual(rChkDot.json, { available: true, reason: 'current', suggestions: [] });

      // Another user still sees reserved/taken/invalid_chars for other values
      const rOtherTaken = await request(server, 'GET', '/api/user/check-username?username=businessapp858_oaihyp', { token: 'user-1' });
      assert.strictEqual(rOtherTaken.json.available, false);
      assert.strictEqual(rOtherTaken.json.reason, 'length');

      // POST /api/user/onboarding with unchanged 21-char legacy handle succeeds without modifying handle
      const rOnb21 = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-4',
        body: { username: 'businessapp858_oaihyp', bio: 'Kept 21' },
      });
      assert.strictEqual(rOnb21.status, 200);
      assert.strictEqual(rOnb21.json.user.username, 'businessapp858_oaihyp');
      assert.strictEqual(rOnb21.json.user.usernameSet, false);
      assert.strictEqual(rOnb21.json.user.bio, 'Kept 21');

      // POST /api/user/onboarding with unchanged uppercase handle succeeds without modifying casing
      const rOnbUp = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-5',
        body: { username: '  legacyupper_2025  ', complete: true },
      });
      assert.strictEqual(rOnbUp.status, 200);
      assert.strictEqual(rOnbUp.json.user.username, 'LegacyUpper_2025');
      assert.strictEqual(rOnbUp.json.user.onboardingCompleted, true);

      // POST /api/user/onboarding with unchanged dotted handle succeeds
      const rOnbDot = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-3',
        body: { username: 'John.Doe', name: 'Johnny' },
      });
      assert.strictEqual(rOnbDot.status, 200);
      assert.strictEqual(rOnbDot.json.user.username, 'john.doe');
      assert.strictEqual(rOnbDot.json.user.name, 'Johnny');

      // Changing to an invalid handle -> 400
      const rChgInv = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-4',
        body: { username: 'new_bad.dot' },
      });
      assert.strictEqual(rChgInv.status, 400);
      assert.strictEqual(rChgInv.json.code, 'INVALID_USERNAME');

      // Changing to a taken handle -> 409
      const rChgTaken = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-4',
        body: { username: 'hero_one' },
      });
      assert.strictEqual(rChgTaken.status, 409);
      assert.strictEqual(rChgTaken.json.code, 'USERNAME_TAKEN');

      // Changing to a reserved handle -> 400
      const rChgRes = await request(server, 'POST', '/api/user/onboarding', {
        token: 'user-4',
        body: { username: 'admin' },
      });
      assert.strictEqual(rChgRes.status, 400);
      assert.strictEqual(rChgRes.json.code, 'RESERVED_USERNAME');
    });
  } finally {
    await new Promise((r) => server.close(r));
  }

  // Test 23505 race handling on POST /api/user/onboarding
  const raceCtx = loadRoutesWithMocks({
    usersSeed: [{ id: 1, name: 'User', username: 'user_abc', onboarding_completed: false, username_set: false }],
    simulate23505: true,
  });
  const raceServer = await new Promise((resolve) => {
    const s = raceCtx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    await check('6. POST /api/user/onboarding maps PG 23505 unique constraint violation to 409 USERNAME_TAKEN', async () => {
      const r = await request(raceServer, 'POST', '/api/user/onboarding', {
        token: 'user-1',
        body: { username: 'race_handle' },
      });
      assert.strictEqual(r.status, 409);
      assert.strictEqual(r.json.code, 'USERNAME_TAKEN');
    });
  } finally {
    await new Promise((r) => raceServer.close(r));
  }

  for (const r of results) {
    console.log(`${r.status} | ${r.name}${r.detail ? ' :: ' + r.detail : ''}`);
  }
  const failCount = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSUMMARY: passed=${results.length - failCount}/${results.length}, failed=${failCount}`);
  process.exit(failCount > 0 ? 1 : 0);
})();

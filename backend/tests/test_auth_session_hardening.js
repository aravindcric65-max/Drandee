'use strict';

/**
 * D2 Authentication, Session Rotation, Brute-Force Lockout, TOTP & Password Reset Tests
 */

const assert = require('assert');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const Module = require('module');
const bcrypt = require('bcryptjs');

function request(server, method, reqPath, { token = null, body = null, headers = {}, cookie = null } = {}) {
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
    if (cookie) hdrs.Cookie = cookie;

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

function extractRefreshCookie(res) {
  const cookies = res.headers['set-cookie'] || [];
  for (const c of cookies) {
    const m = String(c).match(/^drandee_rt=([^;]+)/);
    if (m) return { raw: m[0], token: m[1], attrs: c };
  }
  return null;
}

(async () => {
  const authPath = path.resolve(__dirname, '../middleware/auth.js');
  const prevAuth = require.cache[authPath];

  let activeUserId = 1;
  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    const hdr = String(req.headers.authorization || '');
    const m = hdr.match(/^Bearer user-(\d+)$/);
    if (!m) return res.status(401).json({ success: false, error: 'Authentication required' });
    activeUserId = Number(m[1]);
    req.auth = { userId: activeUserId, role: 'USER', accountStatus: 'ACTIVE' };
    next();
  };
  require.cache[authPath] = fakeAuth;

  try {
    delete require.cache[path.resolve(__dirname, '../routes/auth.js')];
    delete require.cache[path.resolve(__dirname, '../routes/settings.js')];
    const authRouter = require('../routes/auth');
    const settingsRouterFactory = require('../routes/settings');
    const { requireFreshSession } = require('../middleware/sessionGuard');
    const { generateTotpCode } = require('../utils/totp');
    const { COMMON_PASSWORD_COUNT } = require('../utils/passwordPolicy');

    assert(COMMON_PASSWORD_COUNT >= 10000, `Expected >= 10k blocked common passwords, got ${COMMON_PASSWORD_COUNT}`);

    let nextUserId = 10;
    let nextRtId = 1;
    let nextResetId = 1;
    const users = new Map();
    const refreshTokens = new Map(); // token_hash -> row
    const resetTokens = new Map(); // token_hash -> row

    // Pre-seed user 2 with unverified email for settings tests
    const strongSeedHash = await bcrypt.hash('V3ry$tr0ng_Drandee_Seed!', 10);
    users.set(2, {
      id: 2,
      name: 'Unverified User',
      username: 'unverified_u2',
      email: 'unverified@example.com',
      password: strongSeedHash,
      role: 'USER',
      account_status: 'ACTIVE',
      email_verified: false,
      token_version: 0,
      totp_secret: null,
      totp_enabled: false,
      failed_login_attempts: 0,
      locked_until: null,
    });

    const mockPool = {
      async connect() {
        return {
          query: (...args) => mockPool.query(...args),
          release() {},
        };
      },
      async query(sql, params = []) {
        const s = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();
        if (s === 'begin' || s === 'commit' || s === 'rollback') return { rows: [], rowCount: 0 };

        if (s.includes('select id from users where lower(email) = lower($1)')) {
          const email = String(params[0]).toLowerCase();
          const u = [...users.values()].find((x) => x.email.toLowerCase() === email);
          return u ? { rows: [{ id: u.id }] } : { rows: [] };
        }
        if (s.includes('select id, email, account_status from users where lower(email) = lower($1)')) {
          const email = String(params[0]).toLowerCase();
          const u = [...users.values()].find((x) => x.email.toLowerCase() === email);
          return u ? { rows: [u] } : { rows: [] };
        }
        if (s.startsWith('insert into users (name, email, username, password')) {
          const id = nextUserId++;
          const u = {
            id,
            name: params[0],
            email: params[1],
            username: params[2],
            password: params[3],
            role: 'USER',
            account_status: 'ACTIVE',
            email_verified: false,
            token_version: 0,
            totp_secret: null,
            totp_enabled: false,
            failed_login_attempts: 0,
            locked_until: null,
          };
          users.set(id, u);
          return { rows: [u] };
        }
        if (s.includes('select * from users where lower(email) = $1 or lower(username) = $1')) {
          const idf = String(params[0]).toLowerCase();
          const u = [...users.values()].find((x) => x.email.toLowerCase() === idf || x.username.toLowerCase() === idf);
          return u ? { rows: [u] } : { rows: [] };
        }
        if (s.startsWith('update users set failed_login_attempts = $1')) {
          const u = users.get(Number(params[2]));
          if (u) {
            u.failed_login_attempts = params[0];
            if (params[1]) u.locked_until = params[1];
          }
          return { rows: [], rowCount: 1 };
        }
        if (s.startsWith('update users set failed_login_attempts = 0')) {
          const u = users.get(Number(params[0]));
          if (u) { u.failed_login_attempts = 0; u.locked_until = null; }
          return { rows: [], rowCount: 1 };
        }
        if (s.startsWith('insert into refresh_tokens')) {
          const row = {
            id: nextRtId++,
            user_id: Number(params[0]),
            token_hash: params[1],
            family_id: params[2],
            device_id: params[3],
            ip_address: params[4],
            expires_at: params[5],
            revoked_at: null,
            replaced_by_hash: null,
          };
          refreshTokens.set(row.token_hash, row);
          return { rows: [row] };
        }
        if (s.includes('from refresh_tokens rt inner join users u on u.id = rt.user_id')) {
          const rt = refreshTokens.get(params[0]);
          if (!rt) return { rows: [] };
          const u = users.get(rt.user_id);
          return { rows: [{ ...rt, uid: u.id, role: u.role, account_status: u.account_status, token_version: u.token_version }] };
        }
        if (s.startsWith('update refresh_tokens set revoked_at = coalesce(revoked_at, now()) where family_id = $1')) {
          for (const rt of refreshTokens.values()) {
            if (rt.family_id === params[0] && !rt.revoked_at) rt.revoked_at = new Date();
          }
          return { rows: [] };
        }
        if (s.startsWith('update refresh_tokens set revoked_at = now(), replaced_by_hash = $1 where id = $2')) {
          const rt = [...refreshTokens.values()].find((r) => r.id === Number(params[1]));
          if (rt) { rt.revoked_at = new Date(); rt.replaced_by_hash = params[0]; }
          return { rows: [] };
        }
        if (s.startsWith('update refresh_tokens set revoked_at = coalesce(revoked_at, now()) where user_id = $1')) {
          for (const rt of refreshTokens.values()) {
            if (rt.user_id === Number(params[0]) && !rt.revoked_at) rt.revoked_at = new Date();
          }
          return { rows: [] };
        }
        if (s.startsWith('update users set token_version = coalesce(token_version, 0) + 1')) {
          const u = users.get(Number(params[0]));
          if (u) u.token_version += 1;
          return { rows: [] };
        }
        if (s.includes('select id, role, account_status, token_version from users where id = $1')) {
          const u = users.get(Number(params[0]));
          return u ? { rows: [u] } : { rows: [] };
        }
        if (s.startsWith('insert into password_reset_tokens')) {
          const row = {
            id: nextResetId++,
            user_id: Number(params[0]),
            token_hash: params[1],
            expires_at: params[2],
            used_at: null,
          };
          resetTokens.set(row.token_hash, row);
          return { rows: [row] };
        }
        if (s.includes('from password_reset_tokens prt inner join users u')) {
          const row = resetTokens.get(params[0]);
          if (!row) return { rows: [] };
          const u = users.get(row.user_id);
          return { rows: [{ ...row, email: u.email, username: u.username }] };
        }
        if (s.startsWith('update users set password = $1, token_version')) {
          const u = users.get(Number(params[1]));
          if (u) { u.password = params[0]; u.token_version += 1; }
          return { rows: [] };
        }
        if (s.startsWith('update users set password = $1')) {
          const u = users.get(Number(params[1]));
          if (u) { u.password = params[0]; u.token_version += 1; }
          return { rows: [] };
        }
        if (s.startsWith('update password_reset_tokens set used_at = now()')) {
          const row = [...resetTokens.values()].find((r) => r.id === Number(params[0]));
          if (row) row.used_at = new Date();
          return { rows: [] };
        }
        if (s.includes('select email, username from users where id = $1')) {
          const u = users.get(Number(params[0]));
          return u ? { rows: [{ email: u.email, username: u.username }] } : { rows: [] };
        }
        if (s.startsWith('update users set totp_secret = $1')) {
          const u = users.get(Number(params[1]));
          if (u) { u.totp_secret = params[0]; u.totp_enabled = false; }
          return { rows: [] };
        }
        if (s.includes('select totp_secret from users where id = $1')) {
          const u = users.get(Number(params[0]));
          return u ? { rows: [{ totp_secret: u.totp_secret }] } : { rows: [] };
        }
        if (s.startsWith('update users set totp_enabled = true')) {
          const u = users.get(Number(params[0]));
          if (u) u.totp_enabled = true;
          return { rows: [] };
        }
        if (s.includes('select password, email, email_verified from users where id = $1')) {
          const u = users.get(Number(params[0]));
          return u ? { rows: [u] } : { rows: [] };
        }
        if (s.includes('select password, email, username from users where id = $1')) {
          const u = users.get(Number(params[0]));
          return u ? { rows: [u] } : { rows: [] };
        }

        return { rows: [], rowCount: 0 };
      },
    };

    const capturedResetTokens = [];
    const app = express();
    app.set('db', mockPool);
    app.set('onPasswordResetToken', (payload) => capturedResetTokens.push(payload));
    app.use(express.json());
    app.use('/api/auth', authRouter);
    app.use('/api/settings', settingsRouterFactory(mockPool));
    app.get('/api/protected-session-test', requireFreshSession(mockPool), (req, res) => {
      res.json({ ok: true, userId: req.auth.userId, tv: req.auth.tokenVersion });
    });

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      // 1. Weak / common / breached passwords rejected
      for (const badPw of ['123456', 'password123', 'Drandee@2026', 'short7', 'x'.repeat(129)]) {
        const rWeak = await request(server, 'POST', '/api/auth/register', {
          body: { email: 'alice@example.com', password: badPw, username: 'alice_creator' },
        });
        assert.strictEqual(rWeak.status, 400, `Expected 400 for weak password "${badPw.slice(0, 12)}"`);
      }

      // 2. Strong password registers + issues HttpOnly refresh cookie + valid access JWT
      const strongPw1 = 'K9#mQz!74pLx2_Drandee';
      const rReg = await request(server, 'POST', '/api/auth/register', {
        body: { email: 'alice@example.com', password: strongPw1, username: 'alice_creator', name: 'Alice' },
      });
      assert.strictEqual(rReg.status, 201);
      assert(rReg.json.accessToken, 'Must receive accessToken');
      const rt1 = extractRefreshCookie(rReg);
      assert(rt1, 'Must set HttpOnly refresh cookie');
      assert(rt1.attrs.includes('HttpOnly') && rt1.attrs.includes('SameSite=Lax'));

      // Verify access token works on requireFreshSession
      const rSess1 = await request(server, 'GET', '/api/protected-session-test', { token: rReg.json.accessToken });
      assert.strictEqual(rSess1.status, 200);

      // 3. Refresh token rotation + reuse detection
      const rRef1 = await request(server, 'POST', '/api/auth/refresh', { cookie: rt1.raw });
      assert.strictEqual(rRef1.status, 200);
      const rt2 = extractRefreshCookie(rRef1);
      assert(rt2 && rt2.token !== rt1.token, 'Refresh rotation must issue a brand new refresh token');

      // Replay rt1 (already rotated) -> TOKEN_REUSE_DETECTED, revokes family & bumps token_version!
      const rReuse = await request(server, 'POST', '/api/auth/refresh', { cookie: rt1.raw });
      assert.strictEqual(rReuse.status, 401);
      assert.strictEqual(rReuse.json.code, 'TOKEN_REUSE_DETECTED');

      // Previous accessToken (tv=0) is now rejected because token_version bumped to 1!
      const rRevokedAccess = await request(server, 'GET', '/api/protected-session-test', { token: rReg.json.accessToken });
      assert.strictEqual(rRevokedAccess.status, 401);
      assert.strictEqual(rRevokedAccess.json.code, 'SESSION_REVOKED');

      // rt2 from same compromised family is also revoked!
      const rFamilyRevoked = await request(server, 'POST', '/api/auth/refresh', { cookie: rt2.raw });
      assert.strictEqual(rFamilyRevoked.status, 401);

      // 4. TOTP setup + enforcement on login
      const alice = [...users.values()].find((u) => u.email === 'alice@example.com');
      const rTotpSetup = await request(server, 'POST', '/api/auth/totp/setup', { token: `user-${alice.id}` });
      assert.strictEqual(rTotpSetup.status, 200);
      const validCode = generateTotpCode(rTotpSetup.json.secret);
      const rTotpVerify = await request(server, 'POST', '/api/auth/totp/verify', {
        token: `user-${alice.id}`,
        body: { code: validCode },
      });
      assert.strictEqual(rTotpVerify.status, 200);
      assert.strictEqual(rTotpVerify.json.totpEnabled, true);

      // Login without TOTP -> TOTP_REQUIRED; with TOTP -> 200
      const rNeedTotp = await request(server, 'POST', '/api/auth/login', {
        body: { email: 'alice@example.com', password: strongPw1 },
      });
      assert.strictEqual(rNeedTotp.status, 401);
      assert.strictEqual(rNeedTotp.json.code, 'TOTP_REQUIRED');

      const rLoginOk = await request(server, 'POST', '/api/auth/login', {
        body: { email: 'alice@example.com', password: strongPw1, totpCode: generateTotpCode(rTotpSetup.json.secret) },
      });
      assert.strictEqual(rLoginOk.status, 200);

      // 5. Brute-force lockout (5 failures -> 429 ACCOUNT_LOCKED + Retry-After)
      for (let i = 1; i <= 4; i += 1) {
        const rFail = await request(server, 'POST', '/api/auth/login', {
          body: { email: 'victim_brute@example.com', password: 'WrongPassword!123' },
        });
        assert.strictEqual(rFail.status, 401);
        if (i >= 3) assert.strictEqual(rFail.json.captchaRequired, true);
      }
      const rLocked = await request(server, 'POST', '/api/auth/login', {
        body: { email: 'victim_brute@example.com', password: 'WrongPassword!123' },
      });
      assert.strictEqual(rLocked.status, 429);
      assert.strictEqual(rLocked.json.code, 'ACCOUNT_LOCKED');
      assert(Number(rLocked.headers['retry-after']) > 0);

      // 6. Password reset non-enumeration + single-use token + session revocation
      const rResetMissing = await request(server, 'POST', '/api/auth/password-reset/request', {
        body: { email: 'nonexistent_xyz@example.com' },
      });
      const rResetExists = await request(server, 'POST', '/api/auth/password-reset/request', {
        body: { email: 'alice@example.com' },
      });
      assert.strictEqual(rResetMissing.status, 200);
      assert.strictEqual(rResetExists.status, 200);
      assert.deepStrictEqual(rResetMissing.json, rResetExists.json, 'Reset response must be identical for existing & missing emails');
      assert.strictEqual(capturedResetTokens.length, 1);

      const rawReset = capturedResetTokens[0].token;
      const newPw2 = 'N3w$ecure_Drandee_Pass#99';
      const rConfirmOk = await request(server, 'POST', '/api/auth/password-reset/confirm', {
        body: { token: rawReset, newPassword: newPw2 },
      });
      assert.strictEqual(rConfirmOk.status, 200);

      // Replay of same reset token must fail!
      const rConfirmReplay = await request(server, 'POST', '/api/auth/password-reset/confirm', {
        body: { token: rawReset, newPassword: 'An0ther$trong_Password!88' },
      });
      assert.strictEqual(rConfirmReplay.status, 400);

      // Old access token from login invalidated after reset
      const rOldAccessAfterReset = await request(server, 'GET', '/api/protected-session-test', {
        token: rLoginOk.json.accessToken,
      });
      assert.strictEqual(rOldAccessAfterReset.status, 401);

      // 7. Settings email change requires verified current email & password update enforces strength + uses `password` col
      const rEmailUnverified = await request(server, 'PUT', '/api/settings/account', {
        token: 'user-2',
        body: { email: 'newemail@example.com', currentPassword: 'V3ry$tr0ng_Drandee_Seed!' },
      });
      assert.strictEqual(rEmailUnverified.status, 403);
      assert.strictEqual(rEmailUnverified.json.code, 'EMAIL_NOT_VERIFIED');

      const rPwWeakUpdate = await request(server, 'PUT', '/api/settings/password', {
        token: 'user-2',
        body: { currentPassword: 'V3ry$tr0ng_Drandee_Seed!', newPassword: 'password123' },
      });
      assert.strictEqual(rPwWeakUpdate.status, 400);

      const rPwOkUpdate = await request(server, 'PUT', '/api/settings/password', {
        token: 'user-2',
        body: { currentPassword: 'V3ry$tr0ng_Drandee_Seed!', newPassword: 'U2_N3w$uperStrong!2027' },
      });
      assert.strictEqual(rPwOkUpdate.status, 200);
      assert.strictEqual(users.get(2).token_version, 1, 'Password update must bump token_version');

      console.log('ALL D2 AUTH, SESSION ROTATION, LOCKOUT & TOTP TESTS PASSED ✅');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    if (prevAuth) require.cache[authPath] = prevAuth;
    else delete require.cache[authPath];
  }
  process.exit(0);
})().catch((err) => {
  console.error('AUTH SESSION HARDENING TEST FAILED:', err);
  process.exit(1);
});

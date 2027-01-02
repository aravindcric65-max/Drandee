'use strict';

/**
 * D3 Input Schema Validation, Safe URL / Open-Redirect, Limit Bounds & SQL Injection Guard Tests
 */

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const Module = require('module');

function request(server, method, reqPath, { token = null, body = null } = {}) {
  const port = server.address().port;
  return new Promise((resolve, reject) => {
    const hdrs = {};
    let payload = null;
    if (body != null) {
      payload = JSON.stringify(body);
      hdrs['Content-Type'] = 'application/json';
      hdrs['Content-Length'] = Buffer.byteLength(payload);
    }
    if (token) hdrs.Authorization = `Bearer ${token}`;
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

(async () => {
  // 1. Safe URL & relative redirect validator
  const { isSafeHttpUrl, isSafeRedirectPath } = require('../utils/safeUrl');
  assert.strictEqual(isSafeHttpUrl('https://drandee.in/v/1'), true);
  assert.strictEqual(isSafeHttpUrl('http://example.com'), true);
  assert.strictEqual(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.strictEqual(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.strictEqual(isSafeHttpUrl('vbscript:msgbox(1)'), false);
  assert.strictEqual(isSafeHttpUrl('https://user:pass@drandee.in'), false);

  assert.strictEqual(isSafeRedirectPath('/reels?post=12'), true);
  assert.strictEqual(isSafeRedirectPath('/u/creator'), true);
  assert.strictEqual(isSafeRedirectPath('//evil.com'), false);
  assert.strictEqual(isSafeRedirectPath('https://evil.com'), false);
  assert.strictEqual(isSafeRedirectPath('/\\evil.com'), false);
  assert.strictEqual(isSafeRedirectPath('/home\r\nSet-Cookie: a=1'), false);

  // 2. Strict schema validation stripping unknown keys & rejecting restricted fields
  const { validateBody, strictPick, clampLimit } = require('../utils/validateSchema');
  assert.strictEqual(clampLimit('999', 20, 50), 50);
  assert.strictEqual(clampLimit('-5', 20, 50), 20);

  const stripped = strictPick(
    { label: '  My Query ', q: 'tamil', evilExtra: 'drop table', nested: { x: 1 } },
    { label: { type: 'string', max: 80 }, q: { type: 'string', required: true } }
  );
  assert.strictEqual(stripped.ok, true);
  assert.deepStrictEqual(Object.keys(stripped.data).sort(), ['label', 'q']);
  assert.strictEqual(stripped.data.label, 'My Query');

  const blockedForbidden = strictPick(
    { label: 'test', role: 'ADMIN' },
    { label: { type: 'string', required: true } }
  );
  assert.strictEqual(blockedForbidden.ok, false);
  assert.strictEqual(blockedForbidden.statusCode, 400);

  // 3. HTTP route schema validation + legacy search cap <= 50
  const authPath = path.resolve(__dirname, '../middleware/auth.js');
  const prevAuth = require.cache[authPath];
  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    const hdr = String(req.headers.authorization || '');
    const m = hdr.match(/^Bearer user-(\d+)$/);
    if (!m) return res.status(401).json({ success: false, error: 'Auth required' });
    req.auth = { userId: Number(m[1]), role: 'USER', accountStatus: 'ACTIVE' };
    next();
  };
  require.cache[authPath] = fakeAuth;

  try {
    delete require.cache[path.resolve(__dirname, '../routes/search.js')];
    delete require.cache[path.resolve(__dirname, '../routes/bookmarks.js')];
    delete require.cache[path.resolve(__dirname, '../routes/drafts.js')];

    let lastSavedSqlLimit = null;
    const mockPool = {
      async query(sql, params = []) {
        const s = String(sql).toLowerCase();
        if (s.includes('from posts p') && s.includes('limit $3')) {
          lastSavedSqlLimit = params[2];
          return { rows: [] };
        }
        if (s.includes('select count(*)::int as cnt from saved_searches')) return { rows: [{ cnt: 0 }] };
        if (s.includes('insert into saved_searches')) {
          return { rows: [{ id: 1, label: params[1], query: JSON.parse(params[2]) }] };
        }
        if (s.includes('insert into drafts')) {
          return { rows: [{ id: 1, caption: params[3] }] };
        }
        return { rows: [] };
      },
    };

    const app = express();
    app.use(express.json());
    app.use('/api/search', require('../routes/search')(mockPool));
    app.use('/api/bookmarks', require('../routes/bookmarks')(mockPool));
    app.use('/api/drafts', require('../routes/drafts')(mockPool));
    app.post('/api/echo-validated', validateBody({ title: { type: 'string', required: true, max: 30 } }), (req, res) => {
      res.json({ keys: Object.keys(req.body), title: req.body.title });
    });

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      // Unknown keys stripped in validateBody
      const rStrip = await request(server, 'POST', '/api/echo-validated', {
        body: { title: 'Hello', extraField: 'should-vanish', isAdmin: true },
      });
      assert.strictEqual(rStrip.status, 200);
      assert.deepStrictEqual(rStrip.json.keys, ['title']);

      // Search legacy /posts caps limit=500 -> 50
      const rCap = await request(server, 'GET', '/api/search/posts?q=music&limit=500', { token: 'user-5' });
      assert.strictEqual(rCap.status, 200);
      assert.strictEqual(rCap.json.pagination.limit, 50);
      assert.strictEqual(lastSavedSqlLimit, 50);

      // Saved search rejects restricted fields & accepts valid body stripping unknown keys
      const rSavedForbid = await request(server, 'POST', '/api/search/saved', {
        token: 'user-5',
        body: { q: 'tamil', role: 'ADMIN' },
      });
      assert.strictEqual(rSavedForbid.status, 400);

      const rSavedOk = await request(server, 'POST', '/api/search/saved', {
        token: 'user-5',
        body: { q: 'tamil', label: 'Tamil Reels', unexpectedKey: 'ignored' },
      });
      assert.strictEqual(rSavedOk.status, 201);

      // Draft rejects forbidden privacy enum & strips extra fields
      const rBadDraft = await request(server, 'POST', '/api/drafts', {
        token: 'user-5',
        body: { caption: 'ok', privacy: 'invalid_enum' },
      });
      assert.strictEqual(rBadDraft.status, 400);
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    if (prevAuth) require.cache[authPath] = prevAuth;
    else delete require.cache[authPath];
  }

  // 4. Static SQL Injection Guard checks repo cleanly and detects synthetic violation
  const { runCheck, scanFile } = require('../scripts/check_sql_injection');
  const repoViolations = runCheck();
  assert.deepStrictEqual(repoViolations, [], `Expected 0 SQL guard violations, got: ${repoViolations.join('; ')}`);

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'drandee-sqli-'));
  try {
    const badFile = path.join(tmpDir, 'vuln.js');
    await fs.promises.writeFile(
      badFile,
      "async function bad(pool, req) { return pool.query(`SELECT * FROM users WHERE name = '${req.query.q}'`); }\n"
    );
    const badViolations = scanFile(badFile);
    assert(badViolations.length > 0, 'SQL guard must catch synthetic template SQLi');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  console.log('ALL D3 INPUT VALIDATION, SAFE URL, LIMIT & SQL INJECTION GUARD TESTS PASSED ✅');
  process.exit(0);
})().catch((err) => {
  console.error('INPUT VALIDATION TEST FAILED:', err);
  process.exit(1);
});

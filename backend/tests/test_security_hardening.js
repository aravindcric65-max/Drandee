'use strict';

/**
 * Phase D Security Regression Tests:
 *  - Upload magic bytes block spoofed HTML/PE/non-video binaries masked as video/mp4
 *  - Profile link endpoint rejects non-http(s) XSS URLs & invalid integer IDs, and enforces ownership
 *  - Drafts endpoint rejects non-integer IDs and owner-mismatched updates (404)
 *  - Backend Helmet CSP + no-store API headers + no retired ImageKit directives
 */

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const Module = require('module');

function request(server, method, reqPath, { token = null, body = null, raw = null, headers = {} } = {}) {
  const port = server.address().port;
  return new Promise((resolve, reject) => {
    const hdrs = { ...headers };
    let payload = null;
    if (raw != null) {
      payload = raw;
      hdrs['Content-Length'] = Buffer.byteLength(payload);
    } else if (body != null) {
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
  // 1. Magic-bytes validator direct tests
  const { verifyVideoFileMagic } = require('../utils/magicBytes');
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'drandee-sec-'));
  try {
    const fakeHtmlPath = path.join(tmpDir, 'evil.mp4');
    await fs.promises.writeFile(fakeHtmlPath, '<!DOCTYPE html><script>alert(1)</script>');
    const resHtml = await verifyVideoFileMagic(fakeHtmlPath, 'video/mp4');
    assert.strictEqual(resHtml.ok, false);
    assert.strictEqual(resHtml.reason, 'INVALID_FILE_MAGIC');

    const fakePdfPath = path.join(tmpDir, 'doc.mp4');
    await fs.promises.writeFile(fakePdfPath, '%PDF-1.7\n0123456789abcdef');
    const resPdf = await verifyVideoFileMagic(fakePdfPath, 'video/mp4');
    assert.strictEqual(resPdf.ok, false);
    assert.strictEqual(resPdf.reason, 'INVALID_FILE_MAGIC');

    const fakeRandomPath = path.join(tmpDir, 'spoof.mp4');
    await fs.promises.writeFile(fakeRandomPath, Buffer.alloc(32, 0x41));
    const resRandom = await verifyVideoFileMagic(fakeRandomPath, 'video/mp4');
    assert.strictEqual(resRandom.ok, false);

    const validMp4Path = path.join(tmpDir, 'real.mp4');
    const mp4Buf = Buffer.alloc(24, 0);
    mp4Buf.writeUInt32BE(24, 0);
    mp4Buf.write('ftypisom', 4, 'ascii');
    await fs.promises.writeFile(validMp4Path, mp4Buf);
    const resMp4 = await verifyVideoFileMagic(validMp4Path, 'video/mp4');
    assert.strictEqual(resMp4.ok, true);

    const validWebmPath = path.join(tmpDir, 'real.webm');
    const webmBuf = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20, 0)]);
    await fs.promises.writeFile(validWebmPath, webmBuf);
    const resWebm = await verifyVideoFileMagic(validWebmPath, 'video/webm');
    assert.strictEqual(resWebm.ok, true);
    console.log('PASS 1: Upload magic-byte inspection rejects HTML/PDF/spoofed payloads and accepts MP4/WebM');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  // 2. Profile & Drafts IDOR/XSS validation + app.js CSP header checks
  const authPath = path.resolve(__dirname, '../middleware/auth.js');
  const prevAuth = require.cache[authPath];
  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    const hdr = String(req.headers.authorization || '');
    const m = hdr.match(/^Bearer user-(\d+)$/);
    if (!m) return res.status(401).json({ success: false, error: 'Authentication required' });
    req.auth = { userId: Number(m[1]), role: 'USER', accountStatus: 'ACTIVE' };
    next();
  };
  require.cache[authPath] = fakeAuth;

  try {
    delete require.cache[path.resolve(__dirname, '../routes/profile.js')];
    delete require.cache[path.resolve(__dirname, '../routes/drafts.js')];
    const profileRouterFactory = require('../routes/profile');
    const draftsRouterFactory = require('../routes/drafts');

    const mockPool = {
      async query(sql, params = []) {
        const s = String(sql).toLowerCase();
        if (s.includes('select count(*) from user_links')) return { rows: [{ count: '0' }] };
        if (s.includes('select id from user_links where id = $1 and user_id = $2')) {
          return Number(params[0]) === 5 && Number(params[1]) === 10 ? { rows: [{ id: 5 }] } : { rows: [] };
        }
        if (s.includes('insert into user_links')) {
          return { rows: [{ id: 5, user_id: params[0], title: params[1], url: params[2], position: params[3] }] };
        }
        if (s.includes('update drafts set')) {
          return Number(params[8]) === 9 && Number(params[9]) === 10 ? { rows: [{ id: 9 }] } : { rows: [] };
        }
        return { rows: [] };
      },
    };

    const app = express();
    app.use(express.json());
    app.use('/api/profile', profileRouterFactory(mockPool));
    app.use('/api/drafts', draftsRouterFactory(mockPool));

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      // XSS javascript: URL rejected
      const rXss = await request(server, 'POST', '/api/profile/links', {
        token: 'user-10',
        body: { title: 'My link', url: 'javascript:alert(1)' },
      });
      assert.strictEqual(rXss.status, 400);

      // Safe https URL accepted
      const rOk = await request(server, 'POST', '/api/profile/links', {
        token: 'user-10',
        body: { title: 'Site', url: 'https://drandee.in' },
      });
      assert.strictEqual(rOk.status, 200);

      // Non-owner link update -> 403 IDOR block
      const rIdorLink = await request(server, 'PUT', '/api/profile/links/5', {
        token: 'user-99',
        body: { title: 'Hacked' },
      });
      assert.strictEqual(rIdorLink.status, 403);

      // Invalid integer IDs rejected with 400
      const rBadId = await request(server, 'GET', '/api/profile/links/notanumber');
      assert.strictEqual(rBadId.status, 400);
      const rBadDraft = await request(server, 'GET', '/api/drafts/notanumber', { token: 'user-10' });
      assert.strictEqual(rBadDraft.status, 400);

      // Non-owner draft update -> 404 IDOR block
      const rIdorDraft = await request(server, 'POST', '/api/drafts', {
        token: 'user-99',
        body: { draftId: 9, caption: 'tampered' },
      });
      assert.strictEqual(rIdorDraft.status, 404);
      console.log('PASS 2: IDOR ownership checks, javascript: link XSS rejection, and param validation pass');
    } finally {
      await new Promise((r) => server.close(r));
    }

    // 3. Real app.js headers: enforced CSP, HSTS/XFO/Permissions-Policy/nosniff, no-store on /api/health, and /api/health/deep
    const realApp = require('../app');
    const { maskPiiValue, REDACTED_PATHS } = require('../utils/logger');
    const {
      THRESHOLDS,
      recordHttpStatus,
      recordUploadRejection,
      getSecurityMetricsSnapshot,
      resetSecurityMetricsForTest,
    } = require('../utils/securityMonitor');
    const { runSecretsScan } = require('../scripts/check_secrets_guard');
    const { runCheck } = require('../scripts/check_sql_injection');

    const appServer = await new Promise((resolve) => {
      const s = realApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const rApi = await request(appServer, 'GET', '/api/health/live');
      const csp = String(rApi.headers['content-security-policy'] || '');
      assert(csp, 'Backend must send enforced Content-Security-Policy header');
      assert(!csp.includes('imagekit.io'), 'CSP must not include retired imagekit.io');
      assert(csp.includes("object-src 'none'"), 'CSP must include object-src none');
      assert(csp.includes("frame-ancestors 'none'"), 'CSP must include frame-ancestors none');
      assert(csp.includes('/api/csp-report'), 'CSP must include report-uri /api/csp-report');
      assert.strictEqual(rApi.headers['x-content-type-options'], 'nosniff');
      assert.strictEqual(rApi.headers['x-frame-options'], 'DENY');
      assert.strictEqual(rApi.headers['referrer-policy'], 'strict-origin-when-cross-origin');
      assert(String(rApi.headers['strict-transport-security'] || '').includes('max-age='), 'HSTS header must be set');
      assert(String(rApi.headers['permissions-policy'] || '').includes('camera=(self)'), 'Permissions-Policy header must be set');
      assert(String(rApi.headers['cache-control'] || '').includes('no-store'), '/api must send Cache-Control: no-store');

      // Deep health check endpoint (/api/health/deep)
      const rDeep = await request(appServer, 'GET', '/api/health/deep');
      assert([200, 503].includes(rDeep.status), '/api/health/deep must return 200 or 503');
      assert(rDeep.json && rDeep.json.checks && rDeep.json.checks.db && rDeep.json.checks.cache, 'Deep health check must return db and cache status');
      assert(rDeep.json.security && typeof rDeep.json.security.requests5m === 'number', 'Deep health must return security anomaly snapshot');

      // PII masking & redaction paths
      assert(REDACTED_PATHS.includes('password') && REDACTED_PATHS.includes('email') && REDACTED_PATHS.includes('phone'));
      const masked = maskPiiValue('User alice.smith@example.com phone +91 9876543210 failed login');
      assert(!masked.includes('alice.smith@example.com'), 'Email must be masked in logs');
      assert(!masked.includes('9876543210'), 'Phone must be masked in logs');

      // Security anomaly monitor triggers on spikes
      resetSecurityMetricsForTest();
      const capturedAlerts = [];
      const mockLogger = { error: (obj) => capturedAlerts.push(obj) };
      for (let i = 0; i < THRESHOLDS.AUTH_FAIL_401_403; i += 1) recordHttpStatus(401, mockLogger);
      for (let i = 0; i < THRESHOLDS.RATE_LIMIT_429; i += 1) recordHttpStatus(429, mockLogger);
      for (let i = 0; i < THRESHOLDS.UPLOAD_REJECT; i += 1) recordUploadRejection('INVALID_FILE_MAGIC', mockLogger);
      const snap = getSecurityMetricsSnapshot();
      assert.strictEqual(snap.authFailures5m, THRESHOLDS.AUTH_FAIL_401_403);
      assert.strictEqual(snap.rateLimited5m, THRESHOLDS.RATE_LIMIT_429);
      assert.strictEqual(snap.uploadRejects5m, THRESHOLDS.UPLOAD_REJECT);
      assert(capturedAlerts.some((a) => a.anomalyType === 'auth_failure_spike'));
      assert(capturedAlerts.some((a) => a.anomalyType === 'rate_limit_burst'));
      assert(capturedAlerts.some((a) => a.anomalyType === 'upload_rejection_spike'));
      resetSecurityMetricsForTest();

      // CI guards: zero SQL injection findings and zero hardcoded secrets
      assert.deepStrictEqual(runSecretsScan(), [], 'Secrets guard must return zero violations');
      assert.deepStrictEqual(runCheck(), [], 'SQL guard must return zero violations');

      console.log('PASS 3: Backend Helmet CSP, HSTS/XFO/Permissions-Policy, /api/health/deep, PII masking, anomaly alerts, and CI guards verified');
    } finally {
      await new Promise((r) => appServer.close(r));
    }
  } finally {
    if (prevAuth) require.cache[authPath] = prevAuth;
    else delete require.cache[authPath];
  }

  console.log('\nALL PHASE D SECURITY HARDENING TESTS PASSED ✅');
  process.exit(0);
})().catch((err) => {
  console.error('SECURITY TEST FAILED:', err);
  process.exit(1);
});

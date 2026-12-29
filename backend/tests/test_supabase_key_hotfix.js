'use strict';

const assert = require('assert');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

const { validateEnv } = require('../config/env');
const {
  decodeSupabaseKeyRole,
  isValidServiceKey,
  runStorageDoctor,
  cleanEnvString,
} = require('../lib/storageSupabase');
const { getStoredStorage, resetDefaultStorage } = require('../lib/storage');
const { createChunkedUploadRouter } = require('../routes/chunkedUpload');
const healthRoutes = require('../routes/health');

function makeJwt(role) {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const pay = Buffer.from(JSON.stringify({ ...(role ? { role } : {}), iss: 'supabase' })).toString('base64url');
  return `${hdr}.${pay}.sig_part`;
}

async function runTests() {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'drandee-keyfix-'));
  const savedEnv = { ...process.env };

  function restoreEnv() {
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    for (const [k, v] of Object.entries(savedEnv)) {
      process.env[k] = v;
    }
    resetDefaultStorage();
  }

  try {
    console.log('\n=== Supabase New Secret Key & Non-Fatal Boot Tests ===\n');

    // 1. Key role decoding & trimming/quote-stripping for sb_secret_, sb_publishable_, legacy JWT, and unknown
    assert.strictEqual(decodeSupabaseKeyRole('sb_secret_abc'), 'service_role');
    assert.strictEqual(decodeSupabaseKeyRole(' "sb_secret_abc"\n '), 'service_role');
    assert.strictEqual(decodeSupabaseKeyRole(" 'sb_publishable_abc'\r\n"), 'anon');
    assert.strictEqual(decodeSupabaseKeyRole(makeJwt('service_role')), 'service_role');
    assert.strictEqual(decodeSupabaseKeyRole(makeJwt('anon')), 'anon');
    assert.strictEqual(decodeSupabaseKeyRole(makeJwt(null)), 'unknown');
    assert.strictEqual(decodeSupabaseKeyRole(''), 'unknown');
    assert.strictEqual(decodeSupabaseKeyRole('random_non_key'), 'unknown');

    assert.strictEqual(isValidServiceKey('sb_secret_abc'), true);
    assert.strictEqual(isValidServiceKey(' "sb_secret_abc" '), true);
    assert.strictEqual(isValidServiceKey(makeJwt('service_role')), true);
    assert.strictEqual(isValidServiceKey('sb_publishable_abc'), false);
    assert.strictEqual(isValidServiceKey(makeJwt('anon')), false);
    assert.strictEqual(isValidServiceKey(''), false);
    assert.strictEqual(cleanEnvString(' "https://proj.supabase.co/" \n'), 'https://proj.supabase.co/');
    console.log('PASS 1: decodeSupabaseKeyRole + isValidServiceKey accept sb_secret_ and service_role JWT, reject anon/publishable');

    // 2. validateEnv() accepts sb_secret_abc + trims env values without logging full secrets
    {
      process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
      process.env.JWT_SECRET = 'jwt-test-secret';
      process.env.NODE_ENV = 'production';
      process.env.SUPABASE_URL = ' "https://proj.supabase.co/" \n';
      process.env.SUPABASE_SERVICE_ROLE_KEY = ' "sb_secret_live_supersecret_value_12345" \n';
      process.env.SUPABASE_BUCKET = " 'drandee-media' ";
      process.env.ADMIN_UIDS = '  uid_1,uid_2  ';

      assert.doesNotThrow(() => validateEnv());
      assert.strictEqual(process.env.SUPABASE_URL, 'https://proj.supabase.co');
      assert.strictEqual(process.env.SUPABASE_SERVICE_ROLE_KEY, 'sb_secret_live_supersecret_value_12345');
      assert.strictEqual(process.env.SUPABASE_BUCKET, 'drandee-media');
      assert.strictEqual(process.env.ADMIN_UIDS, 'uid_1,uid_2');
      resetDefaultStorage();
      const s = getStoredStorage();
      assert.ok(s && s.provider === 'supabase', 'getStoredStorage must return supabase adapter for sb_secret_ key');
      console.log('PASS 2: sb_secret_abc + quoted env vars trimmed and accepted');
    }

    // 3. Wrong/publishable/anon/missing keys WARN cleanly, NEVER throw on validateEnv(), and disable storage gracefully
    for (const badCase of [
      { label: 'sb_publishable_abc', key: 'sb_publishable_abc_secret_should_not_leak', expectedRole: 'anon', expectedReason: 'WRONG_KEY_ROLE' },
      { label: 'legacy anon JWT', key: makeJwt('anon'), expectedRole: 'anon', expectedReason: 'WRONG_KEY_ROLE' },
      { label: 'missing key', key: '', expectedRole: 'unknown', expectedReason: 'STORAGE_NOT_READY' },
    ]) {
      restoreEnv();
      process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
      process.env.JWT_SECRET = 'jwt-test-secret';
      process.env.NODE_ENV = 'production';
      process.env.SUPABASE_URL = 'https://proj.supabase.co';
      if (badCase.key) process.env.SUPABASE_SERVICE_ROLE_KEY = badCase.key;
      else delete process.env.SUPABASE_SERVICE_ROLE_KEY;

      const warns = [];
      const origWarn = console.warn;
      console.warn = (...a) => warns.push(a.join(' '));
      try {
        assert.doesNotThrow(() => validateEnv(), `${badCase.label} must not crash validateEnv()`);
      } finally {
        console.warn = origWarn;
      }

      assert(
        warns.some((w) => w.includes('Storage will be disabled')),
        `${badCase.label} should log disabled storage warning`
      );
      if (badCase.key) {
        assert.strictEqual(warns.some((w) => w.includes(badCase.key)), false, 'must never log full key');
      }

      resetDefaultStorage();
      assert.strictEqual(getStoredStorage(), null, `${badCase.label} must return null from getStoredStorage()`);

      const doc = await runStorageDoctor({
        supabaseUrl: 'https://proj.supabase.co',
        supabaseServiceRoleKey: badCase.key,
        bucket: 'drandee-media',
        logger: { log: () => {}, error: () => {} },
      });
      assert.strictEqual(doc.keyRole, badCase.expectedRole);
      assert.strictEqual(doc.detectedReason, badCase.expectedReason);
    }
    console.log('PASS 3: sb_publishable_abc, legacy anon JWT, and missing key warn, boot safely, and disable storage');

    // 4. Legacy JWT service_role -> getStoredStorage() OK
    {
      restoreEnv();
      process.env.NODE_ENV = 'production';
      process.env.SUPABASE_URL = 'https://proj.supabase.co';
      process.env.SUPABASE_SERVICE_ROLE_KEY = makeJwt('service_role');
      assert.doesNotThrow(() => validateEnv());
      const st = getStoredStorage();
      assert.ok(st && st.provider === 'supabase');
      console.log('PASS 4: legacy JWT service_role initializes storage');
    }

    // 5. Real express app with app.js /api/health, /api/health/storage, and 503 on /complete when key is sb_publishable_abc
    {
      restoreEnv();
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
      process.env.JWT_SECRET = 'jwt-test-secret';
      process.env.SUPABASE_URL = 'https://proj.supabase.co';
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_publishable_abc';
      validateEnv();

      // Clear require cache for app.js so we verify loading full app.js in production with sb_publishable_abc succeeds
      const appPath = require.resolve('../app');
      delete require.cache[appPath];
      const realApp = require('../app');

      const healthRes = await request(realApp).get('/api/health');
      assert.strictEqual(healthRes.status, 200);
      assert.strictEqual(healthRes.body.status, 'ok');

      const storageDisabledRes = await request(realApp).get('/api/health/storage');
      assert.strictEqual(storageDisabledRes.status, 200);
      assert.deepStrictEqual(storageDisabledRes.body, {
        storage: 'disabled',
        keyRole: 'anon',
      });

      // Also verify /api/health/storage returns ready/error with a mocked adapter
      const probeApp = express();
      probeApp.use(
        '/api/health',
        healthRoutes(null, null, {
          getStorage: () => ({
            provider: 'supabase',
            runDiagnostics: async () => ({ configured: true, keyRole: 'service_role', detectedReason: 'NONE' }),
          }),
        })
      );
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_abc';
      const storageReadyRes = await request(probeApp).get('/api/health/storage');
      assert.strictEqual(storageReadyRes.status, 200);
      assert.deepStrictEqual(storageReadyRes.body, { storage: 'ready', keyRole: 'service_role' });

      // Verify /api/upload/:publicId/complete returns 503 STORAGE_NOT_READY when key is publishable
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_publishable_abc';
      resetDefaultStorage();
      const uploadSessions = [];
      const mockPool = {
        async query(sql, params = []) {
          const s = String(sql);
          if (/FROM media WHERE/i.test(s)) return { rows: [] };
          if (/open_count/i.test(s)) return { rows: [{ open_count: 0, earliest_expires: null }] };
          if (/INSERT INTO upload_sessions/i.test(s)) {
            uploadSessions.push({
              public_id: params[0],
              user_id: params[1],
              file_name: params[2],
              media_type: params[3],
              size_bytes: params[4],
              chunks_total: params[7],
              chunks_done: 0,
              status: 'open',
              expires_at: params[8],
            });
            return { rows: [{ public_id: params[0], chunks_total: params[7], expires_at: params[8] }] };
          }
          if (/FROM\s+upload_sessions\s+WHERE\s+public_id/i.test(s)) {
            const found = uploadSessions.find((x) => x.public_id === params[0]);
            return { rows: found ? [found] : [] };
          }
          return { rows: [] };
        },
      };
      const upApp = express();
      upApp.use(express.json());
      upApp.use(
        '/api/upload',
        createChunkedUploadRouter(mockPool, {
          uploadDir: tmpDir,
          authMiddleware: (req, _res, next) => {
            req.auth = { firebaseUid: 'u1', userId: 77, role: 'user', accountStatus: 'ACTIVE' };
            next();
          },
        })
      );
      const initR = await request(upApp).post('/api/upload/init').send({
        fileName: 'clip.mp4',
        sizeBytes: 5,
        mimeType: 'video/mp4',
        checksum: 'cs-pub-test',
        chunksTotal: 1,
      });
      assert.strictEqual(initR.status, 200);
      await request(upApp)
        .put(`/api/upload/${initR.body.publicId}/chunk?index=0`)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('12345'));
      const compR = await request(upApp)
        .post(`/api/upload/${initR.body.publicId}/complete`)
        .send({ durationMs: 4000 });
      assert.strictEqual(compR.status, 503);
      assert.strictEqual(compR.body.code, 'STORAGE_NOT_READY');
      console.log('PASS 5: real app.js boots in prod with wrong key, /api/health returns 200, /api/health/storage reports status cleanly, /complete returns 503');
    }

    console.log('\n======================================');
    console.log('ALL SUPABASE KEY HOTFIX TESTS PASSED');
    console.log('======================================\n');
  } finally {
    restoreEnv();
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\nFAIL:', err);
    process.exit(1);
  });

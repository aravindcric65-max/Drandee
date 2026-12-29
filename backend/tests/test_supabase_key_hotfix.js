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
  resolveStorageConfig,
  formatDoctorBox,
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
      process.env.SUPABASE_BUCKET = 'drandee_media';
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
        bucket: 'drandee_media',
        urlOrigin: 'https://proj.supabase.co',
        urlPath: '',
        putStatus: null,
        getStatus: null,
        detectedReason: 'WRONG_KEY_ROLE',
      });

      // Also verify /api/health/storage returns ready/error with a mocked adapter
      const probeApp = express();
      probeApp.use(
        '/api/health',
        healthRoutes(null, null, {
          getStorage: () => ({
            provider: 'supabase',
            runDiagnostics: async () => ({
              configured: true,
              keyRole: 'service_role',
              bucket: 'drandee_media',
              urlOrigin: 'https://proj.supabase.co',
              urlPath: '',
              putStatus: 200,
              getStatus: 200,
              detectedReason: 'NONE',
            }),
          }),
        })
      );
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_abc';
      const storageReadyRes = await request(probeApp).get('/api/health/storage');
      assert.strictEqual(storageReadyRes.status, 200);
      assert.deepStrictEqual(storageReadyRes.body, {
        storage: 'ready',
        keyRole: 'service_role',
        bucket: 'drandee_media',
        urlOrigin: 'https://proj.supabase.co',
        urlPath: '',
        putStatus: 200,
        getStatus: 200,
        detectedReason: 'NONE',
      });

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

    // 6. SUPABASE_URL with /storage/v1 path -> resolves origin + warns + self-heals client & probes bare origin
    {
      restoreEnv();
      delete process.env.SUPABASE_BUCKET;
      const logs = [];
      const warns = [];
      const errs = [];
      const testLogger = {
        log: (...a) => logs.push(a.join(' ')),
        warn: (...a) => warns.push(a.join(' ')),
        error: (...a) => errs.push(a.join(' ')),
      };

      const cfgWithPath = resolveStorageConfig({
        SUPABASE_URL: ' "https://abc.supabase.co/storage/v1" ',
        SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_heal_123456',
        logger: testLogger,
      });
      assert.strictEqual(cfgWithPath.origin, 'https://abc.supabase.co');
      assert.strictEqual(cfgWithPath.urlPath, '/storage/v1');
      assert.strictEqual(cfgWithPath.bucket, 'drandee_media');
      assert(warns.some((w) => w.includes("⚠️ SUPABASE_URL has a path '/storage/v1'")));

      const cfgClean = resolveStorageConfig({
        SUPABASE_URL: 'https://abc.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_heal_123456',
        logger: testLogger,
      });
      assert.strictEqual(cfgClean.origin, 'https://abc.supabase.co');
      assert.strictEqual(cfgClean.urlPath, '');

      const probeUrls = [];
      const clientCalls = [];
      const mockCreateClient = (url, key, cfg) => {
        clientCalls.push({ url, key, cfg });
        return {
          storage: {
            from: () => ({
              list: async () => ({ data: [], error: null }),
              upload: async () => ({ data: { path: 'health/check.txt' }, error: null }),
              getPublicUrl: (k) => ({ data: { publicUrl: `${url}/storage/v1/object/public/drandee_media/${k}` } }),
            }),
          },
        };
      };

      const healedDiag = await runStorageDoctor({
        supabaseUrl: 'https://abc.supabase.co/storage/v1',
        supabaseServiceRoleKey: 'sb_secret_test_heal_123456',
        bucket: 'drandee_media',
        logger: testLogger,
        createClientFn: mockCreateClient,
        fetchImpl: async (url, opts) => {
          probeUrls.push({ method: opts?.method || 'GET', url });
          if (url.includes('/storage/v1/storage/v1/')) {
            return {
              status: 400,
              ok: false,
              text: async () => JSON.stringify({ statusCode: '400', error: 'Invalid path', message: 'Invalid path specified in request URL' }),
            };
          }
          return {
            status: 200,
            ok: true,
            text: async () => 'ok',
          };
        },
      });

      assert.strictEqual(healedDiag.urlOrigin, 'https://abc.supabase.co');
      assert.strictEqual(healedDiag.urlPath, '/storage/v1');
      assert.strictEqual(healedDiag.putStatus, 200);
      assert.strictEqual(healedDiag.getStatus, 200);
      assert.strictEqual(healedDiag.detectedReason, 'NONE');
      assert.strictEqual(healedDiag.healed, true);
      assert(logs.some((l) => l.includes('✅ healed SUPABASE_URL path')));
      assert(clientCalls.every((c) => c.url === 'https://abc.supabase.co'));
      assert(probeUrls.some((p) => p.method === 'PUT' && p.url === 'https://abc.supabase.co/storage/v1/object/drandee_media/health/check.txt'));
      const box = formatDoctorBox(healedDiag);
      assert(box.includes('origin: https://abc.supabase.co'));
      assert(box.includes('urlPath: /storage/v1'));
      assert(box.includes('bucket: drandee_media'));
      assert(box.includes('PUT status: 200'));
      assert(box.includes('GET status: 200'));
      console.log('PASS 6: SUPABASE_URL=/storage/v1 warns, heals client to bare origin, retries raw probe -> NONE');
    }

    // 7. Mock 400 'Invalid path' on clean origin -> BAD_URL_OR_BUCKET + clear 3-cause guidance + /api/health/storage = error
    {
      restoreEnv();
      const logs = [];
      const errs = [];
      const testLogger = {
        log: (...a) => logs.push(a.join(' ')),
        warn: (...a) => logs.push(a.join(' ')),
        error: (...a) => errs.push(a.join(' ')),
      };
      const secretForTest = 'sb_secret_clean_origin_secret_xyz';
      const diagInvalidPath = await runStorageDoctor({
        supabaseUrl: 'https://abc.supabase.co',
        supabaseServiceRoleKey: secretForTest,
        bucket: 'drandee_media',
        logger: testLogger,
        createClientFn: () => ({
          storage: {
            from: () => ({
              list: async () => ({ data: null, error: { message: 'Invalid path', statusCode: 400 } }),
              upload: async () => ({ data: null, error: { message: 'Invalid path', statusCode: 400 } }),
              getPublicUrl: () => ({ data: { publicUrl: 'https://abc.supabase.co/storage/v1/object/public/drandee_media/health/check.txt' } }),
            }),
          },
        }),
        fetchImpl: async (_url, opts) => {
          if (opts?.method === 'PUT') {
            return {
              status: 400,
              ok: false,
              text: async () => 'Invalid path specified in request URL',
            };
          }
          return { status: 400, ok: false, text: async () => 'Invalid path' };
        },
      });

      assert.strictEqual(diagInvalidPath.urlPath, '');
      assert.strictEqual(diagInvalidPath.putStatus, 400);
      assert.strictEqual(diagInvalidPath.detectedReason, 'BAD_URL_OR_BUCKET');
      assert(errs.some((e) => e.includes('❌ Storage API rejects a clean origin. Possible causes:')));
      assert.strictEqual(errs.some((e) => e.includes(secretForTest)), false);
      assert(formatDoctorBox(diagInvalidPath).includes('400 Invalid path specified in request URL'));

      // Verify /api/health/storage returns storage: 'error' & never leaks key & enforces rate limit
      process.env.NODE_ENV = 'production';
      process.env.SUPABASE_URL = 'https://abc.supabase.co';
      process.env.SUPABASE_SERVICE_ROLE_KEY = secretForTest;
      process.env.SUPABASE_BUCKET = 'drandee_media';
      const { createLimiter } = require('../utils/rateLimiters');
      const errApp = express();
      errApp.use(
        '/api/health',
        healthRoutes(null, null, {
          runStorageDoctor: async () => diagInvalidPath,
          storageLimiter: createLimiter({
            windowMs: 60 * 1000,
            limit: 30,
            keyPrefix: 'test_hs_' + Date.now(),
            perUser: false,
          }),
        })
      );
      const errRes = await request(errApp).get('/api/health/storage');
      assert.strictEqual(errRes.status, 200);
      assert.deepStrictEqual(errRes.body, {
        storage: 'error',
        keyRole: 'service_role',
        bucket: 'drandee_media',
        urlOrigin: 'https://abc.supabase.co',
        urlPath: '',
        putStatus: 400,
        getStatus: 400,
        detectedReason: 'BAD_URL_OR_BUCKET',
      });
      assert.strictEqual(JSON.stringify(errRes.body).includes(secretForTest), false);

      for (let i = 0; i < 29; i += 1) {
        const r = await request(errApp).get('/api/health/storage');
        assert.strictEqual(r.status, 200);
      }
      const rateLimited = await request(errApp).get('/api/health/storage');
      assert.strictEqual(rateLimited.status, 429);
      console.log('PASS 7: 400 Invalid path -> BAD_URL_OR_BUCKET, 3-cause log, /api/health/storage=error, 30/min rate limit');
    }

    // 8. Mock 400 'Bucket not found' -> BUCKET_NOT_FOUND
    {
      restoreEnv();
      const errs = [];
      const diagBucketMissing = await runStorageDoctor({
        supabaseUrl: 'https://abc.supabase.co',
        supabaseServiceRoleKey: 'sb_secret_bucket_missing_xyz',
        bucket: 'drandee_media',
        logger: { log: () => {}, warn: () => {}, error: (...a) => errs.push(a.join(' ')) },
        createClientFn: () => ({
          storage: {
            from: () => ({
              list: async () => ({ data: null, error: { message: 'Bucket not found', statusCode: 400 } }),
              upload: async () => ({ data: null, error: { message: 'Bucket not found', statusCode: 400 } }),
              getPublicUrl: () => ({ data: { publicUrl: 'https://abc.supabase.co/storage/v1/object/public/drandee_media/health/check.txt' } }),
            }),
          },
        }),
        fetchImpl: async () => ({
          status: 400,
          ok: false,
          text: async () => '{"statusCode":"404","error":"Bucket not found","message":"Bucket not found"}',
        }),
      });
      assert.strictEqual(diagBucketMissing.putStatus, 400);
      assert.strictEqual(diagBucketMissing.detectedReason, 'BUCKET_NOT_FOUND');
      assert(errs.some((e) => e.includes('Bucket not found')));
      console.log('PASS 8: mock 400 Bucket not found -> BUCKET_NOT_FOUND');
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

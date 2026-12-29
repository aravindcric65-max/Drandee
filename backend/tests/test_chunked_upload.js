'use strict';

const assert = require('assert');
const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const request = require('supertest');

const {
  createChunkedUploadRouter,
  toMediaUserUuid,
  CHUNK_SIZE_BYTES,
  MAX_FILE_BYTES,
  MAX_DURATION_MS,
} = require('../routes/chunkedUpload');
const { createSupabaseStorageAdapter, runStartupStorageCheck } = require('../lib/storageSupabase');
const { assertStorageConfigured } = require('../lib/storage');

function makeJwt(role = 'service_role') {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const pay = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url');
  return `${hdr}.${pay}.mock_signature_token`;
}

const BACKEND_ROOT = path.resolve(__dirname, '..');

/**
 * Minimal in-memory SQL store for upload_sessions and media matching Neon DB constraints.
 */
function createMockDb() {
  const uploadSessions = [];
  const mediaRows = [];

  const pool = {
    uploadSessions,
    mediaRows,
    async query(sql, params = []) {
      const norm = String(sql).replace(/\s+/g, ' ').trim();

      // Auth middleware user lookup
      if (/FROM users WHERE firebase_uid = \$1/i.test(norm)) {
        return { rows: [{ id: 707, role: 'user', account_status: 'ACTIVE' }] };
      }

      // Dedupe lookup in media
      if (/SELECT id, video_url, thumbnail_url FROM media WHERE user_id = \$1 AND checksum = \$2 AND upload_status = 'ready'/i.test(norm)) {
        const [userUuid, checksum] = params;
        const found = mediaRows.find(
          (m) => m.user_id === userUuid && m.checksum === checksum && m.upload_status === 'ready'
        );
        return { rows: found ? [{ id: found.id, video_url: found.video_url, thumbnail_url: found.thumbnail_url }] : [] };
      }

      // Open session count
      if (/SELECT COUNT\(\*\)::int AS open_count, MIN\(expires_at\) AS earliest_expires FROM upload_sessions/i.test(norm)) {
        const [userId, nowDate] = params;
        const nowMs = new Date(nowDate).getTime();
        const open = uploadSessions.filter(
          (s) =>
            String(s.user_id) === String(userId) &&
            s.status === 'open' &&
            new Date(s.expires_at).getTime() > nowMs
        );
        const earliest = open.reduce((min, s) => {
          const ts = new Date(s.expires_at).getTime();
          return min === null || ts < min ? ts : min;
        }, null);
        return {
          rows: [{
            open_count: open.length,
            earliest_expires: earliest ? new Date(earliest) : null,
          }],
        };
      }

      // Insert upload_session
      if (/INSERT INTO upload_sessions/i.test(norm)) {
        const [
          public_id,
          user_id,
          file_name,
          media_type,
          size_bytes,
          file_size,
          checksum,
          chunks_total,
          expires_at,
        ] = params;
        const row = {
          id: crypto.randomUUID(),
          public_id,
          user_id,
          file_name,
          media_type,
          size_bytes,
          file_size,
          checksum,
          chunks_total,
          chunks_done: 0,
          media_id: null,
          status: 'open',
          expires_at,
          created_at: new Date(),
          updated_at: new Date(),
        };
        uploadSessions.push(row);
        return { rows: [{ public_id, chunks_total, expires_at }] };
      }

      // Load session by public_id
      if (/FROM upload_sessions WHERE public_id = \$1/i.test(norm)) {
        const [publicId] = params;
        const found = uploadSessions.find((s) => s.public_id === publicId);
        return { rows: found ? [{ ...found }] : [] };
      }

      // Mark expired
      if (/UPDATE upload_sessions SET status = 'expired'/i.test(norm)) {
        const [publicId] = params;
        const found = uploadSessions.find((s) => s.public_id === publicId);
        if (found) {
          found.status = 'expired';
          found.updated_at = new Date();
        }
        return { rows: [] };
      }

      // Update chunks_done
      if (/UPDATE upload_sessions SET chunks_done = \$1, updated_at = NOW\(\) WHERE public_id = \$2/i.test(norm)) {
        const [chunksDone, publicId, userId] = params;
        const found = uploadSessions.find(
          (s) => s.public_id === publicId && String(s.user_id) === String(userId)
        );
        if (found) {
          found.chunks_done = chunksDone;
          found.updated_at = new Date();
        }
        return { rows: [] };
      }

      // Insert media
      if (/INSERT INTO media/i.test(norm)) {
        const [
          id,
          user_id,
          media_id,
          video_url,
          thumbnail_url,
          mime_type,
          size_bytes,
          file_size,
          checksum,
          width,
          height,
          duration_ms,
          duration,
        ] = params;
        const row = {
          id,
          user_id,
          media_id,
          video_url,
          thumbnail_url,
          upload_status: 'ready',
          status: 'ready',
          mime_type,
          size_bytes,
          file_size,
          checksum,
          width,
          height,
          duration_ms,
          duration,
          created_at: new Date(),
          updated_at: new Date(),
        };
        mediaRows.push(row);
        return { rows: [{ id, video_url, thumbnail_url }] };
      }

      // Update upload_sessions complete
      if (/UPDATE upload_sessions SET status = 'complete'/i.test(norm)) {
        const [mediaId, chunksTotal, storageUrl, publicId, userId] = params;
        const found = uploadSessions.find(
          (s) => s.public_id === publicId && String(s.user_id) === String(userId)
        );
        if (found) {
          found.status = 'complete';
          found.media_id = mediaId;
          found.chunks_done = chunksTotal;
          found.storage_url = storageUrl;
          found.updated_at = new Date();
        }
        return { rows: [] };
      }

      // Update upload_sessions aborted
      if (/UPDATE upload_sessions SET status = 'aborted'/i.test(norm)) {
        const [publicId, userId] = params;
        const found = uploadSessions.find(
          (s) => s.public_id === publicId && String(s.user_id) === String(userId)
        );
        if (found) {
          found.status = 'aborted';
          found.updated_at = new Date();
        }
        return { rows: [] };
      }

      throw new Error(`Unhandled SQL in mock DB: ${norm}`);
    },
  };

  return pool;
}

function makeTestApp({ pool, uploadDir, clockRef }) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(
    '/media',
    express.static(uploadDir, {
      immutable: true,
      maxAge: '365d',
      setHeaders(res) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    })
  );

  const authStub = (req, res, next) => {
    const headerUser = req.headers['x-test-user-id'];
    if (headerUser === 'none') {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }
    req.auth = {
      userId: headerUser ? Number(headerUser) : 42,
      role: 'user',
      accountStatus: 'ACTIVE',
    };
    return next();
  };

  app.use(
    '/api/upload',
    createChunkedUploadRouter(pool, {
      authMiddleware: authStub,
      uploadDir,
      now: () => clockRef.now,
    })
  );

  return app;
}

async function runTests() {
  console.log('\n=== Phase 1 Chunked Upload API Tests ===\n');
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'drandee-upload-test-'));

  try {
    // 1. Auth required + init rejects >100MB and bad mime
    {
      const pool = createMockDb();
      const clockRef = { now: 1_700_000_000_000 };
      const app = makeTestApp({ pool, uploadDir: tmpDir, clockRef });

      const noAuth = await request(app)
        .post('/api/upload/init')
        .set('x-test-user-id', 'none')
        .send({ fileName: 'a.mp4', sizeBytes: 1024, mimeType: 'video/mp4', chunksTotal: 1 });
      assert.strictEqual(noAuth.status, 401);

      const tooBig = await request(app).post('/api/upload/init').send({
        fileName: 'huge.mp4',
        sizeBytes: MAX_FILE_BYTES + 1,
        mimeType: 'video/mp4',
        checksum: 'sha-big',
        chunksTotal: 21,
      });
      assert.strictEqual(MAX_FILE_BYTES, 52428800, 'default max file size must be 50MB');
      assert.strictEqual(MAX_DURATION_MS, 90000, 'default max duration must be 90s');
      assert.strictEqual(tooBig.status, 413);
      assert.strictEqual(tooBig.body.code, 'FILE_TOO_LARGE');

      const over50mb = await request(app).post('/api/upload/init').send({
        fileName: 'over50.mp4',
        sizeBytes: 52428801,
        mimeType: 'video/mp4',
        checksum: 'sha-50mb',
        chunksTotal: 11,
      });
      assert.strictEqual(over50mb.status, 413);
      assert.strictEqual(over50mb.body.code, 'FILE_TOO_LARGE');

      const badMime = await request(app).post('/api/upload/init').send({
        fileName: 'doc.pdf',
        sizeBytes: 2048,
        mimeType: 'application/pdf',
        checksum: 'sha-bad',
        chunksTotal: 1,
      });
      assert.strictEqual(badMime.status, 415);

      const badMimeImg = await request(app).post('/api/upload/init').send({
        fileName: 'pic.jpg',
        sizeBytes: 2048,
        mimeType: 'image/jpeg',
        checksum: 'sha-img',
        chunksTotal: 1,
      });
      assert.strictEqual(badMimeImg.status, 415);
      console.log('PASS 1: auth guard, >50MB (413 FILE_TOO_LARGE), and unsupported mime (415)');
    }

    // 2. 4th upload in a minute -> 429
    {
      const pool = createMockDb();
      const clockRef = { now: 1_700_000_000_000 };
      const app = makeTestApp({ pool, uploadDir: tmpDir, clockRef });

      for (let i = 1; i <= 3; i += 1) {
        const res = await request(app).post('/api/upload/init').send({
          fileName: `clip-${i}.mp4`,
          sizeBytes: 1024,
          mimeType: 'video/mp4',
          checksum: `min-cs-${i}`,
          chunksTotal: 1,
        });
        assert.strictEqual(res.status, 200, `init #${i} in minute should pass`);
        // Cancel immediately so we don't hit 2 concurrent open sessions limit before 4th in minute
        const cancelRes = await request(app).post(`/api/upload/${res.body.publicId}/cancel`);
        assert.strictEqual(cancelRes.status, 200);
        clockRef.now += 5000;
      }

      const fourthMin = await request(app).post('/api/upload/init').send({
        fileName: 'clip-4.mp4',
        sizeBytes: 1024,
        mimeType: 'video/mp4',
        checksum: 'min-cs-4',
        chunksTotal: 1,
      });
      assert.strictEqual(fourthMin.status, 429);
      assert(Number(fourthMin.body.retryAfter) >= 1, '429 must include positive retryAfter');
      assert(Number(fourthMin.headers['retry-after']) >= 1, '429 must set Retry-After header');
      console.log('PASS 2: 4th upload in a minute -> 429 with retryAfter');
    }

    // 3. 6th upload in a day -> 429 (and resets after 24h)
    {
      const pool = createMockDb();
      const clockRef = { now: 1_700_000_000_000 };
      const app = makeTestApp({ pool, uploadDir: tmpDir, clockRef });

      for (let i = 1; i <= 5; i += 1) {
        const res = await request(app).post('/api/upload/init').send({
          fileName: `day-${i}.webm`,
          sizeBytes: 2048,
          mimeType: 'video/webm',
          checksum: `day-cs-${i}`,
          chunksTotal: 1,
        });
        assert.strictEqual(res.status, 200, `day upload #${i} should pass`);
        await request(app).post(`/api/upload/${res.body.publicId}/cancel`);
        // Space each upload by 2 minutes so 3/min never triggers
        clockRef.now += 120 * 1000;
      }

      const sixthDay = await request(app).post('/api/upload/init').send({
        fileName: 'day-6.mp4',
        sizeBytes: 2048,
        mimeType: 'video/mp4',
        checksum: 'day-cs-6',
        chunksTotal: 1,
      });
      assert.strictEqual(sixthDay.status, 429);
      assert.strictEqual(sixthDay.body.code, 'RATE_LIMITED_DAY');
      assert(Number(sixthDay.body.retryAfter) >= 1, '6th/day 429 must include retryAfter');

      // Advance clock past 24h window -> succeeds again
      clockRef.now += 24 * 60 * 60 * 1000 + 1000;
      const afterDay = await request(app).post('/api/upload/init').send({
        fileName: 'day-next.mp4',
        sizeBytes: 2048,
        mimeType: 'video/mp4',
        checksum: 'day-cs-next',
        chunksTotal: 1,
      });
      assert.strictEqual(afterDay.status, 200);
      console.log('PASS 3: 6th upload in a day -> 429 with retryAfter (resets after 24h)');
    }

    // 4. 3rd concurrent open session -> 429
    {
      const pool = createMockDb();
      const clockRef = { now: 1_700_000_000_000 };
      const app = makeTestApp({ pool, uploadDir: tmpDir, clockRef });

      const s1 = await request(app).post('/api/upload/init').send({
        fileName: 'open-1.mov',
        sizeBytes: 1000,
        mimeType: 'video/quicktime',
        checksum: 'open-cs-1',
        chunksTotal: 1,
      });
      const s2 = await request(app).post('/api/upload/init').send({
        fileName: 'open-2.mov',
        sizeBytes: 1000,
        mimeType: 'video/quicktime',
        checksum: 'open-cs-2',
        chunksTotal: 1,
      });
      assert.strictEqual(s1.status, 200);
      assert.strictEqual(s2.status, 200);

      // Move forward 65s so per-min limit isn't the blocker; 2 sessions are still open
      clockRef.now += 65 * 1000;
      const s3 = await request(app).post('/api/upload/init').send({
        fileName: 'open-3.mp4',
        sizeBytes: 1000,
        mimeType: 'video/mp4',
        checksum: 'open-cs-3',
        chunksTotal: 1,
      });
      assert.strictEqual(s3.status, 429);
      assert.strictEqual(s3.body.code, 'TOO_MANY_OPEN_SESSIONS');
      assert(Number(s3.body.retryAfter) >= 1);

      // Cancel s1 -> opens a slot
      await request(app).post(`/api/upload/${s1.body.publicId}/cancel`);
      const s3Retry = await request(app).post('/api/upload/init').send({
        fileName: 'open-3.mp4',
        sizeBytes: 1000,
        mimeType: 'video/mp4',
        checksum: 'open-cs-3',
        chunksTotal: 1,
      });
      assert.strictEqual(s3Retry.status, 200);
      console.log('PASS 4: 3rd concurrent open session -> 429 (recovered after cancel)');
    }

    // 5. Chunk resume idempotency, missing chunks (409 MISSING_CHUNKS), duration >180s (422), complete, /media static headers, dedupe
    {
      const pool = createMockDb();
      const clockRef = { now: 1_700_000_000_000 };
      const app = makeTestApp({ pool, uploadDir: tmpDir, clockRef });

      const initRes = await request(app).post('/api/upload/init').send({
        fileName: 'skate-clip.mp4',
        sizeBytes: 12,
        mimeType: 'video/mp4',
        checksum: 'abc123checksum',
        chunksTotal: 2,
      });
      assert.strictEqual(initRes.status, 200);
      assert.strictEqual(initRes.body.chunkSize, CHUNK_SIZE_BYTES);
      assert.strictEqual(initRes.body.chunksTotal, 2);
      const { publicId } = initRes.body;

      // Upload chunk 0 (initial stale bytes)
      const c0First = await request(app)
        .put(`/api/upload/${publicId}/chunk?index=0`)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('STALE!'));
      assert.strictEqual(c0First.status, 200);
      assert.deepStrictEqual(c0First.body, { received: 0, chunksDone: 1 });

      // Re-upload chunk 0 (resume / overwrite idempotent, NO double count!)
      const c0Retry = await request(app)
        .put(`/api/upload/${publicId}/chunk?index=0`)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('HELLO_'));
      assert.strictEqual(c0Retry.status, 200);
      assert.deepStrictEqual(c0Retry.body, { received: 0, chunksDone: 1 });

      // Complete without chunk 1 -> 409 MISSING_CHUNKS
      const missingRes = await request(app)
        .post(`/api/upload/${publicId}/complete`)
        .send({ durationMs: 12000, width: 1280, height: 720 });
      assert.strictEqual(missingRes.status, 409);
      assert.strictEqual(missingRes.body.code, 'MISSING_CHUNKS');
      assert.deepStrictEqual(missingRes.body.missingChunks, [1]);

      // Upload chunk 1
      const c1Res = await request(app)
        .put(`/api/upload/${publicId}/chunk?index=1`)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('WORLD!'));
      assert.strictEqual(c1Res.status, 200);
      assert.deepStrictEqual(c1Res.body, { received: 1, chunksDone: 2 });

      // Check GET /:publicId/status
      const statusRes = await request(app).get(`/api/upload/${publicId}/status`);
      assert.strictEqual(statusRes.status, 200);
      assert.strictEqual(statusRes.body.status, 'open');
      assert.strictEqual(statusRes.body.chunksDone, 2);
      assert.strictEqual(statusRes.body.chunksTotal, 2);
      assert(statusRes.body.expiresAt);

      // Complete with duration > 90s -> 422 DURATION_TOO_LONG
      const tooLongRes = await request(app)
        .post(`/api/upload/${publicId}/complete`)
        .send({ durationMs: 90001, width: 1280, height: 720 });
      assert.strictEqual(tooLongRes.status, 422);
      assert.strictEqual(tooLongRes.body.code, 'DURATION_TOO_LONG');

      // Tiny 1x1 transparent PNG data URL
      const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const completeRes = await request(app)
        .post(`/api/upload/${publicId}/complete`)
        .send({
          durationMs: 15000,
          width: 1280,
          height: 720,
          thumbnailDataUrl: `data:image/png;base64,${pngBase64}`,
        });
      assert.strictEqual(completeRes.status, 200);
      assert(completeRes.body.mediaId, 'complete should return mediaId');
      assert(completeRes.body.videoUrl.startsWith('/media/'), 'videoUrl must start with /media/');
      assert(completeRes.body.thumbnailUrl.startsWith('/media/'), 'thumbnailUrl must start with /media/');

      // Temp chunk folder removed
      assert.strictEqual(fs.existsSync(path.join(tmpDir, publicId)), false, 'temp chunk dir must be removed');

      // Served statically at /media with Cache-Control: public, max-age=31536000, immutable
      const servedVideo = await request(app).get(completeRes.body.videoUrl);
      assert.strictEqual(servedVideo.status, 200);
      assert.strictEqual(
        servedVideo.headers['cache-control'],
        'public, max-age=31536000, immutable'
      );
      assert.strictEqual(servedVideo.body.toString('utf8'), 'HELLO_WORLD!');

      const servedThumb = await request(app).get(completeRes.body.thumbnailUrl);
      assert.strictEqual(servedThumb.status, 200);
      assert.strictEqual(
        servedThumb.headers['cache-control'],
        'public, max-age=31536000, immutable'
      );

      // Dedupe on same (user, checksum) -> returns existing media without creating a new session
      const sessionCountBefore = pool.uploadSessions.length;
      const dedupeRes = await request(app).post('/api/upload/init').send({
        fileName: 'skate-clip-copy.mp4',
        sizeBytes: 12,
        mimeType: 'video/mp4',
        checksum: 'abc123checksum',
        chunksTotal: 2,
      });
      assert.strictEqual(dedupeRes.status, 200);
      assert.strictEqual(dedupeRes.body.dedupe, true);
      assert.strictEqual(dedupeRes.body.mediaId, completeRes.body.mediaId);
      assert.strictEqual(dedupeRes.body.videoUrl, completeRes.body.videoUrl);
      assert.strictEqual(pool.uploadSessions.length, sessionCountBefore);

      // Different user with same checksum does NOT dedupe
      const otherUserInit = await request(app)
        .post('/api/upload/init')
        .set('x-test-user-id', '99')
        .send({
          fileName: 'skate-clip.mp4',
          sizeBytes: 12,
          mimeType: 'video/mp4',
          checksum: 'abc123checksum',
          chunksTotal: 1,
        });
      assert.strictEqual(otherUserInit.status, 200);
      assert(!otherUserInit.body.dedupe);

      // Other user cannot access user 42's session (403)
      const forbiddenStatus = await request(app)
        .get(`/api/upload/${publicId}/status`)
        .set('x-test-user-id', '99');
      assert.strictEqual(forbiddenStatus.status, 403);

      // Status reflects complete
      const finalStatus = await request(app).get(`/api/upload/${publicId}/status`);
      assert.strictEqual(finalStatus.status, 200);
      assert.strictEqual(finalStatus.body.status, 'complete');
      assert.strictEqual(toMediaUserUuid(42), toMediaUserUuid('42'));

      console.log('PASS 5: chunk idempotency, 409 MISSING_CHUNKS, 422 DURATION_TOO_LONG (>90s), streaming complete, /media cache headers, dedupe, status');
    }

    // 6. Real backend/app.js mount + real authMiddleware + /media static header + /api/upload/init + cancel check
    {
      const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
      const firebasePath = require.resolve(path.join(BACKEND_ROOT, 'config', 'firebase.js'));
      const uploadPath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'upload.js'));
      const chunkedPath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'chunkedUpload.js'));
      const appPath = require.resolve(path.join(BACKEND_ROOT, 'app.js'));
      const dbPath = require.resolve(path.join(BACKEND_ROOT, 'config', 'database.js'));

      const origAuth = require.cache[authPath];
      const origFirebase = require.cache[firebasePath];
      const origUpload = require.cache[uploadPath];
      const origChunked = require.cache[chunkedPath];
      const origDb = require.cache[dbPath];
      const origApp = require.cache[appPath];

      const mockDb = createMockDb();
      const fakeDbMod = new Module(dbPath);
      fakeDbMod.filename = dbPath;
      fakeDbMod.loaded = true;
      fakeDbMod.exports = { pool: mockDb };

      const fakeFirebaseMod = new Module(firebasePath);
      fakeFirebaseMod.filename = firebasePath;
      fakeFirebaseMod.loaded = true;
      fakeFirebaseMod.exports = {
        getAuth: () => ({
          verifyIdToken: async (tok) => {
            if (tok !== 'valid-test-token') throw new Error('invalid token');
            return { uid: 'fb-uid-707' };
          },
        }),
      };

      require.cache[dbPath] = fakeDbMod;
      require.cache[firebasePath] = fakeFirebaseMod;
      delete require.cache[authPath];
      delete require.cache[chunkedPath];
      delete require.cache[uploadPath];
      delete require.cache[appPath];

      let realApp;
      try {
        realApp = require(appPath);
      } finally {
        if (origAuth) require.cache[authPath] = origAuth; else delete require.cache[authPath];
        if (origFirebase) require.cache[firebasePath] = origFirebase; else delete require.cache[firebasePath];
        if (origUpload) require.cache[uploadPath] = origUpload; else delete require.cache[uploadPath];
        if (origChunked) require.cache[chunkedPath] = origChunked; else delete require.cache[chunkedPath];
        if (origDb) require.cache[dbPath] = origDb; else delete require.cache[dbPath];
        if (origApp) require.cache[appPath] = origApp; else delete require.cache[appPath];
      }

      const resUnauth = await request(realApp).post('/api/upload/init').send({
        fileName: 'app-mount.mp4',
        sizeBytes: 100,
        mimeType: 'video/mp4',
        chunksTotal: 1,
      });
      assert.strictEqual(resUnauth.status, 401);

      const resInit = await request(realApp)
        .post('/api/upload/init')
        .set('Authorization', 'Bearer valid-test-token')
        .send({
          fileName: 'app-mount.mp4',
          sizeBytes: 100,
          mimeType: 'video/mp4',
          checksum: 'app-mount-cs',
          chunksTotal: 1,
        });
      assert.strictEqual(resInit.status, 200);
      const { publicId } = resInit.body;

      const resChunk = await request(realApp)
        .put(`/api/upload/${publicId}/chunk?index=0`)
        .set('Authorization', 'Bearer valid-test-token')
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('APP_BYTES'));
      assert.strictEqual(resChunk.status, 200);

      const resCancel = await request(realApp)
        .post(`/api/upload/${publicId}/cancel`)
        .set('Authorization', 'Bearer valid-test-token');
      assert.strictEqual(resCancel.status, 200);
      assert.strictEqual(resCancel.body.status, 'aborted');

      const realUploadsDir = path.join(BACKEND_ROOT, 'uploads');
      assert.strictEqual(fs.existsSync(path.join(realUploadsDir, publicId)), false, 'cancel must remove temp chunk dir');

      const resStatusAfterCancel = await request(realApp)
        .get(`/api/upload/${publicId}/status`)
        .set('Authorization', 'Bearer valid-test-token');
      assert.strictEqual(resStatusAfterCancel.status, 200);
      assert.strictEqual(resStatusAfterCancel.body.status, 'aborted');

      // Also verify static /media serving directly on app.js
      const staticTestFile = `test-static-${crypto.randomUUID()}.mp4`;
      const staticTestPath = path.join(realUploadsDir, staticTestFile);
      await fs.promises.writeFile(staticTestPath, Buffer.from('STATIC_VIDEO_OK'));
      try {
        const resStatic = await request(realApp).get(`/media/${staticTestFile}`);
        assert.strictEqual(resStatic.status, 200);
        assert.strictEqual(resStatic.headers['cache-control'], 'public, max-age=31536000, immutable');
      } finally {
        await fs.promises.unlink(staticTestPath).catch(() => {});
      }

      console.log('PASS 6: real app.js /api/upload mount, /media static Cache-Control, and /cancel cleanup');
    }

    // 7. Supabase Storage adapter (/complete uploads video stream + thumb, saves public URL, deletes temp dir)
    {
      const supaPkgPath = require.resolve('@supabase/supabase-js');
      const origSupa = require.cache[supaPkgPath];

      const uploadCalls = [];
      const removeCalls = [];
      const clientInitCalls = [];
      const MOCK_BASE = 'https://mockproj.supabase.co/storage/v1/object/public/drandee-media';

      async function consumeStreamOrBuffer(body) {
        if (Buffer.isBuffer(body)) return Buffer.from(body);
        if (body && typeof body.on === 'function') {
          const chunks = [];
          for await (const chunk of body) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          return Buffer.concat(chunks);
        }
        return Buffer.alloc(0);
      }

      let failVideoUpload = false;
      let failVideo403 = false;
      let failThumbUpload = false;
      let diagPublicStatus = 200;
      let diagListError = null;

      const fakeSupabaseMod = new Module(supaPkgPath);
      fakeSupabaseMod.filename = supaPkgPath;
      fakeSupabaseMod.loaded = true;
      fakeSupabaseMod.exports = {
        createClient(url, key, cfg) {
          clientInitCalls.push({ url, key, cfg });
          return {
            storage: {
              from(bucket) {
                return {
                  async list() {
                    if (diagListError) return { data: null, error: { message: diagListError } };
                    return { data: [], error: null };
                  },
                  async upload(objectPath, body, opts) {
                    const bytes = await consumeStreamOrBuffer(body);
                    uploadCalls.push({
                      bucket,
                      objectPath,
                      opts,
                      byteLength: bytes.length,
                      textPreview: bytes.toString('utf8', 0, Math.min(bytes.length, 32)),
                    });
                    if (objectPath.startsWith('videos/') && failVideo403) {
                      return { data: null, error: { message: 'new row violates row-level security', statusCode: '403' } };
                    }
                    if (objectPath.startsWith('videos/') && failVideoUpload) {
                      return { data: null, error: { message: 'Supabase outage', status: 503 } };
                    }
                    if (objectPath.startsWith('thumbs/') && failThumbUpload) {
                      return { data: null, error: { message: 'Thumb rejected', status: 500 } };
                    }
                    return { data: { path: objectPath }, error: null };
                  },
                  getPublicUrl(objectPath) {
                    return { data: { publicUrl: `${MOCK_BASE}/${objectPath}` } };
                  },
                  async remove(keys) {
                    removeCalls.push({ bucket, keys });
                    return { data: [], error: null };
                  },
                };
              },
            },
          };
        },
      };

      require.cache[supaPkgPath] = fakeSupabaseMod;
      try {
        const serviceJwt = makeJwt('service_role');
        const storage = createSupabaseStorageAdapter({
          supabaseUrl: 'https://mockproj.supabase.co',
          supabaseServiceRoleKey: serviceJwt,
          bucket: 'drandee-media',
          fetchImpl: async () => ({ status: diagPublicStatus, ok: diagPublicStatus === 200 }),
        });

        assert.strictEqual(clientInitCalls.length, 1);
        assert.strictEqual(clientInitCalls[0].url, 'https://mockproj.supabase.co');
        assert.deepStrictEqual(clientInitCalls[0].cfg, { auth: { persistSession: false } });

        const pool = createMockDb();
        const clockRef = { now: 1_700_000_000_000 };
        const app = express();
        app.use(express.json({ limit: '1mb' }));
        app.use(
          '/api/upload',
          createChunkedUploadRouter(pool, {
            uploadDir: tmpDir,
            storage,
            adminUids: 'admin-uid-1',
            now: () => clockRef.now,
            authMiddleware: (req, res, next) => {
              req.auth = { firebaseUid: 'admin-uid-1', userId: 42, role: 'user', accountStatus: 'ACTIVE' };
              return next();
            },
          })
        );

        const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

        // 7a. Success: upload called twice (video stream + thumb), media.video_url equals mocked publicUrl, chunk dir deleted
        const initOk = await request(app).post('/api/upload/init').send({
          fileName: 'supa-ok.mp4',
          sizeBytes: 12,
          mimeType: 'video/mp4',
          checksum: 'supa-cs-ok',
          chunksTotal: 2,
        });
        assert.strictEqual(initOk.status, 200);
        const pubOk = initOk.body.publicId;

        await request(app).put(`/api/upload/${pubOk}/chunk?index=0`).set('Content-Type', 'application/octet-stream').send(Buffer.from('HELLO_'));
        await request(app).put(`/api/upload/${pubOk}/chunk?index=1`).set('Content-Type', 'application/octet-stream').send(Buffer.from('SUPA!!'));

        const completeOk = await request(app)
          .post(`/api/upload/${pubOk}/complete`)
          .send({
            durationMs: 15000,
            width: 720,
            height: 1280,
            thumbnailDataUrl: `data:image/png;base64,${pngBase64}`,
          });
        assert.strictEqual(completeOk.status, 200);
        assert.strictEqual(uploadCalls.length, 2, 'upload must be called twice (video + thumb)');
        assert(uploadCalls[0].objectPath.startsWith(`videos/${toMediaUserUuid(42)}/`));
        assert(uploadCalls[0].objectPath.endsWith('.mp4'));
        assert.strictEqual(uploadCalls[0].opts.contentType, 'video/mp4');
        assert.strictEqual(uploadCalls[0].opts.upsert, false);
        assert.strictEqual(uploadCalls[0].opts.cacheControl, '31536000');
        assert.strictEqual(uploadCalls[0].textPreview, 'HELLO_SUPA!!');
        assert(uploadCalls[1].objectPath.startsWith(`thumbs/${toMediaUserUuid(42)}/`));
        assert(uploadCalls[1].objectPath.endsWith('.jpg'));
        assert.strictEqual(uploadCalls[1].opts.contentType, 'image/jpeg');

        assert.strictEqual(pool.mediaRows.length, 1);
        assert.strictEqual(pool.mediaRows[0].video_url, `${MOCK_BASE}/${uploadCalls[0].objectPath}`);
        assert.strictEqual(completeOk.body.videoUrl, pool.mediaRows[0].video_url);
        assert.strictEqual(pool.mediaRows[0].thumbnail_url, `${MOCK_BASE}/${uploadCalls[1].objectPath}`);
        assert.strictEqual(completeOk.body.thumbnailUrl, pool.mediaRows[0].thumbnail_url);
        assert.strictEqual(fs.existsSync(path.join(tmpDir, pubOk)), false, 'temp chunk dir must be removed after success');

        console.log('PASS 7: Supabase storage uploads video+thumb, saves public URLs, deletes temp chunk dir');

        // 7b. Storage failure on video -> 502 STORAGE_UPLOAD_FAILED, NO media row, chunks retained so retry succeeds
        uploadCalls.length = 0;
        const initFail = await request(app).post('/api/upload/init').send({
          fileName: 'supa-fail.mp4',
          sizeBytes: 12,
          mimeType: 'video/mp4',
          checksum: 'supa-cs-fail',
          chunksTotal: 2,
        });
        assert.strictEqual(initFail.status, 200);
        const pubFail = initFail.body.publicId;
        await request(app).put(`/api/upload/${pubFail}/chunk?index=0`).set('Content-Type', 'application/octet-stream').send(Buffer.from('RETRY_'));
        await request(app).put(`/api/upload/${pubFail}/chunk?index=1`).set('Content-Type', 'application/octet-stream').send(Buffer.from('BYTES!'));

        failVideoUpload = true;
        const mediaCountBeforeFail = pool.mediaRows.length;
        const res502 = await request(app).post(`/api/upload/${pubFail}/complete`).send({ durationMs: 10000 });
        assert.strictEqual(res502.status, 502);
        assert.strictEqual(res502.body.code, 'STORAGE_UPLOAD_FAILED');
        assert.strictEqual(pool.mediaRows.length, mediaCountBeforeFail, 'NO media row may be created on storage failure');
        assert.strictEqual(fs.existsSync(path.join(tmpDir, pubFail, '0.part')), true, 'chunk 0.part must be retained for retry');
        assert.strictEqual(fs.existsSync(path.join(tmpDir, pubFail, '1.part')), true, 'chunk 1.part must be retained for retry');

        // Retry after storage recovers -> 200 OK
        failVideoUpload = false;
        const retryOk = await request(app).post(`/api/upload/${pubFail}/complete`).send({ durationMs: 10000 });
        assert.strictEqual(retryOk.status, 200);
        assert.strictEqual(fs.existsSync(path.join(tmpDir, pubFail)), false);
        console.log('PASS 8: storage failure -> 502 STORAGE_UPLOAD_FAILED, no media row, chunks retained & retry succeeds');

        // 7b-ii. Mocked 403 from Supabase -> 502 with reason 'PERMISSION_DENIED' & chunks retained
        clockRef.now += 65 * 1000;
        const init403 = await request(app).post('/api/upload/init').send({
          fileName: 'supa-403.mp4',
          sizeBytes: 6,
          mimeType: 'video/mp4',
          checksum: 'supa-cs-403',
          chunksTotal: 1,
        });
        assert.strictEqual(init403.status, 200);
        const pub403 = init403.body.publicId;
        await request(app).put(`/api/upload/${pub403}/chunk?index=0`).set('Content-Type', 'application/octet-stream').send(Buffer.from('403VID'));

        failVideo403 = true;
        const res403 = await request(app).post(`/api/upload/${pub403}/complete`).send({ durationMs: 8000 });
        failVideo403 = false;
        assert.strictEqual(res403.status, 502);
        assert.strictEqual(res403.body.code, 'STORAGE_UPLOAD_FAILED');
        assert.strictEqual(res403.body.reason, 'PERMISSION_DENIED');
        assert.strictEqual(fs.existsSync(path.join(tmpDir, pub403, '0.part')), true, 'chunks must remain after 403');
        console.log('PASS 8b: mocked 403 surfaces as 502 with reason PERMISSION_DENIED');

        // 7b-iii. Startup self-check logs OK / FAILED / Bucket is private, and GET /api/upload/_diag returns diagnostics without keys
        const logs = [];
        const errs = [];
        const testLogger = {
          log: (...a) => logs.push(a.join(' ')),
          error: (...a) => errs.push(a.join(' ')),
        };

        await runStartupStorageCheck({
          supabaseUrl: 'https://mockproj.supabase.co',
          supabaseServiceRoleKey: serviceJwt,
          bucket: 'drandee-media',
          logger: testLogger,
          fetchImpl: async () => ({ status: 200, ok: true }),
        });
        assert(logs.some((l) => l.includes('✅ Supabase storage OK')));

        diagListError = 'Access denied';
        await runStartupStorageCheck({
          supabaseUrl: 'https://mockproj.supabase.co',
          supabaseServiceRoleKey: serviceJwt,
          bucket: 'drandee-media',
          logger: testLogger,
          fetchImpl: async () => ({ status: 403, ok: false }),
        });
        diagListError = null;
        assert(errs.some((l) => l.includes('❌ Supabase storage FAILED')));
        assert(errs.some((l) => l.includes('❌ Bucket is private — set drandee-media to Public')));

        const diagRes = await request(app).get('/api/upload/_diag');
        assert.strictEqual(diagRes.status, 200);
        assert.deepStrictEqual(
          Object.keys(diagRes.body).sort(),
          ['bucket', 'canRead', 'canWrite', 'configured', 'detectedReason', 'keyRole', 'publicUrlOk']
        );
        assert.strictEqual(diagRes.body.bucket, 'drandee-media');
        assert.strictEqual(diagRes.body.configured, true);
        assert.strictEqual(diagRes.body.canWrite, true);
        assert.strictEqual(diagRes.body.canRead, true);
        assert.strictEqual(diagRes.body.publicUrlOk, true);
        assert.strictEqual(diagRes.body.detectedReason, 'NONE');
        assert.strictEqual(diagRes.body.keyRole, 'service_role');
        assert.strictEqual(JSON.stringify(diagRes.body).includes('mock_signature'), false);
        console.log('PASS 8c: startup self-check + public bucket probe + admin GET /api/upload/_diag');

        // 7c. Thumb upload fails -> video upload still succeeds with 200 & thumbnail_url = null
        clockRef.now += 65 * 1000;
        const initThumbFail = await request(app).post('/api/upload/init').send({
          fileName: 'supa-thumb-fail.mp4',
          sizeBytes: 6,
          mimeType: 'video/mp4',
          checksum: 'supa-cs-thumbfail',
          chunksTotal: 1,
        });
        assert.strictEqual(initThumbFail.status, 200);
        const pubThumbFail = initThumbFail.body.publicId;
        await request(app).put(`/api/upload/${pubThumbFail}/chunk?index=0`).set('Content-Type', 'application/octet-stream').send(Buffer.from('VID_OK'));

        failThumbUpload = true;
        const resThumbFallback = await request(app)
          .post(`/api/upload/${pubThumbFail}/complete`)
          .send({ durationMs: 10000, thumbnailDataUrl: `data:image/png;base64,${pngBase64}` });
        assert.strictEqual(resThumbFallback.status, 200);
        assert.strictEqual(resThumbFallback.body.thumbnailUrl, null);
        const createdRow = pool.mediaRows.find((r) => r.id === resThumbFallback.body.mediaId);
        assert.strictEqual(createdRow.thumbnail_url, null);
        assert(createdRow.video_url.startsWith(MOCK_BASE));
        console.log('PASS 9: thumb upload failure -> 200 with thumbnail_url null');

        // 7d. Production startup env check throws without leaking secrets + rejects anon key
        const prevEnv = {
          NODE_ENV: process.env.NODE_ENV,
          SUPABASE_URL: process.env.SUPABASE_URL,
          SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
        };
        try {
          process.env.NODE_ENV = 'production';
          delete process.env.SUPABASE_URL;
          delete process.env.SUPABASE_SERVICE_ROLE_KEY;
          assert.throws(
            () => assertStorageConfigured(),
            /Missing required Supabase Storage environment variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY/
          );

          process.env.SUPABASE_URL = 'https://mockproj.supabase.co';
          process.env.SUPABASE_SERVICE_ROLE_KEY = makeJwt('anon');
          assert.throws(
            () => assertStorageConfigured(),
            /Supabase key role is anon\. Storage is disabled\./
          );

          process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_new_key_valid';
          assert.doesNotThrow(() => assertStorageConfigured());

          process.env.SUPABASE_SERVICE_ROLE_KEY = makeJwt('service_role');
          assert.doesNotThrow(() => assertStorageConfigured());
        } finally {
          if (prevEnv.NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv.NODE_ENV;
          if (prevEnv.SUPABASE_URL === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = prevEnv.SUPABASE_URL;
          if (prevEnv.SUPABASE_SERVICE_ROLE_KEY === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = prevEnv.SUPABASE_SERVICE_ROLE_KEY;
        }
        console.log('PASS 10: storage config accepts sb_secret_ and service_role JWT, rejects anon key cleanly');
      } finally {
        if (origSupa) require.cache[supaPkgPath] = origSupa;
        else delete require.cache[supaPkgPath];
      }
    }

    console.log('\n======================================');
    console.log('ALL PHASE 1 CHUNKED UPLOAD TESTS PASSED');
    console.log('======================================\n');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\nFAIL:', err);
    process.exit(1);
  });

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
} = require('../routes/chunkedUpload');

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
      assert.strictEqual(tooBig.status, 413);
      assert.strictEqual(tooBig.body.code, 'FILE_TOO_LARGE');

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
      console.log('PASS 1: auth guard, >100MB (413 FILE_TOO_LARGE), and unsupported mime (415)');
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

      // Complete with duration > 180s -> 422 DURATION_TOO_LONG
      const tooLongRes = await request(app)
        .post(`/api/upload/${publicId}/complete`)
        .send({ durationMs: 180001, width: 1280, height: 720 });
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

      console.log('PASS 5: chunk idempotency, 409 MISSING_CHUNKS, 422 DURATION_TOO_LONG, streaming complete, /media cache headers, dedupe, status');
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

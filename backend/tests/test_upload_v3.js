'use strict';

const assert = require('assert');
const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

const authMiddleware = require('../middleware/auth');
const { createChunkedUploadRouter } = require('../routes/chunkedUpload');
const postsRouterFactory = require('../routes/posts');
const engagementRouterFactory = require('../routes/engagement');
const { formatPost } = require('../models/postModel');
const { filterCandidates } = require('../utils/safetyFilter');
const { publishPost, publishScheduledPosts } = require('../worker/jobs/publishPost');
const { decodeSupabaseKeyRole, runStorageDoctor, formatDoctorBox } = require('../lib/storageSupabase');
const { createSharedPostLimiter } = require('../utils/textPostModeration');

function makeJwt(role = 'service_role') {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const pay = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url');
  return `${hdr}.${pay}.sig_only`;
}

function createV3MockPool() {
  const state = {
    nextPostId: 100,
    users: [
      { id: 1, name: 'Creator', username: 'creator', firebase_uid: 'uid_creator', account_status: 'ACTIVE', profile_pic: null, identity_level: 'Creator' },
      { id: 2, name: 'Viewer', username: 'viewer', firebase_uid: 'uid_viewer', account_status: 'ACTIVE', profile_pic: null, identity_level: 'Explorer' },
    ],
    posts: [],
    comments: [],
    follows: [],
    uploadSessions: [],
    mediaRows: [],
    invalidations: [],
  };

  const pool = {
    state,
    async query(sql, params = []) {
      const norm = String(sql).replace(/\s+/g, ' ').trim();
      const low = norm.toLowerCase();

      if (low === 'begin' || low === 'commit' || low === 'rollback') {
        return { rows: [], rowCount: 0 };
      }

      if (/^select name from users where id = \$1/i.test(norm)) {
        const u = state.users.find((x) => x.id === Number(params[0]));
        return { rows: u ? [{ name: u.name }] : [], rowCount: u ? 1 : 0 };
      }

      if (/^insert into posts/i.test(norm)) {
        const id = ++state.nextPostId;
        const row = {
          id,
          user_id: params[0],
          creator_id: params[0],
          creator_name: params[1],
          type: params[2],
          post_type: params[3],
          content_type: params[4],
          video_url: params[5],
          image_url: params[6],
          thumbnail_url: params[7],
          images: params[8] ? JSON.parse(params[8]) : null,
          caption: params[9],
          text_body: params[10],
          poll_data: params[11] ? JSON.parse(params[11]) : null,
          poll_expires_at: params[12],
          link_preview: params[13] ? JSON.parse(params[13]) : null,
          reply_policy: params[14],
          moderation_status: params[15],
          tags: params[16] || [],
          overlay_text: params[17],
          text_position: params[18],
          start_time: params[19],
          end_time: params[20],
          region: params[21],
          visibility: params[22],
          is_private: params[23],
          category: params[24],
          comments_enabled: params[25],
          reuse_enabled: params[26],
          hide_like_count: params[27],
          hide_respect_count: params[28],
          allow_comments: params[29],
          allow_reuse: params[30],
          scheduled_at: params[31],
          comments_off_at: params[32],
          location: params[33],
          portfolio: params[34],
          status: params[35],
          publish_error: null,
          media_keys: params[36] ? JSON.parse(params[36]) : null,
          total_respects: 7,
          comment_count: 0,
          share_count: 0,
          save_count: 0,
          watch_count: 0,
          created_at: new Date().toISOString(),
          is_deleted: false,
        };
        state.posts.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (/select id, user_id, creator_id, post_type, content_type, video_url/i.test(low)) {
        const post = state.posts.find((p) => p.id === Number(params[0]));
        return { rows: post ? [post] : [], rowCount: post ? 1 : 0 };
      }

      if (/update posts set status = \$1,\s*publish_error = null where id = \$2/i.test(low)) {
        const post = state.posts.find((p) => p.id === Number(params[1]));
        if (post) {
          post.status = params[0];
          post.publish_error = null;
        }
        return { rows: post ? [post] : [], rowCount: post ? 1 : 0 };
      }

      if (/update posts set status = 'failed',\s*publish_error = \$1 where id = \$2/i.test(low)) {
        const post = state.posts.find((p) => p.id === Number(params[1]));
        if (post) {
          post.status = 'failed';
          post.publish_error = params[0];
        }
        return { rows: [], rowCount: post ? 1 : 0 };
      }

      if (/insert into feed_cache_invalidations/i.test(low)) {
        state.invalidations.push({ user_id: params[0], reason: params[1] });
        return { rows: [], rowCount: 1 };
      }

      if (/update posts set status = 'ready',\s*publish_error = null where is_deleted = false and status in/i.test(low)) {
        const nowMs = Date.now();
        const due = state.posts.filter(
          (p) =>
            !p.is_deleted &&
            ['scheduled', 'processing'].includes(p.status) &&
            p.scheduled_at &&
            new Date(p.scheduled_at).getTime() <= nowMs
        );
        for (const row of due) {
          row.status = 'ready';
          row.publish_error = null;
        }
        return { rows: due, rowCount: due.length };
      }

      if (/select id, user_id, creator_id, status, is_deleted from posts where id = \$1/i.test(low)) {
        const p = state.posts.find((x) => x.id === Number(params[0]) && !x.is_deleted);
        return { rows: p ? [p] : [], rowCount: p ? 1 : 0 };
      }

      if (/update posts set status = 'processing',\s*publish_error = null where id = \$1/i.test(low)) {
        const p = state.posts.find((x) => x.id === Number(params[0]));
        if (p) {
          p.status = 'processing';
          p.publish_error = null;
        }
        return { rows: [], rowCount: p ? 1 : 0 };
      }

      if (/select p\.\*.*from posts p/i.test(low) && /where p\.id = \$1/i.test(low)) {
        const post = state.posts.find((p) => p.id === Number(params[0]) && !p.is_deleted);
        if (!post) return { rows: [], rowCount: 0 };
        const viewerId = params[1] ? Number(params[1]) : null;
        const isOwner = viewerId !== null && String(viewerId) === String(post.user_id);
        if (!isOwner && (post.status !== 'ready' || (post.scheduled_at && new Date(post.scheduled_at).getTime() > Date.now()))) {
          return { rows: [], rowCount: 0 };
        }
        if (!isOwner && post.visibility === 'private') {
          return { rows: [], rowCount: 0 };
        }
        const u = state.users.find((x) => x.id === post.user_id) || {};
        return {
          rows: [{
            ...post,
            creator_username: u.username,
            creator_display_name: u.name,
            creator_avatar: u.profile_pic,
            creator_identity_level: u.identity_level,
          }],
          rowCount: 1,
        };
      }

      if (/select id, user_id, reply_policy, comments_enabled, allow_comments, comments_off_at from posts where id = \$1/i.test(low)) {
        const post = state.posts.find((p) => p.id === Number(params[0]) && !p.is_deleted);
        return { rows: post ? [post] : [], rowCount: post ? 1 : 0 };
      }

      // Upload session queries
      if (/from media where user_id = \$1 and checksum = \$2/i.test(low)) return { rows: [] };
      if (/from upload_sessions where user_id = \$1/i.test(low) || /count\(\*\)::int as open_count/i.test(low)) {
        return { rows: [{ open_count: 0, earliest_expires: null }] };
      }
      if (/insert into upload_sessions/i.test(low)) {
        state.uploadSessions.push({
          id: crypto.randomUUID(),
          public_id: params[0],
          user_id: params[1],
          file_name: params[2],
          media_type: params[3],
          size_bytes: params[4],
          checksum: params[6],
          chunks_total: params[7],
          chunks_done: 0,
          status: 'open',
          expires_at: params[8],
        });
        return { rows: [{ public_id: params[0], chunks_total: params[7], expires_at: params[8] }] };
      }
      if (/from upload_sessions where public_id = \$1/i.test(low)) {
        const s = state.uploadSessions.find((x) => x.public_id === params[0]);
        return { rows: s ? [s] : [] };
      }
      if (/update upload_sessions set chunks_done/i.test(low)) return { rows: [] };

      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        query: pool.query,
        release: () => {},
      };
    },
  };
  return pool;
}

async function runTests() {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'drandee-v3-'));
  try {
    console.log('\n=== Upload v3 + Addendum + Settings + Worker Tests ===\n');

    // 1. Auth middleware malformed header & trim handling
    {
      const authApp = express();
      authApp.get('/test-auth', authMiddleware, (req, res) => res.json({ ok: true }));

      const rMalformed = await request(authApp)
        .get('/test-auth')
        .set('Authorization', 'BeareeyJtoken_typo');
      assert.strictEqual(rMalformed.status, 401);
      assert.strictEqual(
        rMalformed.body.error,
        'Invalid Authorization header. Expected "Bearer <token>".'
      );

      const rMissing = await request(authApp).get('/test-auth');
      assert.strictEqual(rMissing.status, 401);
      assert.strictEqual(rMissing.body.error, 'Authentication required');
      console.log('PASS 1: auth middleware returns clear 401 on malformed "Beare..." header');
    }

    // 2. Key role decoding & admin/non-admin /_diag & 503 STORAGE_NOT_READY
    {
      assert.strictEqual(decodeSupabaseKeyRole(makeJwt('service_role')), 'service_role');
      assert.strictEqual(decodeSupabaseKeyRole(makeJwt('anon')), 'anon');
      assert.strictEqual(decodeSupabaseKeyRole('not-a-jwt'), 'unknown');

      const docAnon = await runStorageDoctor({
        supabaseUrl: 'https://proj.supabase.co',
        supabaseServiceRoleKey: makeJwt('anon'),
        bucket: 'drandee-media',
        logger: { log: () => {}, error: () => {} },
      });
      assert.strictEqual(docAnon.detectedReason, 'WRONG_KEY_ROLE');
      assert.strictEqual(docAnon.keyRole, 'anon');
      assert(formatDoctorBox(docAnon).includes('WRONG_KEY_ROLE'));

      const pool = createV3MockPool();
      const prevNodeEnv = process.env.NODE_ENV;
      const prevAdminUids = process.env.ADMIN_UIDS;
      const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      const prevSupaUrl = process.env.SUPABASE_URL;

      process.env.NODE_ENV = 'production';
      process.env.ADMIN_UIDS = 'admin-firebase-uid';
      process.env.SUPABASE_URL = 'https://proj.supabase.co';
      process.env.SUPABASE_SERVICE_ROLE_KEY = makeJwt('anon');

      const authStubRef = { firebaseUid: 'regular-user-uid', userId: 2 };
      const diagApp = express();
      diagApp.use(express.json());
      diagApp.use(
        '/api/upload',
        createChunkedUploadRouter(pool, {
          uploadDir: tmpDir,
          rateLimiter: createSharedPostLimiter({ now: () => 1_700_000_000_000 }),
          authMiddleware: (req, _res, next) => {
            req.auth = { ...authStubRef, role: 'user', accountStatus: 'ACTIVE' };
            next();
          },
        })
      );

      try {
        const nonAdminRes = await request(diagApp).get('/api/upload/_diag');
        assert.strictEqual(nonAdminRes.status, 403);

        authStubRef.firebaseUid = 'admin-firebase-uid';
        const adminDiagRes = await request(diagApp).get('/api/upload/_diag');
        assert.strictEqual(adminDiagRes.status, 200);
        assert.strictEqual(adminDiagRes.body.detectedReason, 'WRONG_KEY_ROLE');
        assert.strictEqual(adminDiagRes.body.keyRole, 'anon');
        assert.strictEqual(adminDiagRes.body.configured, false);

        // Unconfigured/wrong-key /complete returns 503 STORAGE_NOT_READY
        const initRes = await request(diagApp).post('/api/upload/init').send({
          fileName: 'clip.mp4',
          sizeBytes: 5,
          mimeType: 'video/mp4',
          checksum: 'cs-unconf',
          chunksTotal: 1,
        });
        assert.strictEqual(initRes.status, 200);
        await request(diagApp)
          .put(`/api/upload/${initRes.body.publicId}/chunk?index=0`)
          .set('Content-Type', 'application/octet-stream')
          .send(Buffer.from('HELLO'));
        const completeUnconf = await request(diagApp)
          .post(`/api/upload/${initRes.body.publicId}/complete`)
          .send({ durationMs: 5000 });
        assert.strictEqual(completeUnconf.status, 503);
        assert.strictEqual(completeUnconf.body.code, 'STORAGE_NOT_READY');
        assert.strictEqual(completeUnconf.body.reason, 'STORAGE_NOT_READY');
      } finally {
        if (prevNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevNodeEnv;
        if (prevAdminUids === undefined) delete process.env.ADMIN_UIDS; else process.env.ADMIN_UIDS = prevAdminUids;
        if (prevServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
        if (prevSupaUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = prevSupaUrl;
      }

      // Missing bucket 404 -> 503 STORAGE_NOT_READY
      const missingBucketStorage = {
        bucket: 'missing-bucket',
        async putVideo() {
          const e = new Error('Bucket not found');
          e.statusCode = 404;
          e.reason = 'BUCKET_NOT_FOUND';
          throw e;
        },
        async putThumb() { return { url: null }; },
        async runDiagnostics() {
          return { bucket: 'missing-bucket', configured: true, keyRole: 'service_role', canWrite: false, canRead: false, publicUrlOk: false, detectedReason: 'BUCKET_NOT_FOUND' };
        },
      };
      const bucketApp = express();
      bucketApp.use(express.json());
      bucketApp.use(
        '/api/upload',
        createChunkedUploadRouter(pool, {
          uploadDir: tmpDir,
          storage: missingBucketStorage,
          rateLimiter: createSharedPostLimiter({ now: () => 1_700_000_000_000 }),
          authMiddleware: (req, _res, next) => {
            req.auth = { firebaseUid: 'uid-2', userId: 2, role: 'user', accountStatus: 'ACTIVE' };
            next();
          },
        })
      );
      const init404 = await request(bucketApp).post('/api/upload/init').send({
        fileName: 'b404.mp4',
        sizeBytes: 5,
        mimeType: 'video/mp4',
        checksum: 'cs-b404',
        chunksTotal: 1,
      });
      await request(bucketApp)
        .put(`/api/upload/${init404.body.publicId}/chunk?index=0`)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('HELLO'));
      const comp404 = await request(bucketApp)
        .post(`/api/upload/${init404.body.publicId}/complete`)
        .send({ durationMs: 5000 });
      assert.strictEqual(comp404.status, 503);
      assert.strictEqual(comp404.body.code, 'STORAGE_NOT_READY');
      console.log('PASS 2: keyRole check, admin-only _diag in prod, 503 STORAGE_NOT_READY');
    }

    // 3. Part B + Part E + Part F: Caption & Tags persistence, unknown field guard, Settings enforcement & Worker
    {
      const pool = createV3MockPool();
      const queuedJobs = [];
      let currentUser = 1;
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        req.auth = { userId: currentUser, role: 'user', accountStatus: 'ACTIVE' };
        req.user = { id: currentUser };
        next();
      });
      app.use('/api/posts', postsRouterFactory(pool, {
        rateLimiter: createSharedPostLimiter({ now: () => 1_700_000_000_000 }),
        authMiddleware: (req, _res, next) => {
          req.auth = { userId: currentUser, role: 'user', accountStatus: 'ACTIVE' };
          req.user = { id: currentUser };
          next();
        },
        enqueuePublish: async (job) => {
          queuedJobs.push(job);
        },
      }));
      app.use('/api/engagement', engagementRouterFactory(pool, {
        authMiddleware: (req, _res, next) => {
          req.auth = { userId: currentUser, role: 'user', accountStatus: 'ACTIVE' };
          req.user = { id: currentUser };
          next();
        },
      }));

      // Unknown content typo key rejected with 400
      const rTypo = await request(app).post('/api/posts').send({
        post_type: 'video',
        videoUrl: 'https://cdn.example.com/a.mp4',
        captions: 'Wrong key name',
      });
      assert.strictEqual(rTypo.status, 400);
      assert.strictEqual(rTypo.body.code, 'UNKNOWN_CONTENT_FIELD');

      // Caption > 2200 rejected with 400
      const rLong = await request(app).post('/api/posts').send({
        post_type: 'video',
        videoUrl: 'https://cdn.example.com/a.mp4',
        caption: 'x'.repeat(2201),
      });
      assert.strictEqual(rLong.status, 400);

      // Valid video post with caption + hashtags + Settings fields
      const rCreate = await request(app).post('/api/posts').send({
        post_type: 'video',
        videoUrl: 'https://mockproj.supabase.co/storage/v1/object/public/drandee-media/videos/u/a.mp4',
        thumbnailUrl: 'https://mockproj.supabase.co/storage/v1/object/public/drandee-media/thumbs/u/a.jpg',
        caption: 'Sunset over Marine Drive #Mumbai #Sunset ',
        tags: ['#Cinema', 'mumbai'],
        visibility: 'public',
        allowComments: false,
        allowReuse: false,
        hide_like_count: true,
        location: 'Marine Drive, Mumbai',
        portfolio: true,
      });
      assert.strictEqual(rCreate.status, 201);
      assert.strictEqual(rCreate.body.post.caption, 'Sunset over Marine Drive #Mumbai #Sunset');
      assert.deepStrictEqual(rCreate.body.post.tags, ['cinema', 'mumbai', 'sunset']);
      assert.strictEqual(rCreate.body.post.status, 'processing');
      assert.strictEqual(queuedJobs.length, 1);

      const postId = rCreate.body.post.id;

      // Non-owner cannot see processing post
      currentUser = 2;
      const nonOwnerProcessing = await request(app).get(`/api/posts/${postId}`);
      assert.strictEqual(nonOwnerProcessing.status, 404);

      // Run publishPost worker -> assetExists false marks failed; retry -> assetExists true marks ready
      const failRes = await publishPost({ postId }, {
        pool,
        storage: { assetExists: async () => false },
      });
      assert.strictEqual(failRes.status, 'failed');
      assert.strictEqual(pool.state.posts.find((p) => p.id === postId).status, 'failed');

      currentUser = 1;
      const retryRes = await request(app).post(`/api/posts/${postId}/retry`).send();
      assert.strictEqual(retryRes.status, 200);
      assert.strictEqual(retryRes.body.post.status, 'processing');

      const okRes = await publishPost({ postId }, {
        pool,
        storage: { assetExists: async () => true },
      });
      assert.strictEqual(okRes.status, 'ready');
      assert.strictEqual(pool.state.invalidations.length, 1);

      // Non-owner GET omits likeCount when hide_like_count = true, while owner still sees it
      const ownerView = await request(app).get(`/api/posts/${postId}`);
      assert.strictEqual(ownerView.status, 200);
      assert.strictEqual(ownerView.body.post.likeCount, 7);

      currentUser = 2;
      const nonOwnerView = await request(app).get(`/api/posts/${postId}`);
      assert.strictEqual(nonOwnerView.status, 200);
      assert.strictEqual(nonOwnerView.body.post.likeCount, undefined);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(nonOwnerView.body.post, 'likeCount'), false);

      // Disabled comments -> 403
      const commentRes = await request(app)
        .post(`/api/engagement/comments/${postId}`)
        .send({ text: 'Nice shot!' });
      assert.strictEqual(commentRes.status, 403);

      // Private post & future scheduled post excluded for non-owners
      const privPost = formatPost({
        id: 888,
        user_id: 1,
        creator_id: 1,
        post_type: 'video',
        video_url: 'https://cdn.example.com/p.mp4',
        visibility: 'private',
        is_private: true,
        status: 'ready',
      });
      const schedPost = formatPost({
        id: 889,
        user_id: 1,
        creator_id: 1,
        post_type: 'video',
        video_url: 'https://cdn.example.com/s.mp4',
        visibility: 'public',
        status: 'scheduled',
        scheduled_at: new Date(Date.now() + 3600_000).toISOString(),
      });
      const filtered = filterCandidates([privPost, schedPost], { viewerId: 2, followingIds: new Set(['1']) });
      assert.strictEqual(filtered.length, 0);

      // Due scheduled post promoted by publishScheduledPosts
      pool.state.posts.push({
        id: 890,
        user_id: 1,
        creator_id: 1,
        status: 'scheduled',
        scheduled_at: new Date(Date.now() - 5000).toISOString(),
        is_deleted: false,
      });
      const duePublished = await publishScheduledPosts({ pool });
      assert.strictEqual(duePublished.length, 1);
      assert.strictEqual(pool.state.posts.find((p) => p.id === 890).status, 'ready');

      console.log('PASS 3: caption+tags persistence, unknown field guard, hide_like_count, comments disabled 403, private/scheduled exclusion, and publishPost worker lifecycle');
    }

    console.log('\n======================================');
    console.log('ALL UPLOAD V3 BACKEND TESTS PASSED');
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

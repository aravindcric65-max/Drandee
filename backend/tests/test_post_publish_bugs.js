'use strict';

const assert = require('assert');
const express = require('express');
const request = require('supertest');

const { formatPost, getPostById, getPostsByCreator } = require('../models/postModel');
const postsRouterFactory = require('../routes/posts');
const aiCaptionRouter = require('../routes/ai-caption');
const { createLimiter } = require('../utils/rateLimiters');
const { publishPost } = require('../worker/jobs/publishPost');
const { checkStuckProcessingPosts } = require('../worker/scheduler');

async function runTests() {
  console.log('\n=== Post & Publish Six-Bug Regression Tests ===\n');

  // BUG 1: formatPost null-safety + missing comma SQL check + 200 for text/photo/video w/o media row + 404 for missing row
  {
    const sqlQueries = [];
    const sampleRows = {
      45: {
        id: 45,
        user_id: 18,
        creator_id: 18,
        post_type: 'photo',
        content_type: 'image',
        image_url: 'https://proj.supabase.co/storage/v1/object/public/drandee_media/thumbs/u/p45.jpg',
        thumbnail_url: 'https://proj.supabase.co/storage/v1/object/public/drandee_media/thumbs/u/p45.jpg',
        status: 'ready',
        visibility: 'public',
        is_deleted: false,
        media_id: null,
        width: null,
        height: null,
        creator_username: 'photo_creator',
        creator_display_name: 'Photo Creator',
        creator_avatar: null,
      },
      46: {
        id: 46,
        user_id: 18,
        creator_id: 18,
        post_type: 'text',
        content_type: 'text',
        text_body: 'Hello world text post #drandee',
        poll_data: null,
        link_preview: null,
        status: 'ready',
        visibility: 'public',
        is_deleted: false,
        media_id: null,
        width: null,
        height: null,
        creator_username: 'text_creator',
        creator_display_name: 'Text Creator',
        creator_avatar: null,
      },
      47: {
        id: 47,
        user_id: 19,
        creator_id: 19,
        post_type: 'video',
        content_type: 'video',
        video_url: 'https://proj.supabase.co/storage/v1/object/public/drandee_media/videos/u/v47.mp4',
        thumbnail_url: null,
        status: 'ready',
        visibility: 'public',
        is_deleted: false,
        media_id: null,
        media_width: null,
        media_height: null,
        creator_username: 'vid_creator',
        creator_display_name: 'Video Creator',
        creator_avatar: null,
      },
    };

    const mockPool = {
      async query(sql, params = []) {
        const str = String(sql);
        sqlQueries.push(str);
        // Explicitly assert the CASE ... END AS is_following_creator, CASE ... syntax comma is present!
        if (/is_following_creator/i.test(str) && /viewer_vote/i.test(str)) {
          assert(
            /END\s+AS\s+is_following_creator\s*,\s*CASE/i.test(str),
            'SQL missing comma between is_following_creator and viewer_vote CASE expression'
          );
        }
        if (/FROM posts p/i.test(str) && /WHERE p\.id = \$1/i.test(str)) {
          const row = sampleRows[Number(params[0])];
          return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
        }
        if (/FROM posts p/i.test(str) && /WHERE p\.user_id = \$1/i.test(str)) {
          const rows = Object.values(sampleRows).filter((r) => r.user_id === Number(params[0]));
          return { rows, rowCount: rows.length };
        }
        return { rows: [], rowCount: 0 };
      },
    };

    // Exercise getPostById + getPostsByCreator SQL syntax assertions
    const single45 = await getPostById(mockPool, 45, 18);
    assert.strictEqual(single45.id, 45);
    assert.strictEqual(single45.width, null);
    assert.strictEqual(single45.height, null);
    const byCreator = await getPostsByCreator(mockPool, 18, 18);
    assert.strictEqual(byCreator.length, 2);

    const app = express();
    app.use('/api/posts', postsRouterFactory(mockPool));

    for (const id of [45, 46, 47]) {
      const res = await request(app).get(`/api/posts/${id}`);
      assert.strictEqual(res.status, 200, `Expected 200 for post ${id}`);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.post.id, id);
      assert.strictEqual(res.body.post.width, null);
      assert.strictEqual(res.body.post.height, null);
    }

    const missingRes = await request(app).get('/api/posts/9999');
    assert.strictEqual(missingRes.status, 404);

    // formatPost error boundary logs [formatPost] failed and returns safe object instead of throwing
    const errs = [];
    const origErr = console.error;
    console.error = (...a) => errs.push(a);
    try {
      const poisonRow = { id: 555, user_id: 1 };
      Object.defineProperty(poisonRow, 'tags', {
        get() {
          throw new Error('corrupt tags getter');
        },
      });
      const safe = formatPost(poisonRow);
      assert.strictEqual(safe.id, 555);
      assert.deepStrictEqual(safe.tags, []);
      assert(errs.some((e) => String(e[0]).includes('[formatPost] failed')));
    } finally {
      console.error = origErr;
    }
    console.log('PASS 1 (Bug 1): SQL comma fixed, text/photo/video w/o media return 200, missing returns 404, formatPost catches cleanly');
  }

  // BUG 2: publishPost ready / MEDIA_MISSING / exception never leaves processing, POST /api/posts sync fallback w/ 1s timeout, watchdog
  {
    const postsTable = [
      {
        id: 201,
        user_id: 7,
        creator_id: 7,
        post_type: 'video',
        content_type: 'video',
        video_url: 'https://proj.supabase.co/storage/v1/object/public/drandee_media/videos/u/v201.mp4',
        image_url: null,
        thumbnail_url: null,
        media_keys: { videoPath: 'videos/u/v201.mp4' },
        status: 'processing',
        publish_error: null,
        is_deleted: false,
        scheduled_at: null,
        created_at: new Date(),
      },
      {
        id: 202,
        user_id: 7,
        creator_id: 7,
        post_type: 'video',
        content_type: null,
        video_url: null,
        image_url: null,
        thumbnail_url: null,
        media_keys: { videoKey: 'videos/u/missing.mp4' },
        status: 'processing',
        publish_error: null,
        is_deleted: false,
        scheduled_at: null,
        created_at: new Date(),
      },
      {
        id: 203,
        user_id: 7,
        creator_id: 7,
        post_type: 'video',
        content_type: 'video',
        video_url: 'https://proj.supabase.co/storage/v1/object/public/drandee_media/videos/u/v203.mp4',
        image_url: null,
        thumbnail_url: null,
        media_keys: null,
        status: 'processing',
        publish_error: null,
        is_deleted: false,
        scheduled_at: null,
        created_at: new Date(Date.now() - 3 * 60 * 1000), // older than 2m
      },
    ];

    const pool = {
      async query(sql, params = []) {
        const s = String(sql);
        if (/information_schema\.columns/i.test(s)) return { rows: [], rowCount: 0 };
        if (/FROM posts\s+WHERE id = \$1/i.test(s)) {
          const r = postsTable.find((p) => p.id === Number(params[0]));
          return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
        }
        if (/UPDATE posts\s+SET content_type = \$1/i.test(s)) {
          const r = postsTable.find((p) => p.id === Number(params[1]));
          if (r && !r.content_type) r.content_type = params[0];
          return { rows: [], rowCount: 1 };
        }
        if (/UPDATE posts\s+SET status = \$1/i.test(s)) {
          const r = postsTable.find((p) => p.id === Number(params[1]));
          if (r) {
            r.status = params[0];
            r.publish_error = null;
          }
          return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
        }
        if (/UPDATE posts\s+SET status = 'failed',\s*publish_error = \$1/i.test(s)) {
          const r = postsTable.find((p) => p.id === Number(params[1]));
          if (r) {
            r.status = 'failed';
            r.publish_error = params[0];
          }
          return { rows: [], rowCount: r ? 1 : 0 };
        }
        if (/WHERE status = 'processing'\s+AND is_deleted = false\s+AND created_at <= NOW\(\) - INTERVAL '2 minutes'/i.test(s)) {
          const cutoff = Date.now() - 2 * 60 * 1000;
          const stuck = postsTable.filter(
            (p) => p.status === 'processing' && !p.is_deleted && new Date(p.created_at).getTime() <= cutoff
          );
          return { rows: stuck, rowCount: stuck.length };
        }
        if (/SET status = 'failed',\s*publish_error = 'PUBLISH_TIMEOUT'/i.test(s)) {
          const r = postsTable.find((p) => p.id === Number(params[0]) && p.status === 'processing');
          if (r) {
            r.status = 'failed';
            r.publish_error = 'PUBLISH_TIMEOUT';
          }
          return { rows: [], rowCount: r ? 1 : 0 };
        }
        return { rows: [], rowCount: 0 };
      },
    };

    // Valid media (without dimensions -> skips orientation, marks ready)
    const readyRes = await publishPost({ postId: 201 }, {
      pool,
      storage: { exists: async () => true },
    });
    assert.strictEqual(readyRes.status, 'ready');
    assert.strictEqual(postsTable[0].status, 'ready');

    // Missing media -> MEDIA_MISSING
    const missingRes = await publishPost({ postId: 202 }, {
      pool,
      storage: { exists: async () => false },
    });
    assert.strictEqual(missingRes.status, 'failed');
    assert.strictEqual(postsTable[1].status, 'failed');
    assert.strictEqual(postsTable[1].publish_error, 'MEDIA_MISSING');

    // Exception thrown inside storage probe -> never leaves processing
    postsTable[1].status = 'processing';
    postsTable[1].publish_error = null;
    const boomRes = await publishPost({ postId: 202 }, {
      pool,
      storage: {
        exists: async () => {
          throw new Error('ECONNRESET storage boom');
        },
      },
    });
    assert.strictEqual(boomRes.status, 'failed');
    assert.strictEqual(postsTable[1].status, 'failed');
    assert(postsTable[1].publish_error.includes('ECONNRESET'));

    // Scheduler watchdog catches processing post > 2 minutes -> failed PUBLISH_TIMEOUT
    const watchdogRes = await checkStuckProcessingPosts(null, { pool });
    assert.strictEqual(watchdogRes.length, 1);
    assert.strictEqual(postsTable[2].status, 'failed');
    assert.strictEqual(postsTable[2].publish_error, 'PUBLISH_TIMEOUT');

    // Sync publish fallback inside POST /api/posts when Redis is disabled (completes fast -> status='ready')
    const syncPool = {
      state: { posts: [], nextId: 300 },
      async query(sql, params = []) {
        const s = String(sql);
        if (/information_schema\.columns/i.test(s)) return { rows: [], rowCount: 0 };
        if (/SELECT name FROM users WHERE id = \$1/i.test(s)) return { rows: [{ name: 'Creator 7' }], rowCount: 1 };
        if (/INSERT INTO posts/i.test(s)) {
          const row = {
            id: ++syncPool.state.nextId,
            user_id: params[0],
            creator_id: params[0],
            creator_name: params[1],
            post_type: params[3],
            content_type: params[4],
            video_url: params[5],
            image_url: params[6],
            thumbnail_url: params[7],
            status: 'processing',
            media_keys: params[36] ? JSON.parse(params[36]) : null,
            visibility: 'public',
            is_deleted: false,
          };
          syncPool.state.posts.push(row);
          return { rows: [row], rowCount: 1 };
        }
        if (/FROM posts\s+WHERE id = \$1/i.test(s) || (/FROM posts p/i.test(s) && /WHERE p\.id = \$1/i.test(s))) {
          const r = syncPool.state.posts.find((p) => p.id === Number(params[0]));
          return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
        }
        if (/UPDATE posts\s+SET status = \$1/i.test(s)) {
          const r = syncPool.state.posts.find((p) => p.id === Number(params[1]));
          if (r) {
            r.status = params[0];
            r.publish_error = null;
          }
          return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
        }
        return { rows: [], rowCount: 0 };
      },
    };
    const origRedisEnabled = process.env.REDIS_ENABLED;
    delete process.env.REDIS_ENABLED;
    try {
      const syncApp = express();
      syncApp.use(express.json());
      syncApp.use(
        '/api/posts',
        postsRouterFactory(syncPool, {
          authMiddleware: (req, _res, next) => {
            req.auth = { userId: 7, role: 'user', accountStatus: 'ACTIVE' };
            next();
          },
          rateLimiter: { check: () => ({ allowed: true }), record: () => {} },
          storage: { exists: async () => true, assetExists: async () => true },
        })
      );
      const syncCreate = await request(syncApp).post('/api/posts').send({
        post_type: 'video',
        videoUrl: 'https://cdn.example.com/sync.mp4',
        caption: 'Fast sync publish',
      });
      assert.strictEqual(syncCreate.status, 201);
      assert.strictEqual(syncCreate.body.post.status, 'ready');
    } finally {
      if (origRedisEnabled !== undefined) process.env.REDIS_ENABLED = origRedisEnabled;
    }

    console.log('PASS 2 (Bug 2): publishPost ready/MEDIA_MISSING/exception, POST /api/posts sync fallback, and >2m watchdog PUBLISH_TIMEOUT');
  }

  // BUG 3: POST /api/ai-caption/generate empty -> 400; prompt/text/caption/keywords string -> 200; 10/min rate limit
  {
    const aiApp = express();
    aiApp.use(express.json());
    aiApp.use(
      '/api/ai-caption',
      aiCaptionRouter.buildAiCaptionRouter({
        authMiddleware: (req, _res, next) => {
          req.auth = { userId: 42 };
          next();
        },
        rateLimiter: createLimiter({
          windowMs: 60 * 1000,
          limit: 10,
          keyPrefix: 'test_ai_cap_' + Date.now(),
          perUser: true,
        }),
      })
    );

    const emptyRes = await request(aiApp).post('/api/ai-caption/generate').send({});
    assert.strictEqual(emptyRes.status, 400);

    for (const payload of [
      { prompt: 'Sunset skating by the beach', category: 'Sports' },
      { text: 'Trying coffee in Chennai #coffee' },
      { caption: 'Quick tutorial on React hooks' },
      { keywords: 'street food mumbai', tone: 'engaging' },
    ]) {
      const okRes = await request(aiApp).post('/api/ai-caption/generate').send(payload);
      assert.strictEqual(okRes.status, 200);
      assert.strictEqual(okRes.body.success, true);
      assert(typeof okRes.body.caption === 'string' && okRes.body.caption.length > 0);
      assert(Array.isArray(okRes.body.hashtags) && okRes.body.hashtags.length > 0);
    }

    // 5 used above + 5 more = 10 allowed; 11th -> 429
    for (let i = 0; i < 5; i += 1) {
      const r = await request(aiApp).post('/api/ai-caption/generate').send({ prompt: `clip ${i}` });
      assert.strictEqual(r.status, 200);
    }
    const limitedRes = await request(aiApp).post('/api/ai-caption/generate').send({ prompt: 'too many' });
    assert.strictEqual(limitedRes.status, 429);
    console.log('PASS 3 (Bug 3): ai-caption accepts prompt/text/caption/keywords, 400 on empty, 200 deterministic stub, 10/min rate limit');
  }

  console.log('\n======================================');
  console.log('ALL POST & PUBLISH SIX-BUG TESTS PASSED');
  console.log('======================================\n');
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\nFAIL:', err);
    process.exit(1);
  });

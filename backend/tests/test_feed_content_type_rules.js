'use strict';

const assert = require('assert');
const path = require('path');
const Module = require('module');
const express = require('express');
const request = require('supertest');
const {
  resolvePublishVideoDestination,
  isReelPost,
  isTheatrePost,
} = require('../utils/contentClassification');

const BACKEND_ROOT = path.resolve(__dirname, '..');

function loadRoutersWithMockAuth(userIdRef) {
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const velPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'engagementVelocity.js'));
  const rankPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'feedRanker.js'));
  const feedPath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'feed.js'));
  const postsPath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'posts.js'));

  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, _res, next) => {
    req.auth = { userId: userIdRef.current, role: 'user', accountStatus: 'ACTIVE' };
    req.user = { id: userIdRef.current };
    next();
  };

  const fakeVel = new Module(velPath);
  fakeVel.filename = velPath;
  fakeVel.loaded = true;
  fakeVel.exports = { getVelocity: async () => 1 };

  const fakeRank = new Module(rankPath);
  fakeRank.filename = rankPath;
  fakeRank.loaded = true;
  fakeRank.exports = { rankFeedPosts: async (candidates) => candidates };

  const prevAuth = require.cache[authPath];
  const prevVel = require.cache[velPath];
  const prevRank = require.cache[rankPath];

  require.cache[authPath] = fakeAuth;
  require.cache[velPath] = fakeVel;
  require.cache[rankPath] = fakeRank;
  delete require.cache[feedPath];
  delete require.cache[postsPath];

  const feedRouter = require(feedPath);
  const postsRouterFactory = require(postsPath);

  if (prevAuth) require.cache[authPath] = prevAuth; else delete require.cache[authPath];
  if (prevVel) require.cache[velPath] = prevVel; else delete require.cache[velPath];
  if (prevRank) require.cache[rankPath] = prevRank; else delete require.cache[rankPath];

  return { feedRouter, postsRouterFactory };
}

function makeMockPool() {
  const posts = [];
  let nextId = 800;

  return {
    posts,
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      const low = s.toLowerCase();

      if (low.startsWith('select name from users where id = $1')) {
        return { rows: [{ name: 'Creator Ten' }], rowCount: 1 };
      }

      if (low.startsWith('select * from users where id = $1')) {
        return { rows: [{ id: Number(params[0]), name: 'Creator Ten', username: 'creator10' }], rowCount: 1 };
      }

      if (low.startsWith('insert into posts')) {
        const id = ++nextId;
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
          visibility: params[22] || 'public',
          is_private: Boolean(params[23]),
          moderation_status: 'approved',
          status: params[35] || 'ready',
          duration: params[37] ?? null,
          media_width: null,
          media_height: null,
          media_duration_ms: params[37] ? Number(params[37]) * 1000 : null,
          total_respects: 0,
          comment_count: 0,
          share_count: 0,
          save_count: 0,
          watch_count: 0,
          created_at: new Date().toISOString(),
          is_deleted: false,
        };
        posts.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (low.includes('from posts p') && low.includes('left join lateral')) {
        // Check if query has SQL WHERE filter for reels or theatre, purely content_type based
        const whereClause = low.split(' where ')[1] || '';
        let filtered = posts.filter((p) => !p.is_deleted);
        if (whereClause.includes("p.content_type = 'reel'")) {
          assert(!whereClause.includes('90000') && !whereClause.includes('media_width'), 'Reels SQL WHERE must not demote by duration or ratio');
          filtered = filtered.filter((p) => p.content_type === 'reel');
        } else if (whereClause.includes("p.content_type = 'long_form'")) {
          assert(!whereClause.includes('media_width'), 'Theatre SQL WHERE must filter purely by content_type');
          filtered = filtered.filter((p) => p.content_type === 'long_form');
        }
        return {
          rows: filtered.map((r) => ({
            ...r,
            creator_username: 'creator10',
            creator_display_name: 'Creator Ten',
            creator_avatar: null,
            creator_identity_level: 'Creator',
            creator_is_protected: false,
            creator_account_status: 'ACTIVE',
            has_respected: false,
            has_saved: false,
            viewer_vote: null,
          })),
          rowCount: filtered.length,
        };
      }

      if (low.includes('from posts p') && low.includes('where p.id = $1')) {
        const r = posts.find((x) => x.id === Number(params[0]));
        return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
      }

      if (low.includes('update posts')) {
        const r = posts.find((x) => x.id === Number(params[1]));
        if (r) r.status = params[0];
        return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
      }

      return { rows: [], rowCount: 0 };
    },
  };
}

(async () => {
  console.log('\n=== YouTube-Style Feed Rules & content_type Tests ===\n');

  // 1. Unit checks: user choice ALWAYS wins; duration/ratio are hint defaults only
  assert.deepStrictEqual(
    resolvePublishVideoDestination({ destination: 'reels', ratio: 9 / 16, durationSec: 180 }),
    { contentType: 'reel', legacyType: 'reel' }
  );
  assert.deepStrictEqual(
    resolvePublishVideoDestination({ destination: 'theatre', ratio: 16 / 9, durationSec: 20 }),
    { contentType: 'long_form', legacyType: 'long_form' }
  );
  assert.deepStrictEqual(
    resolvePublishVideoDestination({ destination: 'home', ratio: 9 / 16, durationSec: 15 }),
    { contentType: 'video', legacyType: 'home' }
  );
  // Defaults when user did not choose
  assert.deepStrictEqual(
    resolvePublishVideoDestination({ ratio: 16 / 9, durationSec: 180 }),
    { contentType: 'long_form', legacyType: 'long_form' }
  );
  assert.deepStrictEqual(
    resolvePublishVideoDestination({ ratio: 9 / 16, durationSec: 20 }),
    { contentType: 'reel', legacyType: 'reel' }
  );
  assert.deepStrictEqual(
    resolvePublishVideoDestination({ ratio: 1.0, durationSec: 25 }),
    { contentType: 'video', legacyType: 'home' }
  );
  // No duration > 90s auto-override into long_form
  assert.deepStrictEqual(
    resolvePublishVideoDestination({ ratio: 9 / 16, durationSec: 180 }),
    { contentType: 'video', legacyType: 'video' }
  );
  // Feed predicates trust content_type only
  assert.strictEqual(
    isReelPost({ content_type: 'reel', videoUrl: 'v.mp4', width: 720, height: 1280, duration: 180 }),
    true
  );
  assert.strictEqual(
    isReelPost({ content_type: 'reel', videoUrl: 'v.mp4', width: 1920, height: 1080, duration: 20 }),
    true
  );
  assert.strictEqual(
    isReelPost({ content_type: 'long_form', videoUrl: 'v.mp4', width: 720, height: 1280, duration: 20 }),
    false
  );
  assert.strictEqual(
    isTheatrePost({ content_type: 'long_form', videoUrl: 'v.mp4', width: 1920, height: 1080, duration: 20 }),
    true
  );
  assert.strictEqual(
    isTheatrePost({ content_type: 'long_form', videoUrl: 'v.mp4', width: 720, height: 1280, duration: 180 }),
    true
  );
  assert.strictEqual(
    isTheatrePost({ content_type: 'reel', videoUrl: 'v.mp4', width: 1920, height: 1080, duration: 180 }),
    false
  );
  console.log('PASS 1: user destination wins over duration/ratio in classification helper');

  // 2. HTTP route verification: /api/posts -> /api/feed/reels vs /api/feed/theatre vs /api/feed
  const userIdRef = { current: 10 };
  const { feedRouter, postsRouterFactory } = loadRoutersWithMockAuth(userIdRef);
  const mockPool = makeMockPool();

  const app = express();
  app.use(express.json());
  app.set('db', mockPool);
  app.use(
    '/api/posts',
    postsRouterFactory(mockPool, {
      authMiddleware: (req, _res, next) => {
        req.auth = { userId: userIdRef.current, role: 'user', accountStatus: 'ACTIVE' };
        next();
      },
      rateLimiter: { check: () => ({ allowed: true }), record: () => {} },
      storage: { exists: async () => true, assetExists: async () => true },
      publishSync: true,
    })
  );
  app.use('/api/feed', feedRouter);

  // a) 3-minute landscape video (1920x1080, 180s) -> long_form
  const resLandscape = await request(app).post('/api/posts').send({
    post_type: 'video',
    videoUrl: 'https://cdn.example.com/land180.mp4',
    width: 1920,
    height: 1080,
    duration: 180,
    caption: '3-min landscape doc',
  });
  assert.strictEqual(resLandscape.status, 201);
  assert.strictEqual(resLandscape.body.post.content_type, 'long_form');
  const landRow = mockPool.posts.find((p) => p.id === resLandscape.body.post.id);
  landRow.media_width = 1920;
  landRow.media_height = 1080;

  // b) 20s portrait video (720x1280, 20s) -> reel
  const resPortrait = await request(app).post('/api/posts').send({
    post_type: 'video',
    videoUrl: 'https://cdn.example.com/port20.mp4',
    width: 720,
    height: 1280,
    duration: 20,
    caption: '20s portrait reel',
  });
  assert.strictEqual(resPortrait.status, 201);
  assert.strictEqual(resPortrait.body.post.content_type, 'reel');
  const portRow = mockPool.posts.find((p) => p.id === resPortrait.body.post.id);
  portRow.media_width = 720;
  portRow.media_height = 1280;

  // c) Square video (1080x1080, 25s) -> video (home only)
  const resSquare = await request(app).post('/api/posts').send({
    post_type: 'video',
    videoUrl: 'https://cdn.example.com/sq25.mp4',
    width: 1080,
    height: 1080,
    duration: 25,
    caption: 'Square promo',
  });
  assert.strictEqual(resSquare.status, 201);
  assert.strictEqual(resSquare.body.post.content_type, 'video');
  const sqRow = mockPool.posts.find((p) => p.id === resSquare.body.post.id);
  sqRow.media_width = 1080;
  sqRow.media_height = 1080;

  // d) Vertical 3-min video explicitly chosen as destination='reels' -> MUST appear in Reels, NOT Theatre!
  const resVert3MinReel = await request(app).post('/api/posts').send({
    post_type: 'video',
    destination: 'reels',
    videoUrl: 'https://cdn.example.com/vert_180_reel.mp4',
    width: 720,
    height: 1280,
    duration: 180,
    caption: '3-min vertical user reel',
  });
  assert.strictEqual(resVert3MinReel.status, 201);
  assert.strictEqual(resVert3MinReel.body.post.content_type, 'reel');
  const vert3MinReelRow = mockPool.posts.find((p) => p.id === resVert3MinReel.body.post.id);
  vert3MinReelRow.media_width = 720;
  vert3MinReelRow.media_height = 1280;

  // e) Landscape 20s video explicitly chosen as destination='theatre' -> MUST appear in Theatre, NOT Reels!
  const resLand20Theatre = await request(app).post('/api/posts').send({
    post_type: 'video',
    destination: 'theatre',
    videoUrl: 'https://cdn.example.com/land_20_theatre.mp4',
    width: 1920,
    height: 1080,
    duration: 20,
    caption: '20s landscape theatre clip',
  });
  assert.strictEqual(resLand20Theatre.status, 201);
  assert.strictEqual(resLand20Theatre.body.post.content_type, 'long_form');
  const land20TheatreRow = mockPool.posts.find((p) => p.id === resLand20Theatre.body.post.id);
  land20TheatreRow.media_width = 1920;
  land20TheatreRow.media_height = 1080;

  const reelsResp = await request(app).get('/api/feed/reels?limit=20');
  assert.strictEqual(reelsResp.status, 200);
  const reelIds = reelsResp.body.posts.map((p) => p.id);
  assert(reelIds.includes(portRow.id), '20s portrait reel must appear in /api/feed/reels');
  assert(reelIds.includes(vert3MinReelRow.id), 'vertical 3-min video with destination=reels MUST appear in /api/feed/reels');
  assert(!reelIds.includes(landRow.id), '3-min landscape long_form must NOT appear in /api/feed/reels');
  assert(!reelIds.includes(sqRow.id), 'square video must NOT appear in /api/feed/reels');
  assert(!reelIds.includes(land20TheatreRow.id), '20s landscape theatre must NOT appear in /api/feed/reels');

  const theatreResp = await request(app).get('/api/feed/theatre?limit=20');
  assert.strictEqual(theatreResp.status, 200);
  const theatreIds = theatreResp.body.posts.map((p) => p.id);
  assert(theatreIds.includes(landRow.id), '3-min landscape must appear in /api/feed/theatre');
  assert(theatreIds.includes(land20TheatreRow.id), 'landscape 20s with destination=theatre MUST appear in /api/feed/theatre');
  assert(!theatreIds.includes(portRow.id), '20s portrait reel must NOT appear in /api/feed/theatre');
  assert(!theatreIds.includes(vert3MinReelRow.id), 'vertical 3-min reel must NOT appear in /api/feed/theatre');
  assert(!theatreIds.includes(sqRow.id), 'square video must NOT appear in /api/feed/theatre');

  const homeResp = await request(app).get('/api/feed?limit=20');
  assert.strictEqual(homeResp.status, 200);
  const homeIds = homeResp.body.posts.map((p) => p.id);
  assert(homeIds.includes(landRow.id), 'landscape video appears in Home');
  assert(homeIds.includes(portRow.id), 'portrait reel appears in Home');
  assert(homeIds.includes(sqRow.id), 'square video appears in Home');
  assert(homeIds.includes(vert3MinReelRow.id), 'vertical 3-min reel appears in Home');
  assert(homeIds.includes(land20TheatreRow.id), 'landscape 20s theatre appears in Home');

  console.log('PASS 2: /api/feed/reels, /api/feed/theatre, and /api/feed filter purely by content_type');
  console.log('\nALL FEED RULE TESTS PASSED ✅\n');
})();

'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const postsRouterFactory = require('../routes/posts');
const linkPreviewRouterFactory = require('../routes/linkPreview');
const { formatPost } = require('../models/postModel');
const {
  createSharedPostLimiter,
  clearRecentTextPosts,
} = require('../utils/textPostModeration');

// Stub auth middleware before loading routes/feed.js so real /api/feed HTTP execution can be verified
const feedUserRef = { current: 42 };
const authModPath = require.resolve('../middleware/auth');
require.cache[authModPath] = {
  id: authModPath,
  filename: authModPath,
  loaded: true,
  exports: (req, _res, next) => {
    req.auth = { userId: feedUserRef.current, role: 'user' };
    req.user = { id: feedUserRef.current };
    next();
  },
};
const feedRouter = require('../routes/feed');

function startServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqJson(baseUrl, method, reqPath, body = null, headers = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: {
      ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, headers: res.headers, data };
}

function makeMockAuth(userIdRef) {
  return (req, res, next) => {
    req.auth = { userId: userIdRef.current, role: 'user' };
    req.user = { id: userIdRef.current };
    next();
  };
}

function makeMockPool() {
  const state = {
    nextPostId: 500,
    posts: [],
    votes: [], // { post_id, user_id, option_index }
    users: [{
      id: 42,
      name: 'Priya Sharma',
      username: 'priya_creates',
      profile_pic: 'https://cdn.example.com/p.jpg',
      identity_level: 'Creator',
      account_status: 'ACTIVE',
      is_protected: false,
      respected_videos: [],
      saved_posts: [],
      following: [],
      watched_posts: [],
      favorite_tags: {},
      favorite_creators: {},
      favorite_categories: {},
      watch_signals: [],
    }],
  };

  async function runQuery(sql, params = []) {
    const text = String(sql).trim();
    const low = text.toLowerCase();

    if (low === 'begin' || low === 'commit' || low === 'rollback') {
      return { rows: [], rowCount: 0 };
    }

    if (low.startsWith('select * from users where id = $1')) {
      const u = state.users.find((x) => x.id === Number(params[0]));
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }

    if (low.startsWith('select name, account_status from users where id = $1') || low.startsWith('select name from users where id = $1')) {
      const u = state.users.find((x) => x.id === Number(params[0]));
      return { rows: u ? [{ name: u.name, account_status: u.account_status }] : [], rowCount: u ? 1 : 0 };
    }

    if (low.includes('from posts') && low.includes("interval '60 seconds'")) {
      const uid = Number(params[0]);
      const rows = state.posts.filter((p) => p.user_id === uid && ['text', 'poll'].includes(p.post_type));
      return { rows, rowCount: rows.length };
    }

    if (low.startsWith('insert into posts')) {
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
        total_respects: 0,
        comment_count: 0,
        share_count: 0,
        save_count: 0,
        watch_count: 0,
        created_at: new Date().toISOString(),
        is_deleted: false,
      };
      state.posts.unshift(row);
      return { rows: [row], rowCount: 1 };
    }

    if (low.includes('from posts p') && low.includes('where p.id = $1')) {
      const postId = Number(params[0]);
      const viewerId = params[1] ? Number(params[1]) : null;
      const row = state.posts.find((p) => p.id === postId && !p.is_deleted);
      if (!row) return { rows: [], rowCount: 0 };
      const u = state.users.find((x) => x.id === row.user_id) || {};
      const existingVote = viewerId
        ? state.votes.find((v) => v.post_id === postId && v.user_id === viewerId)
        : null;
      return {
        rows: [{
          ...row,
          creator_username: u.username,
          creator_display_name: u.name,
          creator_avatar: u.profile_pic,
          creator_identity_level: u.identity_level,
          viewer_vote: existingVote ? existingVote.option_index : null,
          has_respected: false,
          is_following_creator: false,
        }],
        rowCount: 1,
      };
    }

    if (low.startsWith('select option_index from post_votes')) {
      const postId = Number(params[0]);
      const userId = Number(params[1]);
      const found = state.votes.find((v) => v.post_id === postId && v.user_id === userId);
      return { rows: found ? [{ option_index: found.option_index }] : [], rowCount: found ? 1 : 0 };
    }

    if (low.startsWith('insert into post_votes')) {
      const post_id = Number(params[0]);
      const user_id = Number(params[1]);
      const option_index = Number(params[2]);
      const existing = state.votes.find((v) => v.post_id === post_id && v.user_id === user_id);
      if (existing) {
        existing.option_index = option_index;
      } else {
        state.votes.push({ post_id, user_id, option_index });
      }
      return { rows: [], rowCount: 1 };
    }

    if (low.startsWith('select option_index, count(*)::int as cnt')) {
      const postId = Number(params[0]);
      const counts = new Map();
      for (const v of state.votes) {
        if (v.post_id === postId) {
          counts.set(v.option_index, (counts.get(v.option_index) || 0) + 1);
        }
      }
      const rows = Array.from(counts.entries()).map(([option_index, cnt]) => ({ option_index, cnt }));
      return { rows, rowCount: rows.length };
    }

    if (low.startsWith('update posts set poll_data = $1 where id = $2')) {
      const target = state.posts.find((p) => p.id === Number(params[1]));
      if (target) target.poll_data = JSON.parse(params[0]);
      return { rows: [], rowCount: target ? 1 : 0 };
    }

    if (low.includes('from posts p') && low.includes('left join lateral')) {
      const viewerId = Number(params[0]);
      const rows = state.posts.filter((p) => !p.is_deleted).map((row) => {
        const u = state.users.find((x) => x.id === row.user_id) || {};
        const v = state.votes.find((vt) => vt.post_id === row.id && vt.user_id === viewerId);
        return {
          ...row,
          creator_username: u.username,
          creator_display_name: u.name,
          creator_avatar: u.profile_pic,
          creator_identity_level: u.identity_level,
          has_respected: false,
          has_saved: false,
          viewer_vote: v ? v.option_index : null,
        };
      });
      return { rows, rowCount: rows.length };
    }

    if (low.includes('from user_blocks') || low.includes('from user_mutes') || low.includes('from not_interested_posts') || low.includes('from post_reports') || low.includes('from user_content_preferences')) {
      return { rows: [], rowCount: 0 };
    }
    if (low.startsWith('select id from users where id = $1')) {
      return { rows: [{ id: Number(params[0]) }], rowCount: 1 };
    }

    return { rows: [], rowCount: 0 };
  }

  return {
    state,
    query: runQuery,
    connect: async () => ({
      query: runQuery,
      release: () => {},
    }),
  };
}

(async () => {
  clearRecentTextPosts();
  const clockRef = { now: 1_700_000_000_000 };
  const userIdRef = { current: 42 };
  const limiter = createSharedPostLimiter({ now: () => clockRef.now });
  const mockPool = makeMockPool();

  // Seed one video post so /api/feed mixes text + video
  mockPool.state.posts.push({
    id: 101,
    user_id: 42,
    creator_id: 42,
    creator_name: 'Priya Sharma',
    type: 'video',
    post_type: 'video',
    content_type: 'video',
    video_url: 'https://cdn.example.com/v101.mp4',
    thumbnail_url: 'https://cdn.example.com/t101.jpg',
    caption: 'Backstage clip',
    tags: ['film'],
    total_respects: 4,
    comment_count: 1,
    share_count: 0,
    save_count: 0,
    watch_count: 12,
    created_at: new Date().toISOString(),
    is_deleted: false,
    hide_respect_count: false,
    hide_share_count: false,
    comments_enabled: true,
    reuse_enabled: true,
  });

  const app = express();
  app.use(express.json());
  app.set('db', mockPool);
  app.use((req, _res, next) => {
    req.auth = { userId: userIdRef.current, role: 'user' };
    req.user = { id: userIdRef.current };
    next();
  });

  const fakeStorage = {
    putThumb: async (_buf, { mediaUuid }) => ({ url: `https://proj.supabase.co/storage/v1/object/public/drandee-media/${mediaUuid}.png` }),
  };

  const postsRouter = postsRouterFactory(mockPool, {
    authMiddleware: makeMockAuth(userIdRef),
    rateLimiter: limiter,
    storage: fakeStorage,
    now: () => clockRef.now,
  });
  app.use('/api/posts', postsRouter);
  app.use('/api/feed', feedRouter);

  const linkPreviewRouter = linkPreviewRouterFactory({
    authMiddleware: makeMockAuth(userIdRef),
    lookupFn: async (host) => {
      if (host === 'rebind.example.com') return [{ address: '127.0.0.1', family: 4 }];
      return [{ address: '93.184.216.34', family: 4 }];
    },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Map(),
      text: async () => '<html><head><meta property="og:title" content="Example Title"><meta property="og:description" content="Sample summary"><meta property="og:image" content="https://example.com/hero.jpg"><meta property="og:site_name" content="Example"></head></html>',
    }),
  });
  app.use('/api/link-preview', linkPreviewRouter);

  // Use /api/feed without real auth by stubbing middleware at router level via real express wrapper
  // Verify feed.js route shape by calling its handler on a sub-app with auth req.auth already set:
  // Note: feedRouter attaches authMiddleware internally if unstubbed unless token valid, so also verify formatPost shape + full HTTP tests below!
  const { server, baseUrl } = await startServer(app);

  try {
    console.log('\n=== Text Post Backend Tests ===\n');

    // 1. Text post created with post_type='text' and text_body
    const rCreate = await reqJson(baseUrl, 'POST', '/api/posts', {
      post_type: 'text',
      text_body: 'Late night edit complete #filmmaking',
      reply_policy: 'no_one',
    });
    assert.strictEqual(rCreate.status, 201, `Expected 201, got ${rCreate.status}: ${JSON.stringify(rCreate.data)}`);
    assert.strictEqual(rCreate.data.post.post_type, 'text');
    assert.strictEqual(rCreate.data.post.text_body, 'Late night edit complete #filmmaking');
    assert.strictEqual(rCreate.data.post.reply_policy, 'no_one');
    assert.ok(rCreate.data.post.tags.includes('filmmaking'));
    console.log('PASS 1: text post created with post_type="text", text_body, tags, and reply_policy');

    // 2. Duplicate within 60s -> 429
    const rDup = await reqJson(baseUrl, 'POST', '/api/posts', {
      post_type: 'text',
      text_body: 'Late night edit complete #filmmaking',
    });
    assert.strictEqual(rDup.status, 429);
    assert.strictEqual(rDup.data.error, 'You just posted that. Try again in a moment.');
    console.log('PASS 2: duplicate text post within 60s returns 429 exact message');

    // 3. 501-char body rejected with 400
    clockRef.now += 65 * 1000;
    const r501 = await reqJson(baseUrl, 'POST', '/api/posts', {
      post_type: 'text',
      text_body: 'a'.repeat(501),
    });
    assert.strictEqual(r501.status, 400);
    console.log('PASS 3: 501-char body rejected with 400');

    // 4. >2 links rejected with "Max 2 links per post"
    const r3Links = await reqJson(baseUrl, 'POST', '/api/posts', {
      post_type: 'text',
      text_body: 'Check https://a.com https://b.com https://c.com',
    });
    assert.strictEqual(r3Links.status, 400);
    assert.strictEqual(r3Links.data.error, 'Max 2 links per post');
    console.log('PASS 4: 3 links rejected with "Max 2 links per post"');

    // 5. Link preview blocks SSRF targets (localhost, 10.0.0.1, DNS resolving to 127.0.0.1) & serves safe public URL
    const ssrf1 = await reqJson(baseUrl, 'GET', `/api/link-preview?url=${encodeURIComponent('http://localhost:3000/secret')}`);
    assert.strictEqual(ssrf1.status, 403);
    const ssrf2 = await reqJson(baseUrl, 'GET', `/api/link-preview?url=${encodeURIComponent('http://10.0.0.1/admin')}`);
    assert.strictEqual(ssrf2.status, 403);
    const ssrf3 = await reqJson(baseUrl, 'GET', `/api/link-preview?url=${encodeURIComponent('https://rebind.example.com')}`);
    assert.strictEqual(ssrf3.status, 403);

    const okPrev = await reqJson(baseUrl, 'GET', `/api/link-preview?url=${encodeURIComponent('https://example.com/article')}`);
    assert.strictEqual(okPrev.status, 200);
    assert.strictEqual(okPrev.data.title, 'Example Title');
    assert.strictEqual(okPrev.data.site, 'Example');
    console.log('PASS 5: link preview blocks SSRF (localhost, 10.0.0.1, DNS rebind) and parses safe OG metadata');

    // 6. Poll post creation + multi-user voting + vote switching + expiry 409
    const rPoll = await reqJson(baseUrl, 'POST', '/api/posts', {
      post_type: 'poll',
      text_body: 'Next drop format?',
      poll_data: { options: ['Short Film', 'BTS Essay'], durationDays: 3 },
    });
    assert.strictEqual(rPoll.status, 201);
    assert.strictEqual(rPoll.data.post.post_type, 'poll');
    const pollPostId = rPoll.data.post.id;

    // User A (42) votes option 0
    const v1 = await reqJson(baseUrl, 'POST', `/api/posts/${pollPostId}/vote`, { optionIndex: 0 });
    assert.strictEqual(v1.status, 200);
    assert.strictEqual(v1.data.totalVotes, 1);
    assert.strictEqual(v1.data.viewerVote, 0);
    assert.strictEqual(v1.data.options[0].votes, 1);

    // User B (99) votes option 1 -> total becomes 2, both options have 1 vote
    mockPool.state.users.push({
      id: 99,
      name: 'Rohan Mehta',
      username: 'rohan_m',
      profile_pic: null,
      identity_level: 'Creator',
      account_status: 'ACTIVE',
      is_protected: false,
      respected_videos: [],
      saved_posts: [],
      following: [],
      watched_posts: [],
      favorite_tags: {},
      favorite_creators: {},
      favorite_categories: {},
      watch_signals: [],
    });
    userIdRef.current = 99;
    feedUserRef.current = 99;
    const v2 = await reqJson(baseUrl, 'POST', `/api/posts/${pollPostId}/vote`, { optionIndex: 1 });
    assert.strictEqual(v2.status, 200);
    assert.strictEqual(v2.data.totalVotes, 2);
    assert.strictEqual(v2.data.viewerVote, 1);
    assert.strictEqual(v2.data.options[0].votes, 1);
    assert.strictEqual(v2.data.options[1].votes, 1);

    // User B switches vote to option 0 -> total stays 2, option 0 becomes 2, option 1 becomes 0
    const v3 = await reqJson(baseUrl, 'POST', `/api/posts/${pollPostId}/vote`, { optionIndex: 0 });
    assert.strictEqual(v3.status, 200);
    assert.strictEqual(v3.data.totalVotes, 2);
    assert.strictEqual(v3.data.viewerVote, 0);
    assert.strictEqual(v3.data.options[0].votes, 2);
    assert.strictEqual(v3.data.options[1].votes, 0);

    // Unvoted user (105) fetches GET /api/posts/:id and /api/feed -> sees same totals, viewerVote: null
    mockPool.state.users.push({
      id: 105,
      name: 'Ananya Verma',
      username: 'ananya_v',
      profile_pic: null,
      identity_level: 'Viewer',
      account_status: 'ACTIVE',
      is_protected: false,
      respected_videos: [],
      saved_posts: [],
      following: [],
      watched_posts: [],
      favorite_tags: {},
      favorite_creators: {},
      favorite_categories: {},
      watch_signals: [],
    });
    userIdRef.current = 105;
    feedUserRef.current = 105;
    const detailOther = await reqJson(baseUrl, 'GET', `/api/posts/${pollPostId}`);
    assert.strictEqual(detailOther.status, 200);
    assert.strictEqual(detailOther.data.post.poll_data.totalVotes, 2);
    assert.strictEqual(detailOther.data.post.poll_data.options[0].votes, 2);
    assert.strictEqual(detailOther.data.post.poll_data.options[1].votes, 0);
    assert.strictEqual(detailOther.data.post.poll_data.viewerVote, null);

    // Invalid option -> 400
    const vInvalid = await reqJson(baseUrl, 'POST', `/api/posts/${pollPostId}/vote`, { optionIndex: 99 });
    assert.strictEqual(vInvalid.status, 400);

    // Expired poll -> 409 POLL_CLOSED
    const targetPollRow = mockPool.state.posts.find((p) => p.id === pollPostId);
    targetPollRow.poll_expires_at = new Date(Date.now() - 60_000).toISOString();
    const vClosed = await reqJson(baseUrl, 'POST', `/api/posts/${pollPostId}/vote`, { optionIndex: 0 });
    assert.strictEqual(vClosed.status, 409);
    assert.strictEqual(vClosed.data.code, 'POLL_CLOSED');

    // Restore user 42 for feed parity assertion
    userIdRef.current = 42;
    feedUserRef.current = 42;
    console.log('PASS 6: poll multi-user votes, vote switching, viewerVote isolation, 400/409 verified');

    // 7. Real HTTP GET /api/feed shape parity between video and text posts
    const feedRes = await reqJson(baseUrl, 'GET', '/api/feed?limit=20&offset=0');
    assert.strictEqual(feedRes.status, 200);
    assert.strictEqual(feedRes.data.success, true);
    const feedVideo = feedRes.data.posts.find((p) => p.id === 101);
    const feedText = feedRes.data.posts.find((p) => p.id === rCreate.data.post.id);
    assert.ok(feedVideo, 'video post should appear in /api/feed');
    assert.ok(feedText, 'text post should appear in /api/feed');
    for (const key of ['id', 'post_type', 'text_body', 'poll_data', 'link_preview', 'creator', 'totalRespects', 'likeCount', 'comments', 'commentCount', 'createdAt']) {
      assert.ok(Object.prototype.hasOwnProperty.call(feedVideo, key), `feed video missing ${key}`);
      assert.ok(Object.prototype.hasOwnProperty.call(feedText, key), `feed text missing ${key}`);
    }
    assert.strictEqual(feedText.content_type, 'text');
    assert.strictEqual(feedText.text_body, 'Late night edit complete #filmmaking');
    assert.strictEqual(feedVideo.content_type, 'video');
    console.log('PASS 7: /api/feed returns text + video posts with unified shape');

    assert.ok(typeof feedRouter === 'function');
    console.log('\n======================================');
    console.log('ALL TEXT POST BACKEND TESTS PASSED');
    console.log('======================================\n');
  } finally {
    await new Promise((r) => server.close(r));
  }
  process.exit(0);
})().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

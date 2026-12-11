'use strict';
/**
 * Tests for GET /api/audio/post/:postId — protected-creator visibility rules
 * Run: pushd c:\dev\Drandee\backend && node tests\test_audio_post_visibility.js
 */

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ ${label}`);
    failed++;
  }
}

// ── Stub firebase before requiring audio.js ──────────────────────────────────
const Module = require('module');
const _load = Module._load.bind(Module);
Module._load = function (req, parent, isMain) {
  if (req === '../config/firebase') {
    return { getAuth: () => ({ verifyIdToken: async () => ({ uid: 'fb-viewer' }) }) };
  }
  if (req === '../utils/rateLimiters') {
    return { audioReadLimiter: (_r, _s, next) => next() };
  }
  if (req === '../utils/engagementVelocity') {
    return { trackAction: async () => {} };
  }
  if (req === '../utils/mediaUrl') {
    return { normalizeMediaUrl: (u) => u || null };
  }
  return _load(req, parent, isMain);
};

const makeRouter = require('../routes/audio');

// ── Pool factory ─────────────────────────────────────────────────────────────
function makePool({ postRow = null, followRow = null, blockRow = null } = {}) {
  return {
    query: async (sql) => {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.includes('FROM posts p') && s.includes('LEFT JOIN users u')) return { rows: postRow ? [postRow] : [] };
      if (s.includes('FROM follows')) return { rows: followRow ? [1] : [] };
      if (s.includes('FROM user_blocks')) return { rows: blockRow ? [1] : [] };
      return { rows: [] };
    },
  };
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function makeRes() {
  const r = { _status: 200, _body: null };
  r.status = (c) => { r._status = c; return r; };
  r.json = (b) => { r._body = b; return r; };
  return r;
}

function makeReq(postId, viewerUserId = null) {
  return {
    params: { postId: String(postId) },
    query: { page: '1', limit: '12' },
    headers: viewerUserId ? { authorization: `Bearer fake-token` } : {},
    auth: { userId: viewerUserId },
  };
}

function getHandler(router) {
  return router.stack.find((l) => l.route && l.route.path === '/post/:postId')
    .route.stack.find((l) => l.handle.length >= 2 && !l.handle.toString().includes('next()')).handle;
}

// Base row for a healthy post from a protected creator (user 3)
const BASE = {
  id: 34, type: 'video', content_type: 'video', caption: 'test',
  video_url: 'https://cdn/v.mp4', image_url: null, thumbnail_url: 'https://cdn/t.jpg',
  duration: 30, is_deleted: false, is_private: false, moderation_status: 'approved',
  rights_status: 'licensed', rights_expires_at: null,
  total_respects: 5, comment_count: 1, share_count: 0, save_count: 0, watch_count: 10,
  created_at: new Date(),
  post_owner_id: 3,
  creator_username: 'user3', creator_display_name: 'User Three',
  creator_avatar: null, creator_identity_level: null,
  creator_is_protected: true, creator_account_status: 'ACTIVE',
};

async function run() {
  console.log('\n=== test_audio_post_visibility.js ===\n');

  // 1. Stranger on protected creator → 404
  {
    console.log('1. Stranger (no auth) on protected creator');
    const pool = makePool({ postRow: BASE });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, null);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 404, 'status 404');
    assert(res._body.code === 'AUDIO_NOT_FOUND', 'code AUDIO_NOT_FOUND');
  }

  // 2. Logged-in non-follower on protected creator → 404
  {
    console.log('\n2. Non-follower (authed) on protected creator');
    const pool = makePool({ postRow: BASE, followRow: null });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, 99);  // userId 99, not following userId 3
    const res = makeRes();
    await h(req, res);
    assert(res._status === 404, 'status 404');
  }

  // 3. Approved follower on protected creator → 200
  {
    console.log('\n3. Approved follower on protected creator');
    const pool = makePool({ postRow: BASE, followRow: true });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, 99);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 200, 'status 200');
    assert(res._body.success === true, 'success true');
    assert(res._body.audio?.isOriginal === true, 'isOriginal true');
  }

  // 4. Owner of protected post → 200
  {
    console.log('\n4. Owner of protected creator post');
    const pool = makePool({ postRow: BASE, followRow: null });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, 3);  // userId 3 === post_owner_id 3
    const res = makeRes();
    await h(req, res);
    assert(res._status === 200, 'status 200');
    assert(res._body.audio?.isOriginal === true, 'isOriginal true');
  }

  // 5. Post with null creator_account_status (LEFT JOIN miss) → 200
  {
    console.log('\n5. Post with no creator row (null account_status)');
    const row = { ...BASE, creator_is_protected: false, creator_account_status: null };
    const pool = makePool({ postRow: row });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, null);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 200, 'status 200');
  }

  // 6. Deleted post → 404
  {
    console.log('\n6. Deleted post');
    const pool = makePool({ postRow: { ...BASE, creator_is_protected: false, is_deleted: true } });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, null);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 404, 'status 404');
  }

  // 7. Unapproved moderation_status → 404
  {
    console.log('\n7. moderation_status = pending');
    const pool = makePool({ postRow: { ...BASE, creator_is_protected: false, moderation_status: 'pending' } });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, null);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 404, 'status 404');
  }

  // 8. Private post, stranger → 404
  {
    console.log('\n8. Private post, stranger viewer');
    const pool = makePool({ postRow: { ...BASE, creator_is_protected: false, is_private: true } });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, 99);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 404, 'status 404');
  }

  // 9. DELETION_PENDING creator → 404
  {
    console.log('\n9. Creator account_status = DELETION_PENDING');
    const pool = makePool({ postRow: { ...BASE, creator_is_protected: false, creator_account_status: 'DELETION_PENDING' } });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, null);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 404, 'status 404');
  }

  // 10. Blocked viewer → 404
  {
    console.log('\n10. Blocked viewer');
    const pool = makePool({ postRow: { ...BASE, creator_is_protected: false }, blockRow: true });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(34, 99);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 404, 'status 404');
  }

  // 11. limit clamped to 30
  {
    console.log('\n11. limit clamp: request limit=999 → clamped to 30');
    const pool = makePool({ postRow: { ...BASE, creator_is_protected: false } });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = { ...makeReq(34, null), query: { page: '1', limit: '999' } };
    const res = makeRes();
    await h(req, res);
    assert(res._status === 200, 'status 200');
    assert(res._body.pagination?.limit <= 30, 'limit ≤ 30');
  }

  // 12. Post does not exist → 404
  {
    console.log('\n12. Post not found');
    const pool = makePool({ postRow: null });
    const router = makeRouter(pool);
    const h = getHandler(router);
    const req = makeReq(9999, null);
    const res = makeRes();
    await h(req, res);
    assert(res._status === 404, 'status 404');
    assert(res._body.code === 'AUDIO_NOT_FOUND', 'code AUDIO_NOT_FOUND');
  }

  console.log(`\n${'─'.repeat(44)}`);
  console.log(`Passed: ${passed}  Failed: ${failed}`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });

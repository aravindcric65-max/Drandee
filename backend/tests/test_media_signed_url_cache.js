'use strict';

const assert = require('assert');
const express = require('express');
const request = require('supertest');
const proxyquire = require('proxyquire').noCallThru();

const {
  DEFAULT_SIGNED_URL_TTL_SEC,
  normalizeMediaUrl,
  extractSignedUrlExpiryMs,
  isSignedUrlExpired,
  stripSignedParamsIfPublic,
  resolveMediaUrl,
  resolvePostMediaUrls,
} = require('../utils/mediaUrl');
const { TTLCache, clearPublicCaches } = require('../utils/ttlCache');
const { signStorageObject } = require('../lib/storageSupabase');

function makeJwtWithExp(expSec) {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const pay = Buffer.from(JSON.stringify({ url: 'drandee_media/private/vid.mp4', exp: expSec })).toString('base64url');
  return `${hdr}.${pay}.sig`;
}

async function runTests() {
  console.log('\n=== Durable Media Signed-URL & Cache Expiry Tests ===\n');

  const nowSec = Math.floor(Date.now() / 1000);
  const expiredSignedUrl = `https://proj.supabase.co/storage/v1/object/sign/drandee_media/private/clip.mp4?token=${makeJwtWithExp(nowSec - 120)}`;
  const freshSignedUrl = `https://proj.supabase.co/storage/v1/object/sign/drandee_media/private/clip.mp4?token=${makeJwtWithExp(nowSec + 3600)}`;
  const soonExpiringUrl = `https://proj.supabase.co/storage/v1/object/sign/drandee_media/private/clip.mp4?token=${makeJwtWithExp(nowSec + 25)}`;
  const publicUrlWithStrayToken = `https://proj.supabase.co/storage/v1/object/public/drandee_media/videos/1/clip.mp4?token=${makeJwtWithExp(nowSec - 10)}`;

  // 1. Expiry detection & public URL normalization
  assert.strictEqual(isSignedUrlExpired(expiredSignedUrl), true, 'Expired signed JWT URL must be flagged expired');
  assert.strictEqual(isSignedUrlExpired(freshSignedUrl), false, '3600s signed URL must not be flagged expired');
  assert.ok(extractSignedUrlExpiryMs(freshSignedUrl) > Date.now(), 'extractSignedUrlExpiryMs must decode JWT exp');
  assert.strictEqual(
    stripSignedParamsIfPublic(publicUrlWithStrayToken),
    'https://proj.supabase.co/storage/v1/object/public/drandee_media/videos/1/clip.mp4',
    'Public Supabase URL must stay permanent without signed token query params'
  );
  console.log('PASS 1: Signed URL expiry detection and permanent public URL preservation');

  // 2. Public objects never sign; private / expired objects re-sign on read with >= 3600s TTL
  let signCalls = [];
  const mockSignUrl = async (objectKey, expiresInSec) => {
    signCalls.push({ objectKey, expiresInSec });
    return `https://proj.supabase.co/storage/v1/object/sign/drandee_media/${objectKey}?token=${makeJwtWithExp(nowSec + expiresInSec)}`;
  };

  const resolvedPublic = await resolveMediaUrl(publicUrlWithStrayToken, {
    isPrivate: false,
    bucket: 'drandee_media',
    signUrl: mockSignUrl,
  });
  assert.strictEqual(
    resolvedPublic,
    'https://proj.supabase.co/storage/v1/object/public/drandee_media/videos/1/clip.mp4',
    'Public bucket asset must return permanent public URL'
  );
  assert.strictEqual(signCalls.length, 0, 'Public asset must never invoke signed-URL signer');

  const resolvedFromExpired = await resolveMediaUrl(expiredSignedUrl, {
    isPrivate: true,
    bucket: 'drandee_media',
    signUrl: mockSignUrl,
    expiresInSec: 30, // caller passes short TTL; must clamp >= 3600s
  });
  assert.strictEqual(signCalls.length, 1, 'Expired/private URL must sign on read');
  assert.strictEqual(signCalls[0].objectKey, 'private/clip.mp4');
  assert.ok(
    signCalls[0].expiresInSec >= DEFAULT_SIGNED_URL_TTL_SEC && signCalls[0].expiresInSec >= 3600,
    `Signed URL TTL must be >= 3600s, got ${signCalls[0].expiresInSec}`
  );
  assert.strictEqual(isSignedUrlExpired(resolvedFromExpired), false, 'Re-resolved URL must be fresh and valid');
  console.log('PASS 2: Expired signed URL re-resolves cleanly on read with >= 3600s TTL; public stays unsigned');

  // 3. resolvePostMediaUrls re-resolves expired nested post media URLs
  const postWithExpiredMedia = {
    id: 501,
    isPrivate: true,
    videoUrl: expiredSignedUrl,
    thumbnailUrl: expiredSignedUrl,
    images: [expiredSignedUrl],
    content: { videoUrl: expiredSignedUrl },
  };
  const resolvedPost = await resolvePostMediaUrls(postWithExpiredMedia, {
    bucket: 'drandee_media',
    getSignedUrl: (key, opts) => mockSignUrl(key, opts?.expiresInSec || 3600),
  });
  assert.strictEqual(isSignedUrlExpired(resolvedPost.videoUrl), false, 'resolvePostMediaUrls must refresh expired videoUrl');
  assert.strictEqual(isSignedUrlExpired(resolvedPost.thumbnailUrl), false, 'resolvePostMediaUrls must refresh expired thumbnailUrl');
  assert.strictEqual(isSignedUrlExpired(resolvedPost.images[0]), false, 'resolvePostMediaUrls must refresh expired carousel image');
  assert.strictEqual(isSignedUrlExpired(resolvedPost.content.videoUrl), false, 'resolvePostMediaUrls must refresh nested content.videoUrl');
  console.log('PASS 3: resolvePostMediaUrls refreshes expired signed URLs across post fields');

  // 4. TTLCache never caches expired URLs and clamps TTL below URL expiry
  const cache = new TTLCache({ maxEntries: 10, defaultTtlMs: 45000 });
  cache.set('expired-post', { post: { id: 1, videoUrl: expiredSignedUrl } }, 45000);
  assert.strictEqual(cache.get('expired-post'), undefined, 'TTLCache must never serve an entry with an already-expired signed URL');

  cache.set('soon-expiring', { post: { id: 2, videoUrl: soonExpiringUrl } }, 60000);
  const soonEntry = cache.store.get('soon-expiring');
  assert.ok(soonEntry, '25s-remaining URL should be cacheable within 10s window');
  assert.ok(
    soonEntry.expiresAt <= extractSignedUrlExpiryMs(soonExpiringUrl) - 15000 + 50,
    'TTLCache entry expiresAt must be clamped below signed URL expiry minus safety skew'
  );

  // Simulate cached URL that expired after insertion
  cache.store.set('stale-in-store', {
    value: { post: { id: 3, videoUrl: expiredSignedUrl } },
    expiresAt: Date.now() + 60000,
  });
  assert.strictEqual(cache.get('stale-in-store'), undefined, 'TTLCache.get must evict entries whose embedded signed URL expired');
  console.log('PASS 4: TTLCache never serves or retains cache entries older than URL expiry');

  // 5. signStorageObject invokes Supabase sign endpoint with >= 3600s expiresIn
  let capturedFetch = null;
  const signedOut = await signStorageObject({
    objectKey: 'videos/9/private.mp4',
    expiresInSec: 120, // should clamp up to 3600
    origin: 'https://proj.supabase.co',
    bucket: 'drandee_media',
    key: 'sb_secret_unit_test_only',
    fetchImpl: async (url, init) => {
      capturedFetch = { url, init };
      return {
        ok: true,
        status: 200,
        json: async () => ({ signedURL: `/object/sign/drandee_media/videos/9/private.mp4?token=${makeJwtWithExp(nowSec + 3600)}` }),
      };
    },
  });
  assert.strictEqual(
    capturedFetch.url,
    'https://proj.supabase.co/storage/v1/object/sign/drandee_media/videos/9/private.mp4'
  );
  assert.strictEqual(JSON.parse(capturedFetch.init.body).expiresIn, 3600);
  assert.ok(signedOut.startsWith('https://proj.supabase.co/storage/v1/object/sign/'));
  console.log('PASS 5: signStorageObject requests >= 3600s signed URL from Supabase Storage API');

  // 6. Privacy flip clears public caches cleanly
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-jwt-secret';
  cache.set('public-feed-item', { id: 77, videoUrl: normalizeMediaUrl('https://cdn.example.com/77.mp4') }, 45000);
  assert.ok(cache.get('public-feed-item'), 'Cache item should be present before privacy flip');

  const createPostsRouter = proxyquire('../routes/posts', {
    '../middleware/auth': (req, _res, next) => {
      req.auth = { userId: 9 };
      next();
    },
    '../middleware/security': {
      createPrivacyAudit: () => (_req, _res, next) => next(),
      '@noCallThru': false,
    },
  });
  let postUpdated = false;
  const mockPool = {
    query: async (sql) => {
      if (/UPDATE posts/i.test(sql)) {
        postUpdated = true;
        return { rows: [{ id: 77, user_id: 9, creator_id: 9, comments_enabled: false }], rowCount: 1 };
      }
      if (/FROM posts/i.test(sql)) {
        return {
          rows: [{
            id: 77,
            user_id: 9,
            creator_id: 9,
            creator_username: 'creator',
            creator_name: 'Creator',
            visibility: 'public',
            comments_enabled: !postUpdated,
            tags: [],
            content_type: 'video',
            video_url: 'https://cdn.example.com/77.mp4',
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const app = express();
  app.use(express.json());
  app.use('/api/posts', createPostsRouter(mockPool));

  const res = await request(app)
    .put('/api/posts/77/privacy')
    .send({ commentsEnabled: false });

  assert.strictEqual(
    res.status,
    200,
    `Expected 200 from PUT /api/posts/77/privacy, got ${res.status}: ${JSON.stringify(res.body)}`
  );
  assert.strictEqual(cache.get('public-feed-item'), undefined, 'Flipping post privacy must clear public caches');
  clearPublicCaches();
  console.log('PASS 6: Privacy transition clears public caches immediately');

  console.log('\nAll durable signed-URL & cache tests passed!\n');
}

runTests().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});

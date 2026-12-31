'use strict';

const { pool: defaultPool } = require('../../config/database');
const defaultStorage = require('../../lib/storage');

function parseMediaKeys(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

function isManagedStorageAsset(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || /^data:/i.test(trimmed)) return false;
  if (!/^https?:\/\//i.test(trimmed)) return true; // object key or relative /uploads path
  return trimmed.includes('/storage/v1/object/public/') || trimmed.includes('/uploads/') || trimmed.includes('/media/');
}

const postsUpdatedAtCache = new WeakMap();

async function checkPostsHasUpdatedAt(pool) {
  if (!pool || typeof pool.query !== 'function') return false;
  if (postsUpdatedAtCache.has(pool)) {
    return postsUpdatedAtCache.get(pool);
  }
  let hasCol = false;
  try {
    const colRes = await pool.query(
      `SELECT 1
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'posts'
         AND column_name = 'updated_at'
       LIMIT 1`
    );
    hasCol = Boolean(colRes?.rows?.length > 0 && colRes.rows[0]?.['?column?'] !== 0);
  } catch {
    hasCol = false;
  }
  postsUpdatedAtCache.set(pool, hasCol);
  return hasCol;
}

async function verifyAssetAvailable(storage, assetRef) {
  if (!assetRef || /^data:/i.test(String(assetRef).trim())) return true;
  if (!storage) return true;
  if (typeof storage.exists === 'function') {
    return Boolean(await storage.exists(assetRef));
  }
  if (typeof storage.assetExists === 'function') {
    return Boolean(await storage.assetExists(assetRef));
  }
  return true;
}

function collectPrimaryAssetRefs(post, mediaKeys) {
  const refs = [];
  const addRef = (v) => {
    if (typeof v === 'string' && v.trim() && !/^data:/i.test(v.trim())) {
      refs.push(v.trim());
    } else if (v && typeof v === 'object') {
      addRef(v.url || v.imageUrl || v.key || v.path);
    }
  };

  addRef(mediaKeys?.videoKey);
  addRef(mediaKeys?.videoPath);
  addRef(mediaKeys?.videoUrl);
  addRef(mediaKeys?.video);
  addRef(post?.video_url);
  addRef(mediaKeys?.imageKey);
  addRef(mediaKeys?.imagePath);
  addRef(mediaKeys?.imageUrl);
  addRef(post?.image_url);

  const imageLists = [mediaKeys?.imagePaths, mediaKeys?.images, parseMediaKeys(post?.images)];
  for (const list of imageLists) {
    if (Array.isArray(list)) {
      for (const item of list) addRef(item);
    }
  }

  return Array.from(new Set(refs));
}

/**
 * Verifies uploaded assets and transitions a post from 'processing' -> 'ready'
 * (or 'scheduled' when scheduled_at is in the future), or 'failed' with publish_error.
 */
async function publishPost(jobData = {}, deps = {}) {
  const pool = deps.pool || defaultPool;
  const storage = deps.storage || defaultStorage;
  const now = deps.now || (() => Date.now());
  const startedAt = now();
  const postId = Number(jobData?.postId);

  if (!Number.isInteger(postId) || postId <= 0) {
    throw new Error('Valid postId is required for publishPost');
  }

  const markFailed = async (reasonMsg) => {
    const errText = String(reasonMsg || 'Publish verification failed').slice(0, 500);
    try {
      const hasUpdated = await checkPostsHasUpdatedAt(pool);
      const setUpdated = hasUpdated ? ', updated_at = NOW()' : '';
      await pool.query(
        `UPDATE posts
         SET status = 'failed',
             publish_error = $1${setUpdated}
         WHERE id = $2`,
        [errText, postId]
      );
    } catch {
      // ignore secondary DB update failure
    }
    return { ok: false, postId, status: 'failed', error: errText };
  };

  try {
    const res = await pool.query(
      `SELECT id, user_id, creator_id, post_type, content_type, video_url, image_url,
              thumbnail_url, images, scheduled_at, media_keys, status, is_deleted
       FROM posts
       WHERE id = $1
       LIMIT 1`,
      [postId]
    );

    const post = res.rows?.[0];
    if (!post) {
      console.error('[publishPost] post not found', { postId });
      await markFailed('POST_NOT_FOUND');
      return { ok: false, postId, status: 'failed', skipped: true, reason: 'not_found_or_deleted' };
    }
    if (post.is_deleted) {
      return { skipped: true, reason: 'not_found_or_deleted' };
    }

    const mediaKeys = parseMediaKeys(post.media_keys);
    const primaryRefs = collectPrimaryAssetRefs(post, mediaKeys);
    const isTextOnly =
      (post.post_type === 'text' || post.post_type === 'poll' || post.content_type === 'text') &&
      primaryRefs.length === 0;

    if (!isTextOnly && primaryRefs.length > 0) {
      const hasExistsProbe = Boolean(deps.storage?.exists || deps.storage?.assetExists);
      for (const ref of primaryRefs) {
        if (hasExistsProbe || isManagedStorageAsset(ref)) {
          const exists = await verifyAssetAvailable(storage, ref);
          if (!exists) {
            const missingErr = new Error('MEDIA_MISSING');
            missingErr.code = 'MEDIA_MISSING';
            throw missingErr;
          }
        }
      }
    }

    const thumbRef = mediaKeys?.thumbKey || mediaKeys?.thumbnailUrl || post.thumbnail_url || null;
    if (
      thumbRef &&
      !/^data:/i.test(String(thumbRef).trim()) &&
      (Boolean(deps.storage?.exists || deps.storage?.assetExists) || isManagedStorageAsset(thumbRef))
    ) {
      const thumbExists = await verifyAssetAvailable(storage, thumbRef);
      if (!thumbExists && Boolean(deps.requireThumb)) {
        const thumbErr = new Error('MEDIA_MISSING');
        thumbErr.code = 'MEDIA_MISSING';
        throw thumbErr;
      }
    }

    const rawWidth = jobData?.width ?? mediaKeys?.width ?? post.width;
    const rawHeight = jobData?.height ?? mediaKeys?.height ?? post.height;
    const width = Number(rawWidth || 0) > 0 ? Math.round(Number(rawWidth)) : null;
    const height = Number(rawHeight || 0) > 0 ? Math.round(Number(rawHeight)) : null;
    if ((width || height) && post.video_url) {
      await pool.query(
        `UPDATE media
         SET width = COALESCE($1, width),
             height = COALESCE($2, height),
             updated_at = NOW()
         WHERE video_url = $3`,
        [width, height, post.video_url]
      ).catch(() => {});
    }

    // Never throw when dimensions are missing; default unspecified video content_type safely to 'video'.
    const fallbackContentType =
      post.content_type ||
      (post.post_type === 'photo' ? 'image' : post.post_type === 'text' || post.post_type === 'poll' ? 'text' : 'video');
    if (!post.content_type && fallbackContentType) {
      await pool.query(
        `UPDATE posts SET content_type = $1 WHERE id = $2 AND content_type IS NULL`,
        [fallbackContentType, postId]
      ).catch(() => {});
    }

    const scheduledMs = post.scheduled_at ? new Date(post.scheduled_at).getTime() : null;
    const isFutureScheduled = Number.isFinite(scheduledMs) && scheduledMs > now();
    const nextStatus = isFutureScheduled ? 'scheduled' : 'ready';
    if (nextStatus === 'ready' && typeof global.__drandeeInvalidateSitemapCache === 'function') {
      try { global.__drandeeInvalidateSitemapCache(); } catch (_) {}
    }

    const hasUpdated = await checkPostsHasUpdatedAt(pool);
    const setUpdated = hasUpdated ? ', updated_at = NOW()' : '';
    await pool.query(
      `UPDATE posts
       SET status = $1,
           publish_error = NULL${setUpdated}
       WHERE id = $2`,
      [nextStatus, postId]
    );

    if (nextStatus === 'ready') {
      await pool.query(
        `INSERT INTO feed_cache_invalidations (user_id, reason)
         VALUES ($1, $2)`,
        [post.user_id || post.creator_id || null, 'post_published']
      ).catch(() => {});
    }

    const ms = Math.max(0, now() - startedAt);
    console.log('✅ publishPost ready', { postId, ms });

    return { ok: true, postId, status: nextStatus, ms };
  } catch (err) {
    console.error('[publishPost] failed', err?.stack || err);
    return markFailed(err?.message || 'Publish verification failed');
  }
}

/**
 * Publishes any due scheduled posts where scheduled_at <= NOW().
 */
async function publishScheduledPosts(deps = {}) {
  const pool = deps.pool || defaultPool;
  const res = await pool.query(
    `UPDATE posts
     SET status = 'ready',
         publish_error = NULL
     WHERE is_deleted = false
       AND status IN ('scheduled', 'processing')
       AND scheduled_at IS NOT NULL
       AND scheduled_at <= NOW()
     RETURNING id, user_id, creator_id`
  );

  for (const row of res.rows || []) {
    await pool.query(
      `INSERT INTO feed_cache_invalidations (user_id, reason)
       VALUES ($1, $2)`,
      [row.user_id || row.creator_id || null, 'scheduled_post_published']
    ).catch(() => {});
  }

  return res.rows || [];
}

/**
 * Enqueues a publishPost job on BullMQ when Redis is configured, or runs in-process
 * asynchronously when Redis is disabled (so POST /api/posts returns immediately).
 */
async function enqueuePublishPost(jobData = {}, deps = {}) {
  const postId = Number(jobData?.postId);
  if (!Number.isInteger(postId) || postId <= 0) {
    return { queued: false, reason: 'invalid_post_id' };
  }

  if (deps.queue && typeof deps.queue.add === 'function') {
    await deps.queue.add('publishPost', jobData, {
      jobId: `publish-post:${postId}:${Date.now()}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: true,
    });
    return { queued: true, mode: 'queue', postId };
  }

  const redisEnabled = process.env.REDIS_ENABLED === 'true' && Boolean(process.env.REDIS_URL);
  if (redisEnabled && !deps.inProcessOnly) {
    try {
      const { Queue } = require('bullmq');
      const IORedis = require('ioredis');
      const conn = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null });
      const queue = new Queue('PublishPost', { connection: conn });
      await queue.add('publishPost', jobData, {
        jobId: `publish-post:${postId}:${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
      });
      await queue.close().catch(() => {});
      await conn.quit().catch(() => {});
      return { queued: true, mode: 'bullmq', postId };
    } catch {
      // Fall back to in-process background execution below
    }
  }

  setImmediate(() => {
    publishPost(jobData, deps).catch((err) => {
      console.error('[publishPost] background error:', err?.message || err);
    });
  });
  return { queued: true, mode: 'in_process', postId };
}

module.exports = {
  publishPost,
  publishScheduledPosts,
  enqueuePublishPost,
};

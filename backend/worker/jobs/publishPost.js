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
  if (!trimmed) return false;
  if (!/^https?:\/\//i.test(trimmed)) return true; // object key or relative /uploads path
  return trimmed.includes('/storage/v1/object/public/') || trimmed.includes('/uploads/') || trimmed.includes('/media/');
}

async function verifyAssetAvailable(storage, assetRef) {
  if (!assetRef) return true;
  if (!storage || typeof storage.assetExists !== 'function') return true;
  return Boolean(await storage.assetExists(assetRef));
}

/**
 * Verifies uploaded assets and transitions a post from 'processing' -> 'ready'
 * (or 'scheduled' when scheduled_at is in the future), or 'failed' with publish_error.
 */
async function publishPost(jobData = {}, deps = {}) {
  const pool = deps.pool || defaultPool;
  const storage = deps.storage || defaultStorage;
  const now = deps.now || (() => Date.now());
  const postId = Number(jobData?.postId);

  if (!Number.isInteger(postId) || postId <= 0) {
    throw new Error('Valid postId is required for publishPost');
  }

  const res = await pool.query(
    `SELECT id, user_id, creator_id, post_type, content_type, video_url, image_url,
            thumbnail_url, images, scheduled_at, media_keys, status, is_deleted
     FROM posts
     WHERE id = $1
     LIMIT 1`,
    [postId]
  );

  const post = res.rows?.[0];
  if (!post || post.is_deleted) {
    return { skipped: true, reason: 'not_found_or_deleted' };
  }

  const mediaKeys = parseMediaKeys(post.media_keys);
  const primaryRef =
    mediaKeys?.videoKey ||
    post.video_url ||
    mediaKeys?.imageKey ||
    post.image_url ||
    null;

  try {
    const isTextOnly =
      (post.post_type === 'text' || post.post_type === 'poll' || post.content_type === 'text') &&
      !primaryRef;

    if (!isTextOnly && primaryRef) {
      const shouldCheckPrimary = Boolean(deps.storage?.assetExists) || isManagedStorageAsset(primaryRef);
      if (shouldCheckPrimary) {
        const exists = await verifyAssetAvailable(storage, primaryRef);
        if (!exists) {
          throw new Error('Uploaded media asset is missing or inaccessible in storage');
        }
      }
    }

    const thumbRef = mediaKeys?.thumbKey || post.thumbnail_url || null;
    if (thumbRef && (Boolean(deps.storage?.assetExists) || isManagedStorageAsset(thumbRef))) {
      const thumbExists = await verifyAssetAvailable(storage, thumbRef);
      if (!thumbExists && Boolean(deps.requireThumb)) {
        throw new Error('Thumbnail asset missing in storage');
      }
    }

    const width = Number(jobData?.width || 0) > 0 ? Math.round(Number(jobData.width)) : null;
    const height = Number(jobData?.height || 0) > 0 ? Math.round(Number(jobData.height)) : null;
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

    const scheduledMs = post.scheduled_at ? new Date(post.scheduled_at).getTime() : null;
    const isFutureScheduled = Number.isFinite(scheduledMs) && scheduledMs > now();
    const nextStatus = isFutureScheduled ? 'scheduled' : 'ready';

    await pool.query(
      `UPDATE posts
       SET status = $1,
           publish_error = NULL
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

    return { ok: true, postId, status: nextStatus };
  } catch (err) {
    const errMsg = String(err?.message || 'Publish verification failed').slice(0, 500);
    await pool.query(
      `UPDATE posts
       SET status = 'failed',
           publish_error = $1
       WHERE id = $2`,
      [errMsg, postId]
    ).catch(() => {});
    return { ok: false, postId, status: 'failed', error: errMsg };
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

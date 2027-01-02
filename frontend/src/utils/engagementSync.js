import { useEffect } from 'react';
import { API_URL } from '../api';
import { mergeEngagementIntoPost, normalizeEngagement, normalizePost } from './normalizePost';
import { hasExpiredSignedMedia } from './mediaUrl';

const STALE_AFTER_MS = 30 * 1000;
const postCache = new Map();
const pendingRefreshIds = new Set();

function toKey(postId) {
  return postId === null || postId === undefined ? '' : String(postId);
}

export function upsertCachedPost(post, { stampFresh = true } = {}) {
  const key = toKey(post?.id);
  if (!key) return post;
  const existing = postCache.get(key);
  const now = Date.now();
  const base = existing?.post ? { ...existing.post, ...post } : { ...post };
  const merged = mergeEngagementIntoPost(base, normalizeEngagement(post));
  if (post?.poll_data || post?.pollData || existing?.post?.poll_data) {
    merged.poll_data = post?.poll_data || post?.pollData || existing?.post?.poll_data;
  }
  postCache.set(key, {
    post: merged,
    fetchedAt: stampFresh ? now : (existing?.fetchedAt || now),
  });
  return merged;
}

export function upsertCachedPosts(posts) {
  if (!Array.isArray(posts)) return [];
  return posts.map((p) => (p && p.id ? upsertCachedPost(p) : p));
}

export function getCachedPost(postId) {
  const key = toKey(postId);
  if (!key) return null;
  const entry = postCache.get(key);
  if (!entry?.post) return null;
  if (hasExpiredSignedMedia(entry.post)) {
    postCache.delete(key);
    return null;
  }
  return entry.post;
}

export function overlayCachedPost(post) {
  if (!post || !post.id) return post;
  const cached = getCachedPost(post.id);
  if (!cached) return post;
  const next = mergeEngagementIntoPost(post, normalizeEngagement(cached));
  if (cached.poll_data) {
    next.poll_data = cached.poll_data;
  }
  return next;
}

export function buildEngagementFromDelta(post, action, delta) {
  const current = normalizeEngagement(post || {});
  const next = { ...current };

  if (action === 'respect') {
    next.respectCount = Math.max(0, current.respectCount + delta);
    next.hasRespected = delta > 0;
  } else if (action === 'comment') {
    next.commentCount = Math.max(0, current.commentCount + delta);
  } else if (action === 'share') {
    next.shareCount = Math.max(0, current.shareCount + delta);
  } else if (action === 'save') {
    next.saveCount = Math.max(0, current.saveCount + delta);
    next.hasSaved = delta > 0;
  } else if (action === 'view') {
    next.viewCount = Math.max(0, current.viewCount + delta);
  }

  return next;
}

export function applyEngagementEventToPosts(posts, detail) {
  const { postId, engagement, action, delta } = detail || {};
  if (!postId || !Array.isArray(posts)) return posts;

  const idx = posts.findIndex((p) => String(p.id) === String(postId));
  if (idx === -1) return posts;

  const newPosts = [...posts];
  const post = newPosts[idx];

  if (engagement) {
    newPosts[idx] = mergeEngagementIntoPost(post, engagement);
  } else if (action && typeof delta === 'number') {
    newPosts[idx] = mergeEngagementIntoPost(post, buildEngagementFromDelta(post, action, delta));
  }

  return newPosts;
}

export function applyPollEventToPosts(posts, detail) {
  const { postId, poll_data: pollData } = detail || {};
  if (!postId || !pollData || !Array.isArray(posts)) return posts;

  const idx = posts.findIndex((p) => String(p.id) === String(postId));
  if (idx === -1) return posts;

  const newPosts = [...posts];
  newPosts[idx] = {
    ...newPosts[idx],
    poll_data: pollData,
  };
  return newPosts;
}

export function dispatchEngagementUpdated(postId, engagement, action, delta) {
  const key = toKey(postId);
  if (key) {
    const entry = postCache.get(key);
    const basePost = entry?.post || { id: postId };
    const nextEngagement =
      engagement ||
      (action && typeof delta === 'number' ? buildEngagementFromDelta(basePost, action, delta) : null);
    if (nextEngagement) {
      postCache.set(key, {
        post: mergeEngagementIntoPost(basePost, nextEngagement),
        fetchedAt: entry?.fetchedAt || Date.now(),
      });
    }
  }
  window.dispatchEvent(
    new CustomEvent('engagement_updated', {
      detail: { postId, engagement, action, delta },
    })
  );
}

export function dispatchPollUpdated(postId, pollData) {
  const key = toKey(postId);
  if (key && pollData) {
    const entry = postCache.get(key);
    postCache.set(key, {
      post: { ...(entry?.post || { id: postId }), poll_data: pollData },
      fetchedAt: entry?.fetchedAt || Date.now(),
    });
  }
  window.dispatchEvent(
    new CustomEvent('poll_updated', {
      detail: { postId, poll_data: pollData },
    })
  );
}

export async function refreshStalePost(postId, { force = false, maxAgeMs = STALE_AFTER_MS } = {}) {
  const key = toKey(postId);
  if (!key || pendingRefreshIds.has(key)) return null;
  const entry = postCache.get(key);
  if (!force && entry && Date.now() - entry.fetchedAt < maxAgeMs && !hasExpiredSignedMedia(entry.post)) {
    return entry.post;
  }

  pendingRefreshIds.add(key);
  try {
    const res = await fetch(`${API_URL}/api/posts/${encodeURIComponent(key)}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.success || !data.post) return null;
    const normalized = normalizePost(data.post) || data.post;
    const updated = upsertCachedPost(normalized, { stampFresh: true });
    dispatchEngagementUpdated(key, normalizeEngagement(updated));
    if (updated?.poll_data) {
      dispatchPollUpdated(key, updated.poll_data);
    }
    return updated;
  } catch {
    return null;
  } finally {
    pendingRefreshIds.delete(key);
  }
}

export function usePostFocusSync(postId, maxAgeMs = STALE_AFTER_MS) {
  useEffect(() => {
    const key = toKey(postId);
    if (!key) return undefined;
    const onActive = () => {
      if (document.visibilityState === 'hidden') return;
      refreshStalePost(key, { maxAgeMs });
    };
    window.addEventListener('focus', onActive);
    document.addEventListener('visibilitychange', onActive);
    return () => {
      window.removeEventListener('focus', onActive);
      document.removeEventListener('visibilitychange', onActive);
    };
  }, [postId, maxAgeMs]);
}

export function dispatchPostDeleted(postId) {
  const key = toKey(postId);
  if (key) postCache.delete(key);
  window.dispatchEvent(
    new CustomEvent('post_deleted', {
      detail: { postId },
    })
  );
}

const RECENT_PUBLISHED_POSTS = [];

export function getRecentPublishedPosts() {
  return [...RECENT_PUBLISHED_POSTS];
}

export function dispatchNewPostPublished(post) {
  if (post && post.id) {
    upsertCachedPost(post);
    if (!RECENT_PUBLISHED_POSTS.some((p) => String(p.id) === String(post.id))) {
      RECENT_PUBLISHED_POSTS.unshift(post);
      if (RECENT_PUBLISHED_POSTS.length > 20) RECENT_PUBLISHED_POSTS.pop();
    }
  }
  window.dispatchEvent(
    new CustomEvent('new_post_published', {
      detail: post,
    })
  );
}

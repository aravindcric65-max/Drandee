import { mergeEngagementIntoPost, normalizeEngagement } from './normalizePost';

export function buildEngagementFromDelta(post, action, delta) {
  const current = normalizeEngagement(post);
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
  if (!postId) return posts;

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

export function dispatchEngagementUpdated(postId, engagement, action, delta) {
  window.dispatchEvent(
    new CustomEvent('engagement_updated', {
      detail: { postId, engagement, action, delta },
    })
  );
}

export function dispatchPostDeleted(postId) {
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
  if (post && post.id && !RECENT_PUBLISHED_POSTS.some((p) => String(p.id) === String(post.id))) {
    RECENT_PUBLISHED_POSTS.unshift(post);
    if (RECENT_PUBLISHED_POSTS.length > 20) RECENT_PUBLISHED_POSTS.pop();
  }
  window.dispatchEvent(
    new CustomEvent('new_post_published', {
      detail: post,
    })
  );
}

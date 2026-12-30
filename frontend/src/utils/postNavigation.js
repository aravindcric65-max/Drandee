import { determineContentType } from './contentType';
import { getCachedPost, overlayCachedPost, upsertCachedPost } from './engagementSync';
import { isReelsEligibleOrientation } from './feedMediaRatio';
import { resolveMediaUrl } from './mediaUrl';

const SCROLL_STORAGE_PREFIX = 'drandee_profile_scroll:';

export function getPostAspectRatio(post) {
  if (!post) return null;
  const raw = post.aspectRatio ?? post.aspect_ratio ?? post.content?.aspectRatio ?? post.media?.aspectRatio;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const parts = trimmed.match(/^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/i);
    if (parts) {
      const w = parseFloat(parts[1]);
      const h = parseFloat(parts[2]);
      if (w > 0 && h > 0) return w / h;
    }
    const num = parseFloat(trimmed);
    if (Number.isFinite(num) && num > 0) return num;
  }

  const w = Number(post.width ?? post.media?.width ?? post.content?.width ?? post.media_width);
  const h = Number(post.height ?? post.media?.height ?? post.content?.height ?? post.media_height);
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
    return w / h;
  }
  return null;
}

export function isPortraitVideoPost(post) {
  if (!post) return false;
  const ct = determineContentType(post);
  if (ct !== 'video') return false;
  const storedCt = String(post.content_type || '').toLowerCase();
  if (storedCt === 'reel') return true;
  if (storedCt === 'long_form') return false;
  if (storedCt === 'video' && String(post.type || '').toLowerCase() === 'home') return false;
  return isReelsEligibleOrientation(post) && String(post.type || '').toLowerCase() !== 'landscape';
}

export function isLandscapeVideoPost(post) {
  if (!post) return false;
  const ct = determineContentType(post);
  if (ct !== 'video') return false;
  const storedCt = String(post.content_type || '').toLowerCase();
  if (storedCt === 'long_form') return true;
  if (storedCt === 'reel') return false;
  if (storedCt === 'video' && String(post.type || '').toLowerCase() === 'home') return false;
  const ratio = getPostAspectRatio(post);
  if (ratio !== null) {
    return ratio >= 1.2;
  }
  return String(post.type || '').toLowerCase() === 'landscape';
}

export function buildTheatreSources(post) {
  if (!post) return [];
  const rawQualities = post.qualities || post.content?.qualities || post.sources;
  const list = [];
  if (Array.isArray(rawQualities)) {
    for (let idx = 0; idx < rawQualities.length; idx += 1) {
      const q = rawQualities[idx];
      if (!q) continue;
      const src = resolveMediaUrl(q.src || q.url || q.videoUrl);
      if (!src) continue;
      const label = q.label || q.quality || (idx === 0 ? 'Auto' : `${q.height || 720}p`);
      list.push({ src, label: String(label) });
    }
  } else if (rawQualities && typeof rawQualities === 'object') {
    for (const [label, url] of Object.entries(rawQualities)) {
      const src = resolveMediaUrl(url);
      if (label && src) list.push({ label, src });
    }
  }
  if (list.length > 0) return list;

  const fallbackSrc = resolveMediaUrl(
    post.media_url || post.videoUrl || post.video_url || post.content?.videoUrl || post.url || ''
  );
  if (!fallbackSrc) return [];
  return [{ src: fallbackSrc, label: 'Auto' }];
}

export function resolveGridPostTarget(post) {
  if (!post || !post.id) return { kind: 'detail', path: '/' };
  const postType = String(post.post_type || post.postType || '').toLowerCase();
  if (postType === 'text' || postType === 'poll' || Boolean(post.text_body)) {
    return { kind: 'detail', path: `/post/${post.id}` };
  }

  const hasVideoUrl = Boolean(post.videoUrl || post.video_url || post.content?.videoUrl);
  const ct = post.content_type || determineContentType(post);
  const hasImages =
    (Array.isArray(post.images) && post.images.length > 0) ||
    (Array.isArray(post.content?.images) && post.content.images.length > 0) ||
    ct === 'image' ||
    ct === 'carousel' ||
    ct === 'photo';

  if (hasImages && !hasVideoUrl) {
    return { kind: 'detail', path: `/post/${post.id}` };
  }

  if (ct === 'video' || hasVideoUrl) {
    const storedCt = String(post.content_type || '').toLowerCase();
    if (storedCt === 'long_form') {
      return { kind: 'theatre', path: `/theatre?post=${encodeURIComponent(post.id)}` };
    }
    if (storedCt === 'reel') {
      return { kind: 'reels', path: `/reels?post=${encodeURIComponent(post.id)}` };
    }
    if (storedCt === 'video' && String(post.type || '').toLowerCase() === 'home') {
      return { kind: 'detail', path: `/post/${post.id}` };
    }
    if (isLandscapeVideoPost(post)) {
      return { kind: 'theatre', path: `/theatre?post=${encodeURIComponent(post.id)}` };
    }
    if (isPortraitVideoPost(post)) {
      return { kind: 'reels', path: `/reels?post=${encodeURIComponent(post.id)}` };
    }
    return { kind: 'detail', path: `/post/${post.id}` };
  }

  return { kind: 'detail', path: `/post/${post.id}` };
}

export function saveProfileScrollPosition(routeKey, scrollTop) {
  if (typeof window === 'undefined' || !routeKey) return;
  const val = Math.max(0, Math.round(Number(scrollTop || 0)));
  try {
    sessionStorage.setItem(`${SCROLL_STORAGE_PREFIX}${routeKey}`, String(val));
  } catch {
    // ignore storage limits
  }
  try {
    if (window.history?.replaceState) {
      const nextState = { ...(window.history.state || {}), profileScrollTop: val };
      window.history.replaceState(nextState, '');
    }
  } catch {
    // ignore history errors
  }
}

export function consumeProfileScrollPosition(routeKey) {
  if (typeof window === 'undefined') return null;
  const stateScroll = window.history?.state?.profileScrollTop;
  if (Number.isFinite(Number(stateScroll)) && Number(stateScroll) >= 0) {
    return Number(stateScroll);
  }
  if (!routeKey) return null;
  try {
    const raw = sessionStorage.getItem(`${SCROLL_STORAGE_PREFIX}${routeKey}`);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function openPostFromGrid(
  post,
  {
    navigate,
    queue = [],
    fromPath,
    scrollTop = 0,
    sourceUserId = null,
  } = {}
) {
  if (!post || !post.id || typeof navigate !== 'function') return null;

  const hydrated = overlayCachedPost(post);
  upsertCachedPost(hydrated);

  const currentRouteKey =
    fromPath ||
    (typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/profile');

  saveProfileScrollPosition(currentRouteKey, scrollTop);

  const target = resolveGridPostTarget(hydrated);
  const storedCt = String(hydrated.content_type || '').toLowerCase();
  if (target.kind === 'reels' && storedCt === 'reel') {
    const ratio = getPostAspectRatio(hydrated);
    if (ratio !== null && ratio >= 1.2) {
      console.warn(
        '[postNavigation] Landscape video routed to Reels per user choice (content_type=reel):',
        hydrated.id
      );
    }
  }
  const queueList = Array.isArray(queue) ? queue : [];

  if (target.kind === 'reels') {
    const portraitQueue = queueList
      .filter((item) => item && item.id != null && isPortraitVideoPost(item))
      .map((item) => overlayCachedPost(getCachedPost(item.id) || item));
    if (!portraitQueue.some((item) => String(item.id) === String(hydrated.id))) {
      portraitQueue.unshift(hydrated);
    }
    navigate(target.path, {
      state: {
        post: hydrated,
        queue: portraitQueue,
        sourceUserId,
        from: currentRouteKey,
        scrollTop,
      },
    });
    return target;
  }

  if (target.kind === 'theatre') {
    const landscapeQueue = queueList
      .filter((item) => item && item.id != null && isLandscapeVideoPost(item))
      .map((item) => overlayCachedPost(getCachedPost(item.id) || item));
    if (!landscapeQueue.some((item) => String(item.id) === String(hydrated.id))) {
      landscapeQueue.unshift(hydrated);
    }
    navigate(target.path, {
      state: {
        post: hydrated,
        queue: landscapeQueue,
        sourceUserId,
        from: currentRouteKey,
        scrollTop,
      },
    });
    return target;
  }

  navigate(target.path, {
    state: {
      post: hydrated,
      sourceUserId,
      from: currentRouteKey,
      scrollTop,
    },
  });
  return target;
}

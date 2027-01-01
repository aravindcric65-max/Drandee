import React, { useState, useEffect, useRef, useCallback, useMemo, useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import FeedItem from './FeedItem';
import FeedSkeleton from './FeedSkeleton';
import FeedError from './FeedError';
import FeedEmpty from './FeedEmpty';
import FeedEnd from './FeedEnd';
import {
  applyEngagementEventToPosts,
  applyPollEventToPosts,
  getRecentPublishedPosts,
  overlayCachedPost,
  refreshStalePost,
  upsertCachedPosts,
} from '../../utils/engagementSync';
import { UserContext } from '../../context/UserContext';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { useVisibilityRefresh } from '../../hooks/useVisibilityRefresh';
import { API_URL } from '../../api';

const VALID_MODES = ['for_you', 'following', 'local'];
const FEED_STALE_MS = 60 * 1000;

const feedCache = new Map();

const getCacheKey = (userId, mode) => `${userId ? String(userId) : 'anon'}:${VALID_MODES.includes(mode) ? mode : 'for_you'}`;

const createEmptyCacheEntry = () => ({
  posts: null,
  cursor: null,
  hasMore: true,
  scrollTop: 0,
  emptyReason: null,
  fetchedAt: 0,
});

const getCacheEntry = (userId, mode) => {
  const key = getCacheKey(userId, mode);
  if (!feedCache.has(key)) {
    feedCache.set(key, createEmptyCacheEntry());
  }
  return feedCache.get(key);
};

const clearCacheForOtherUsers = (userId) => {
  const activePrefix = `${userId ? String(userId) : 'anon'}:`;
  for (const key of feedCache.keys()) {
    if (!key.startsWith(activePrefix)) {
      feedCache.delete(key);
    }
  }
};

const dedupePostsById = (list) => {
  if (!Array.isArray(list) || list.length === 0) return [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (!item || item.id == null) continue;
    const idKey = String(item.id);
    if (seen.has(idKey)) continue;
    seen.add(idKey);
    result.push(item);
  }
  return result;
};

const getPostPrimaryTag = (post) => {
  if (!post) return '';
  if (Array.isArray(post.tags) && post.tags.length > 0) {
    return String(post.tags[0] || '').replace(/^#+/, '').trim().toLowerCase();
  }
  if (Array.isArray(post.hashtags) && post.hashtags.length > 0) {
    return String(post.hashtags[0] || '').replace(/^#+/, '').trim().toLowerCase();
  }
  return post.category ? String(post.category).replace(/^#+/, '').trim().toLowerCase() : '';
};

const getPostCreatorId = (post) => {
  const id = post?.creator?.id ?? post?.creatorId ?? post?.user_id;
  return id !== undefined && id !== null && id !== '' ? String(id) : '';
};

/**
 * T6b / T6c Client-side append guard:
 * - Excludes removed post IDs and demoted session creators on append.
 * - Forces next 2 appended items from a different tag if >70% of existing items share one tag.
 * - Caps any single creator at 2 items per any 20 consecutive feed items.
 */
export const applyClientFeedGuard = (existingPosts = [], incomingPosts = [], demotedCreatorIds = []) => {
  const demotedSet = new Set((demotedCreatorIds || []).map(String));
  const candidates = (incomingPosts || []).filter((p) => {
    if (!p || p.id == null) return false;
    const cid = getPostCreatorId(p);
    return !cid || !demotedSet.has(cid);
  });
  if (candidates.length === 0) return [];

  const tailWindow = (existingPosts || []).slice(-50).map(getPostPrimaryTag).filter(Boolean);
  let dominantTag = null;
  if (tailWindow.length > 0) {
    const counts = new Map();
    for (const tag of tailWindow) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    for (const [tag, cnt] of counts.entries()) {
      if (cnt / tailWindow.length > 0.7) {
        dominantTag = tag;
        break;
      }
    }
  }

  const combinedTail = [...(existingPosts || []).slice(-19)];
  const result = [];
  const remaining = [...candidates];
  let forcedDifferentLeft = dominantTag ? 2 : 0;

  const canPlace = (item) => {
    const cid = getPostCreatorId(item);
    if (!cid) return true;
    const win = combinedTail.slice(Math.max(0, combinedTail.length - 19));
    let count = 0;
    for (const prev of win) {
      if (getPostCreatorId(prev) === cid) {
        count += 1;
        if (count >= 2) return false;
      }
    }
    return true;
  };

  while (remaining.length > 0) {
    let idx = -1;
    if (forcedDifferentLeft > 0) {
      idx = remaining.findIndex((p) => getPostPrimaryTag(p) !== dominantTag && canPlace(p));
      if (idx >= 0) forcedDifferentLeft -= 1;
    }
    if (idx < 0) {
      idx = remaining.findIndex((p) => canPlace(p));
    }
    if (idx < 0) break;
    const [chosen] = remaining.splice(idx, 1);
    result.push(chosen);
    combinedTail.push(chosen);
  }

  return result;
};

export const Feed = ({ 
  mode = 'for_you', 
  isActive = true,
  onRespect, 
  onComment, 
  onShare, 
  onSave, 
  onFollow, 
  onMore,
  hiddenPosts = [],
  removedPostIds = [],
  demotedCreatorIds = [],
  interactionProps,
  onViewPost,
  onPostsLoaded,
  onRequestLocation,
  refreshTrigger = 0,
  scrollContainerRef = null,
  suspendPlayback = false,
  onPostImpression = null,
}) => {
  const { user } = useContext(UserContext) || {};
  const userId = user?.id ? String(user.id) : null;
  clearCacheForOtherUsers(userId);
  const activeCache = getCacheEntry(userId, mode);

  const [posts, setPosts] = useState(() => {
    const base = activeCache?.posts;
    if (!base) return [];
    if (mode === 'for_you') {
      const recent = getRecentPublishedPosts().filter(
        (rp) => !base.some((p) => String(p.id) === String(rp.id))
      );
      if (recent.length > 0) {
        const merged = dedupePostsById([...recent, ...base]);
        activeCache.posts = merged;
        return merged;
      }
    }
    return dedupePostsById(base);
  });
  const [loading, setLoading] = useState(() => !activeCache?.posts);
  const [error, setError] = useState(false);
  const [networkLow, setNetworkLow] = useState(false);
  const [cursor, setCursor] = useState(() => activeCache?.cursor || null);
  const [hasMore, setHasMore] = useState(() => activeCache?.hasMore ?? true);
  const [emptyReason, setEmptyReason] = useState(() => activeCache?.emptyReason || null);
  const [activePostIndex, setActivePostIndex] = useState(0);

  const observerRef = useRef(null);
  const loadingMoreRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeModeRef = useRef(mode);
  const activeUserRef = useRef(userId);
  const isMountedRef = useRef(true);
  const trackedImpressions = useRef(new Set());
  const feedContainerRef = useRef(null);
  const setFeedContainerNode = useCallback(
    (node) => {
      feedContainerRef.current = node;
      if (scrollContainerRef) {
        scrollContainerRef.current = node;
      }
    },
    [scrollContainerRef]
  );
  const abortControllerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const networkLowTimerRef = useRef(null);
  const refreshCooldownRef = useRef(0);
  const prevRefreshTriggerRef = useRef(refreshTrigger);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRevalidating, setIsRevalidating] = useState(false);

  activeModeRef.current = mode;
  activeUserRef.current = userId;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Keep a mutable ref of state for stable callbacks and observers
  const stateRef = useRef({ posts, hasMore, cursor });
  useEffect(() => {
    stateRef.current = { posts, hasMore, cursor };
  }, [posts, hasMore, cursor]);

  // Memoize hidden and removed posts sets for faster lookup
  const hiddenPostsSet = useMemo(() => new Set(hiddenPosts), [hiddenPosts]);
  const removedPostsSet = useMemo(() => new Set((removedPostIds || []).map(String)), [removedPostIds]);
  const demotedCreatorsRef = useRef(demotedCreatorIds);
  demotedCreatorsRef.current = demotedCreatorIds;
  const removedPostsRef = useRef(removedPostsSet);
  removedPostsRef.current = removedPostsSet;

  // T6b: Immediately remove posts marked not-interested / reported from current feed list + cache
  useEffect(() => {
    if (removedPostsSet.size === 0) return;
    setPosts((prev) => {
      const filtered = prev.filter((p) => !removedPostsSet.has(String(p.id)));
      if (filtered.length === prev.length) return prev;
      getCacheEntry(userId, mode).posts = filtered;
      return filtered;
    });
  }, [removedPostsSet, userId, mode]);

  // Background publish status polling: silently updates 'processing' posts to 'ready'/'failed'
  useEffect(() => {
    const processingIds = posts
      .filter((p) => String(p?.status || 'ready').toLowerCase() === 'processing')
      .map((p) => p.id);
    if (processingIds.length === 0) return undefined;

    const timer = window.setInterval(async () => {
      for (const pid of processingIds) {
        try {
          const res = await window.fetch(`${API_URL}/api/posts/${encodeURIComponent(pid)}`);
          if (!res?.ok) continue;
          const data = await res.json();
          const updated = data?.post;
          if (!updated || !isMountedRef.current) continue;
          setPosts((prev) =>
            prev.map((item) => (String(item.id) === String(pid) ? { ...item, ...updated } : item))
          );
        } catch {
          // ignore transient poll errors
        }
      }
    }, 4000);

    return () => window.clearInterval(timer);
  }, [posts]);

  const handleRetryPublish = useCallback(async (postId) => {
    try {
      const res = await window.fetch(`${API_URL}/api/posts/${encodeURIComponent(postId)}/retry`, {
        method: 'POST',
      });
      if (!res?.ok) return;
      const data = await res.json();
      const updated = data?.post || { status: 'processing', publish_error: null };
      if (isMountedRef.current) {
        setPosts((prev) =>
          prev.map((item) => (String(item.id) === String(postId) ? { ...item, ...updated } : item))
        );
      }
    } catch {
      // ignore retry request errors
    }
  }, []);

  const fetchFeed = useCallback(async (isLoadMore = false, retryCount = 0, isManualRefresh = false, isBackground = false) => {
    const reqMode = mode;
    const reqUserId = user?.id ? String(user.id) : null;
    const currentState = stateRef.current;

    if (isLoadMore) {
      if (loadingMoreRef.current || !currentState.hasMore) return;
      loadingMoreRef.current = true;
    } else {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      loadingMoreRef.current = false;
    }

    const reqId = ++requestIdRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (!isLoadMore && retryCount === 0 && !isBackground) setLoading(true);
    if (isBackground) setIsRevalidating(true);
    setError(false);

    const isStale = () =>
      !isMountedRef.current ||
      controller.signal.aborted ||
      reqId !== requestIdRef.current ||
      activeModeRef.current !== reqMode ||
      activeUserRef.current !== reqUserId;

    try {
      const url = new URL('/api/home/feed', window.location.origin);
      url.searchParams.append('mode', reqMode);
      if (isLoadMore && currentState.cursor) {
        url.searchParams.append('cursor', currentState.cursor);
      }
      url.searchParams.append('limit', '20');
      if (isManualRefresh) {
        url.searchParams.append('refresh', '1');
      }

      const res = await fetch(url.toString(), { signal: controller.signal });
      if (isStale()) return;

      if (!res.ok) {
        if (res.status === 401) {
          localStorage.removeItem('token');
          localStorage.removeItem('userId');
          localStorage.removeItem('user');
          import('../../firebase/config').then(({ auth }) => {
            if (auth.currentUser) {
              import('firebase/auth').then(({ signOut }) => {
                signOut(auth).catch(console.error);
              });
            }
          });
          return;
        }

        try {
          const errData = await res.json();
          throw new Error(`Server returned ${res.status}: ${errData.message || errData.error || 'Unknown'}`);
        } catch (e) {
          throw new Error(`Server returned ${res.status}`);
        }
      }
      const data = await res.json();
      if (isStale()) return;

      if (data.success) {
        const respMode = data.data?.mode;
        if (respMode && respMode !== reqMode) {
          return;
        }
        const incomingItems = Array.isArray(data.data?.items) ? data.data.items : [];
        upsertCachedPosts(incomingItems);
        const hydratedIncoming = incomingItems.map((item) => overlayCachedPost(item));
        const entry = getCacheEntry(reqUserId, reqMode);

        setPosts((prev) => {
          const filteredIncoming = hydratedIncoming.filter(
            (item) => item && !removedPostsRef.current.has(String(item.id))
          );
          const guardedIncoming = isLoadMore
            ? applyClientFeedGuard(prev, filteredIncoming, demotedCreatorsRef.current)
            : applyClientFeedGuard([], filteredIncoming, demotedCreatorsRef.current);
          const baseList = isLoadMore ? [...prev, ...guardedIncoming] : guardedIncoming;
          const newPosts = dedupePostsById(baseList);
          entry.posts = newPosts;
          return newPosts;
        });

        const nextCursor = data.data?.nextCursor ?? null;
        const nextHasMore = Boolean(data.data?.hasMore);
        const reason = data.data?.emptyReason || (
          reqMode === 'local' && incomingItems.length === 0 && !user?.city && !user?.state
            ? 'no_location'
            : reqMode === 'following' && incomingItems.length === 0 && !(user?.following?.length > 0)
              ? 'no_follows'
              : null
        );

        setCursor(nextCursor);
        setHasMore(nextHasMore);
        setEmptyReason(reason);

        entry.cursor = nextCursor;
        entry.hasMore = nextHasMore;
        entry.emptyReason = reason;
        entry.fetchedAt = Date.now();
      } else {
        throw new Error(data.error?.message || 'Failed to fetch feed');
      }
    } catch (err) {
      if (err?.name === 'AbortError' || isStale()) return;
      console.error('Feed error:', err);
      if (retryCount < 1 && !isBackground) {
        loadingMoreRef.current = false;
        retryTimerRef.current = setTimeout(() => {
          if (!isStale()) {
            fetchFeed(isLoadMore, retryCount + 1, isManualRefresh, isBackground);
          }
        }, 3000);
        return;
      }
      if (!isBackground) setError(true);
      setNetworkLow(true);
      networkLowTimerRef.current = setTimeout(() => setNetworkLow(false), 2000);
    } finally {
      if (!isStale()) {
        setLoading(false);
        setIsRevalidating(false);
        if (isLoadMore) loadingMoreRef.current = false;
      }
    }
  }, [mode, user?.id, user?.city, user?.state, user?.following?.length]);

  const handleManualRefresh = useCallback(() => {
    const now = Date.now();
    if (now - refreshCooldownRef.current < 500) return; // 500ms debounce guard
    refreshCooldownRef.current = now;

    if (abortControllerRef.current) abortControllerRef.current.abort();
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);

    window.dispatchEvent(new CustomEvent('pause_all_media'));

    feedCache.set(getCacheKey(userId, mode), createEmptyCacheEntry());

    if (feedContainerRef.current) {
      feedContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }

    setIsRefreshing(true);
    setCursor(null);
    setHasMore(true);
    setEmptyReason(null);
    stateRef.current = { ...stateRef.current, hasMore: true, cursor: null };
    loadingMoreRef.current = false;

    const minDelay = new Promise((r) => setTimeout(r, 400));
    Promise.all([fetchFeed(false, 0, true), minDelay]).finally(() => {
      if (isMountedRef.current) setIsRefreshing(false);
    });
  }, [mode, userId, fetchFeed]);

  // Initial fetch on mount or mode change
  useEffect(() => {
    const cached = getCacheEntry(userId, mode);
    if (cached && cached.posts !== null) {
      setPosts(dedupePostsById(cached.posts).map((item) => overlayCachedPost(item)));
      setCursor(cached.cursor);
      setHasMore(cached.hasMore);
      setEmptyReason(cached.emptyReason || null);
      setActivePostIndex(0);
      trackedImpressions.current = new Set();
      setLoading(false);
      // Stale-while-revalidate: refresh quietly in background if cache entry is stale
      if (!cached.fetchedAt || Date.now() - cached.fetchedAt > FEED_STALE_MS) {
        fetchFeed(false, 0, false, true);
      }
    } else {
      setPosts([]);
      setCursor(null);
      setHasMore(true);
      setEmptyReason(null);
      setActivePostIndex(0);
      trackedImpressions.current = new Set();
      fetchFeed(false);
    }
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (networkLowTimerRef.current) clearTimeout(networkLowTimerRef.current);
      loadingMoreRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Fire manual refresh ONLY when refreshTrigger actually increments on this mounted tab
  useEffect(() => {
    if (refreshTrigger > prevRefreshTriggerRef.current) {
      prevRefreshTriggerRef.current = refreshTrigger;
      handleManualRefresh();
    } else {
      prevRefreshTriggerRef.current = refreshTrigger;
    }
  }, [refreshTrigger, handleManualRefresh]);

  // Background refresh on tab/app return (>=30s stale) or bfcache restore without flashing spinner
  useVisibilityRefresh(
    () => {
      fetchFeed(false, 0, false, true);
    },
    {
      enabled: isActive,
      staleMs: 30 * 1000,
      lastUpdatedAt: activeCache?.fetchedAt || 0,
    }
  );

  // Single-tap Home icon scrolls active feed smoothly to top; double-tap refreshes feed
  useEffect(() => {
    if (!isActive) return;
    const handleScrollTop = () => {
      feedContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    };
    const handleDoubleTapRefresh = () => {
      handleManualRefresh();
    };
    window.addEventListener('feed_scroll_top', handleScrollTop);
    window.addEventListener('feed_double_tap_refresh', handleDoubleTapRefresh);
    return () => {
      window.removeEventListener('feed_scroll_top', handleScrollTop);
      window.removeEventListener('feed_double_tap_refresh', handleDoubleTapRefresh);
    };
  }, [isActive, handleManualRefresh]);

  // Intersection Observer for Infinite Scroll & Active Video tracking
  useEffect(() => {
    const options = {
      root: feedContainerRef.current,
      rootMargin: '0px',
      threshold: 0.6 // 60% visible to be considered active
    };

    const handleIntersection = (entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const index = parseInt(entry.target.dataset.index, 10);
          if (!isNaN(index)) {
            setActivePostIndex(index);
            
            // Track impression
            const currentPosts = stateRef.current.posts;
            const postId = currentPosts[index]?.id;
            if (postId && trackedImpressions.current && !trackedImpressions.current.has(postId)) {
              trackedImpressions.current.add(postId);
              onPostImpression?.(postId);
              fetch('/api/home/impression', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                  postId: postId, 
                  action: 'scroll_view',
                  dwellTime: 1000
                })
              }).catch(() => {
                // If request failed (e.g. auth not ready), remove from tracked so it can retry
                if (trackedImpressions.current) {
                  trackedImpressions.current.delete(postId);
                }
              });
            }

            // Load more if we are 3 items away from the end
            if (index >= currentPosts.length - 3 && stateRef.current.hasMore) {
              fetchFeed(true);
            }
          }
        }
      });
    };

    observerRef.current = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(handleIntersection, options)
      : null;

    // Listen for new posts
    const handleNewPost = (e) => {
      if (e.detail) {
        // For the 'following' feed: only inject the new post if the creator is
        // someone the current user actually follows. user.following from UserContext
        // is the canonical client-side follow list, kept in sync with follow/unfollow actions.
        if (mode === 'following') {
          const creatorId = e.detail.userId ?? e.detail.user_id;
          const following = user?.following || [];
          if (!following.includes(creatorId) && !following.includes(String(creatorId))) {
            return; // skip — unfollowed creator
          }
        }

        // For all other modes (or followed creator), add to the top of the feed
        setPosts(prev => {
          if (prev.some(p => String(p.id) === String(e.detail.id))) return prev;
          const newPosts = dedupePostsById([e.detail, ...prev]);
          getCacheEntry(userId, mode).posts = newPosts;
          return newPosts;
        });
      }
    };

    // Listen for deleted posts
    const handlePostDeleted = (e) => {
      const { postId } = e.detail;
      if (stateRef.current.posts.some(p => String(p.id) === String(postId))) {
        setPosts(prev => {
          const newPosts = prev.filter(p => String(p.id) !== String(postId));
          getCacheEntry(userId, mode).posts = newPosts;
          return newPosts;
        });
      }
    };

    const handleEngagement = (e) => {
      setPosts((prev) => {
        const newPosts = applyEngagementEventToPosts(prev, e.detail);
        getCacheEntry(userId, mode).posts = newPosts;
        return newPosts;
      });
    };

    const handlePollUpdated = (e) => {
      setPosts((prev) => {
        const newPosts = applyPollEventToPosts(prev, e.detail);
        getCacheEntry(userId, mode).posts = newPosts;
        return newPosts;
      });
    };

    const handleFocusRefresh = () => {
      if (document.visibilityState === 'hidden') return;
      const list = stateRef.current.posts || [];
      const firstId = list[0]?.id;
      if (firstId) {
        refreshStalePost(firstId);
      }
    };

    window.addEventListener('new_post_published', handleNewPost);
    window.addEventListener('post_deleted', handlePostDeleted);
    window.addEventListener('engagement_updated', handleEngagement);
    window.addEventListener('poll_updated', handlePollUpdated);
    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleFocusRefresh);

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
      window.removeEventListener('new_post_published', handleNewPost);
      window.removeEventListener('post_deleted', handlePostDeleted);
      window.removeEventListener('engagement_updated', handleEngagement);
      window.removeEventListener('poll_updated', handlePollUpdated);
      window.removeEventListener('focus', handleFocusRefresh);
      document.removeEventListener('visibilitychange', handleFocusRefresh);
    };
  }, [mode, userId, fetchFeed, user?.following, onPostImpression]);

  // Clear cache and refetch whenever authenticated user changes
  const prevUserIdRef = useRef(userId);
  useEffect(() => {
    if (userId !== prevUserIdRef.current) {
      prevUserIdRef.current = userId;
      clearCacheForOtherUsers(userId);
      setPosts([]);
      setCursor(null);
      setHasMore(true);
      setEmptyReason(null);
      setActivePostIndex(0);
      trackedImpressions.current = new Set();
      loadingMoreRef.current = false;
      stateRef.current = { posts: [], hasMore: true, cursor: null };
      if (userId) {
        fetchFeed(false);
      }
    }
  }, [userId, fetchFeed]);

  // Notify parent of loaded posts keyed by mode — prevents cross-tab viewer pollution.
  useEffect(() => {
    if (onPostsLoaded) {
      onPostsLoaded(mode, posts);
    }
  }, [mode, posts, onPostsLoaded]);

  // Register refs for observer
  const setRef = useCallback((el, index) => {
    if (el && observerRef.current) {
      el.dataset.index = String(index);
      observerRef.current.observe(el);
    }
  }, []);

  const ptrIndicatorRef = usePullToRefresh(feedContainerRef, handleManualRefresh, isActive);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
      trackedImpressions.current = null;
    };
  }, []);

  // Restore scroll position when remounted or mode changes
  React.useLayoutEffect(() => {
    const cached = getCacheEntry(userId, mode);
    if (cached && feedContainerRef.current && cached.posts && cached.posts.length > 0) {
      feedContainerRef.current.scrollTop = cached.scrollTop || 0;
    }
  }, [mode, userId]);

  // Render states
  if (loading && posts.length === 0) {
    return <FeedSkeleton />;
  }

  if (error && posts.length === 0) {
    return <FeedError onRetry={() => fetchFeed(false)} />;
  }

  if (!loading && posts.length === 0) {
    return <FeedEmpty mode={mode} emptyReason={emptyReason} onRequestLocation={onRequestLocation} />;
  }

  return (
    <div
      ref={setFeedContainerNode}
      data-testid="feed-scroll-container"
      onScroll={(e) => {
        getCacheEntry(userId, mode).scrollTop = e.target.scrollTop;
      }}
      className="relative w-full h-full overflow-y-auto overflow-x-hidden bg-transparent px-0 sm:px-4 md:px-5 pb-[calc(96px+env(safe-area-inset-bottom,0px))] sm:pb-[calc(128px+env(safe-area-inset-bottom,0px))] pt-2 sm:pt-3 [scrollbar-color:rgba(185,180,255,0.25)_transparent] [scrollbar-width:thin]"
    >
      {/* Pull-to-refresh indicator */}
      <div
        ref={ptrIndicatorRef}
        style={{ transform: 'translateY(0px)', opacity: 0, transition: 'opacity 100ms' }}
        className="w-full flex justify-center py-2 absolute top-0 left-0 right-0 pointer-events-none z-10"
        aria-hidden="true"
      >
        <div className="w-6 h-6 border-2 border-[var(--primary)] border-t-transparent rounded-full animate-spin" />
      </div>

      {/* Refresh or stale-while-revalidate progress bar */}
      {(isRefreshing || isRevalidating) && (
        <div
          className="w-full flex justify-center py-2 sticky top-0 z-10 pointer-events-none"
          role="status"
          aria-live="polite"
          aria-label="Refreshing feed"
        >
          <div className="w-5 h-5 border-2 border-[var(--primary-btn,var(--primary))] border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      <AnimatePresence>
        {networkLow && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="fixed top-20 left-1/2 -translate-x-1/2 z-[200] bg-black/80 backdrop-blur-sm px-4 py-1.5 rounded-full text-white text-[13px] font-medium border border-white/10"
          >
            Network low
          </motion.div>
        )}
      </AnimatePresence>

      <div
        role="feed"
        aria-label={`${mode.replace('_', ' ')} feed`}
        aria-busy={loading}
      >
        {posts
          .filter((post) => post && !removedPostsSet.has(String(post.id)))
          .map((post, index, visibleList) => {
          const isHidden = hiddenPostsSet.has(post.id);
          
          return (
            <article 
              key={String(post.id)} 
              data-testid={`feed-card-${post.id}`}
              ref={(el) => setRef(el, index)} 
              className="w-full mb-3.5 sm:mb-4 last:mb-24 sm:last:mb-32 rounded-none sm:rounded-[20px] bg-[var(--bg-elevated,var(--bg-secondary))] border-y sm:border border-[var(--border)] shadow-[var(--shadow-sm)] px-0 sm:px-4 pt-1 pb-2.5 overflow-hidden"
              aria-label={`Post ${index + 1} of ${visibleList.length}`}
            >
              {!isHidden ? (
                <FeedItem 
                  post={post} 
                  isActive={isActive && index === activePostIndex} 
                  index={index}
                  mode={mode}
                  onRespect={onRespect}
                  onComment={onComment}
                  onShare={onShare}
                  onSave={onSave}
                  onFollow={onFollow}
                  onMore={onMore}
                  onRetryPublish={handleRetryPublish}
                  interactionProps={{
                    ...interactionProps,
                    ...(onViewPost ? { onViewPost } : {}),
                    ...(suspendPlayback ? { suspendPlayback: true } : {}),
                  }}
                />
              ) : (
                <div 
                  className="w-full flex items-center justify-center py-8 sm:py-10"
                  role="status"
                  aria-label="Post hidden"
                >
                  <span className="text-white/50 text-[12px] sm:text-[13px] font-medium px-5 py-2.5 bg-white/5 rounded-full">
                    We'll show fewer similar posts
                  </span>
                </div>
              )}
            </article>
          );
        })}
      </div>
      
      {/* Loading more indicator */}
      {loading && posts.length > 0 && (
        <div 
          className="w-full flex flex-col items-center pb-16 sm:pb-20"
          role="status"
          aria-label="Loading more posts"
        >
          <div className="w-full max-w-[400px] space-y-4">
            <FeedSkeleton />
            <div className="h-4 w-full opacity-5" style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}></div>
            <FeedSkeleton />
          </div>
        </div>
      )}

      {/* End of Feed State */}
      {!loading && !hasMore && posts.length > 0 && (
        <FeedEnd />
      )}
    </div>
  );
};

export default Feed;

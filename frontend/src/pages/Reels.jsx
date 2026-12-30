import { useContext, useEffect, useRef, useState, useCallback, useMemo } from "react";
import { UserContext } from "../context/UserContext";
import { useSettings } from "../context/SettingsContext";
import { useReelsSound, useReelsControls } from "../hooks/useReelsSound";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { usePullToRefresh } from "../hooks/usePullToRefresh";
import {
  REEL_PRESS_HOLD_PAUSE_MS,
  REEL_WHEEL_COOLDOWN_MS,
  REEL_GESTURE_LOCK_MS,
  REEL_WHEEL_DELTA_THRESHOLD,
  resolveVerticalSwipeDelta,
} from "../utils/reelsGesture";
import "./Reels.css";

// Sub-components
import { VideoPlayer } from "../components/reels/VideoPlayer";
import { ProgressBar } from "../components/reels/ProgressBar";
import { TopSection } from "../components/reels/TopSection";
import { BottomSection } from "../components/reels/BottomSection";
import { RightActionBar } from "../components/reels/RightActionBar";
import { AudioPage } from "../components/reels/AudioPage";
import { PrivacyMenu } from "../components/reels/PrivacyMenu";
import { ReportModal } from "../components/home/ReportModal";
import { CommentModal } from "../components/home/CommentModal";
import { ViewersModal } from "../components/home/ViewersModal";
import { determineContentType } from "../utils/contentType";
import { normalizePost } from "../utils/normalizePost";
import { isReelsEligibleOrientation } from "../utils/feedMediaRatio";
import {
  overlayCachedPost,
  upsertCachedPost,
  upsertCachedPosts,
  usePostFocusSync,
} from "../utils/engagementSync";
import { isPortraitVideoPost } from "../utils/postNavigation";

// Icons (kept for sheets)
import {
  DoubleTapIcon, LinkIcon, LoopIcon, ChevSmIcon, BookmarkSolidIcon,
  BookmarkSmIcon, WAIcon, IGIcon, XIcon, TGIcon, MoreIcon,
} from "../components/reels/ReelsIcons";
import Navbar from "../components/Navbar";
import { API_URL } from "../api";
import { postUrl, SITE_HOST } from "../config/seo";

/* Report options are now owned by ReportModal.
const REPORT_REASONS = [
  { id: "unwanted",       label: "Unwanted content",        emoji: "🚫" },
  { id: "sexual",         label: "Sexual or adult content", emoji: "⚠️" },
  { id: "illegal",        label: "Illegal content",         emoji: "⚖️" },
  { id: "misinformation", label: "False information",       emoji: "📢" },
  { id: "spam",           label: "Spam or misleading",      emoji: "📨" },
  { id: "violence",       label: "Violence or danger",      emoji: "🆘" },
]; */

/* ── Persist scroll position across mounts ── */
let _savedCur = 0;
let _savedApiFeed = [];
let _savedOffset = 0;
let _savedTab = "all";

export function resetReelsFeedCache() {
  _savedCur = 0;
  _savedApiFeed = [];
  _savedOffset = 0;
  _savedTab = "all";
}

/* ================================================================
   MAIN COMPONENT
================================================================ */
const Reels = () => {
  const {
    posts = [],
    user = null,
    giveRespect,
    savePost,
    followUser,
    unfollowUser,
    incrementShare,
    markWatched,
    markNotInterested,
    muteCreator,
    blockUser,
    reportPost,
    userFeedback = {},
    // eslint-disable-next-line no-unused-vars
    postComments = {},
  } = useContext(UserContext) || {};

  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetPostId = searchParams.get('post') || searchParams.get('postId');
  const hasPostQueryParam = Boolean(searchParams.get('post'));

  /* ── Feed ── */
  const [activeTab, setActiveTab] = useState(_savedTab);
  const [selectedCollection, setSelectedCollection] = useState("all");
  const [friendsList, setFriendsList] = useState([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [selectedFriendId, setSelectedFriendId] = useState(null);
  
  const [feed, setFeed] = useState([]);
  const [cur, setCur] = useState(_savedCur);
  const [paused, setPaused] = useState(false);
  const isSearchOrigin = typeof location.state?.from === 'string' && location.state.from.startsWith('/search');
  const hasPassedQueueRef = useRef(Array.isArray(location.state?.queue) && location.state.queue.length > 0);
  const [apiFeed, setApiFeed] = useState(() => {
    const stateQueue = Array.isArray(location.state?.queue)
      ? location.state.queue
          .map((p) => overlayCachedPost(normalizePost(p) || p))
          .filter((p) => p && p.id != null && isPortraitVideoPost(p))
      : [];
    const statePost = location.state?.post
      ? overlayCachedPost(normalizePost(location.state.post) || location.state.post)
      : null;
    if (stateQueue.length > 0 || (statePost && isPortraitVideoPost(statePost))) {
      const merged = [...stateQueue];
      if (statePost && isPortraitVideoPost(statePost) && !merged.some((x) => String(x.id) === String(statePost.id))) {
        merged.unshift(statePost);
      }
      if (!isSearchOrigin) {
        for (const item of _savedApiFeed || []) {
          if (item && !merged.some((x) => String(x.id) === String(item.id))) {
            merged.push(item);
          }
        }
      }
      return merged;
    }
    return (_savedApiFeed || []).map((p) => overlayCachedPost(p));
  });
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState(null);
  const [deepLinkStatus, setDeepLinkStatus] = useState('idle');
  const [scrollCount, setScrollCount] = useState(0);

  /* ── Infinite Scroll Pagination ── */
  const [offset, setOffset] = useState(_savedOffset);
  const [hasMore, setHasMore] = useState(!(isSearchOrigin && hasPassedQueueRef.current));

  /* ── Optimistic trackers ── */
  const [respectedTracker, setRespectedTracker] = useState({});
  const [savedTracker, setSavedTracker] = useState({});
  const [followTracker, setFollowTracker] = useState({});
  const [savedCollNames, setSavedCollNames] = useState({});
  /* Live server-synced respect counts: { postId: number } */
  const [liveRespectCounts, setLiveRespectCounts] = useState({});
  /* Live server-synced comment counts: { postId: number } */
  const [liveCommentCounts, setLiveCommentCounts] = useState({});
  /* Live server-synced view & save counts: { postId: number } */
  const [liveViewCounts, setLiveViewCounts] = useState({});
  const [saveCounts, setSaveCounts] = useState({});

  /* ── Caption ── */
  const [expandedCaption, setExpandedCaption] = useState({});

  /* ── Comment sheet ── */
  const [openCmt, setOpenCmt] = useState(null);
  const [openViews, setOpenViews] = useState(null);

  /* ── Share sheet ── */
  const [openShare, setOpenShare] = useState(null);
  const [shareCounts, setShareCounts] = useState({});
  const [copied, setCopied] = useState(false);

  /* ── Save sheet ── */
  const [openSave, setOpenSave] = useState(null);
  const [collectionName, setCollectionName] = useState("");

  /* ── Privacy / Audio / Badge ── */
  const [openPrivacy, setOpenPrivacy] = useState(null);
  const [openAudio, setOpenAudio] = useState(null);
  const [openReport, setOpenReport] = useState(null);
  const [feedbackMsg, setFeedbackMsg] = useState({});
  const [openAvOptions, setAvOptions] = useState(null);

  /* ── Mute / Speed Control / Pause Icon ── */
  const [speed, setSpeed] = useState(1.0);
  const [showSpeedControl, setShowSpeedControl] = useState(false);
  const [showPauseIcon, setShowPauseIcon] = useState(false);
  
  const pauseTimer = useRef(null);
  const activeVideoRef = useRef(null);

  const { preferences } = useSettings() || {};
  const dataSaverMode = Boolean(
    preferences?.dataSaverMode || user?.data_saver_mode || user?.dataSaverMode
  );
  const activeFeedPostId = feed[cur]?.id ?? null;
  usePostFocusSync(activeFeedPostId);

  const {
    isMuted,
    handleToggleMute: handleMuteToggle,
    onAutoplayBlockedMute,
    onUnmutedPlaySuccess,
  } = useReelsSound({
    activePostId: activeFeedPostId,
    activeVideoRef,
    paused,
    dataSaverMode,
  });

  const {
    controlsVisible,
    revealControls,
    hideControls,
  } = useReelsControls(activeFeedPostId);

  const handleTopMuteClick = useCallback(() => {
    handleMuteToggle();
    revealControls();
  }, [handleMuteToggle, revealControls]);

  /* ── Floating hearts ── */
  const [floatingIcons, setFloatingIcons] = useState([]);

  /* ── Refs ── */
  const isSharing = useRef(false);
  const isFetchingFeed = useRef(false);
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef(null);
  const feedAbortRef = useRef(null);
  const initialLoadAttemptedRef = useRef(false);
  const fetchedTargetRef = useRef(null);
  const reelsViewportRef = useRef(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    document.title = 'Reels — Drandee';

    const docEl = document.documentElement;
    const bodyEl = document.body;
    const prevDocBg = docEl.style.backgroundColor;
    const prevBodyBg = bodyEl.style.backgroundColor;
    docEl.style.backgroundColor = '#080808';
    bodyEl.style.backgroundColor = '#080808';

    let themeMeta = document.querySelector('meta[name="theme-color"]');
    const createdThemeMeta = !themeMeta;
    const prevThemeColor = themeMeta ? themeMeta.getAttribute('content') : null;
    if (!themeMeta) {
      themeMeta = document.createElement('meta');
      themeMeta.setAttribute('name', 'theme-color');
      document.head.appendChild(themeMeta);
    }
    themeMeta.setAttribute('content', '#080808');

    const isStandalone =
      (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
      Boolean(window.navigator?.standalone);
    let appleMeta = null;
    let createdAppleMeta = false;
    let prevAppleStyle = null;
    if (isStandalone) {
      appleMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
      createdAppleMeta = !appleMeta;
      prevAppleStyle = appleMeta ? appleMeta.getAttribute('content') : null;
      if (!appleMeta) {
        appleMeta = document.createElement('meta');
        appleMeta.setAttribute('name', 'apple-mobile-web-app-status-bar-style');
        document.head.appendChild(appleMeta);
      }
      appleMeta.setAttribute('content', 'black-translucent');
    }

    return () => {
      docEl.style.backgroundColor = prevDocBg;
      bodyEl.style.backgroundColor = prevBodyBg;
      if (createdThemeMeta) {
        themeMeta.remove();
      } else if (prevThemeColor !== null) {
        themeMeta.setAttribute('content', prevThemeColor);
      } else {
        themeMeta.removeAttribute('content');
      }
      if (appleMeta) {
        if (createdAppleMeta) {
          appleMeta.remove();
        } else if (prevAppleStyle !== null) {
          appleMeta.setAttribute('content', prevAppleStyle);
        } else {
          appleMeta.removeAttribute('content');
        }
      }
    };
  }, []);

  const anySheetOpen = openCmt || openShare || openSave || openPrivacy || openViews || openAvOptions || openAudio || openReport;

  /* ================================================================
     1. API FEED (Infinite Scroll)
  ================================================================ */
  const loadFeed = useCallback(async (isRefresh = false) => {
    if (isFetchingFeed.current || (!hasMore && !isRefresh)) return;
    if (feedAbortRef.current) feedAbortRef.current.abort();
    const controller = new AbortController();
    feedAbortRef.current = controller;

    isFetchingFeed.current = true;
    setFeedLoading(true);
    setFeedError(null);

    try {
      const currentOffset = isRefresh ? 0 : offset;
      const res = await fetch(`${API_URL}/api/feed/reels?limit=20&offset=${currentOffset}`, {
        signal: controller.signal,
      });

      if (res.status === 401) {
        setFeedError("Please login to view feed");
        return;
      }

      if (res.status === 429) { console.log("Rate limited"); return; }

      const data = await res.json();
      if (data.success) { 
        const incoming = (data.posts || []).map((p) => overlayCachedPost(normalizePost(p) || p));
        upsertCachedPosts(incoming);
        if (isRefresh) {
          setApiFeed(incoming);
        } else {
          setApiFeed(prev => [...prev, ...incoming]);
        }
        setOffset(currentOffset + 20);
        setHasMore(data.pagination?.hasMore ?? false);
        setFeedError(null);
      }
      else { console.log("Feed API failed", data); }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.log("Feed API error:", err.message);
    } finally {
      setFeedLoading(false);
      isFetchingFeed.current = false;
    }
  }, [offset, hasMore]);

  // Initial load — guarded so empty results never trigger duplicate loops
  useEffect(() => {
    if (apiFeed.length === 0 && !initialLoadAttemptedRef.current) {
      initialLoadAttemptedRef.current = true;
      loadFeed(true);
    }
  }, [loadFeed, apiFeed.length]);

  useEffect(() => {
    const abortRef = feedAbortRef;
    const pTimer = pauseTimer;
    const stTimer = singleTapTimerRef;
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (pTimer.current) clearTimeout(pTimer.current);
      if (stTimer.current) clearTimeout(stTimer.current);
    };
  }, []);

  // Fetch real followed creators for the Friends tab
  useEffect(() => {
    if (!user?.id) {
      setFriendsList([]);
      return undefined;
    }
    const controller = new AbortController();
    setFriendsLoading(true);
    fetch(`${API_URL}/api/user/${encodeURIComponent(user.id)}/following?limit=50&offset=0`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : { following: [] }))
      .then((data) => {
        if (controller.signal.aborted) return;
        const raw = Array.isArray(data?.following)
          ? data.following
          : Array.isArray(data)
          ? data
          : [];
        const cleaned = raw
          .filter((item) => item && item.id != null && (item.username || item.name))
          .map((item) => ({
            id: item.id,
            username: item.username || item.name,
            name: item.name || item.username,
            profilePic: item.profilePic || item.profile_pic || item.avatarUrl || null,
          }));
        setFriendsList(cleaned);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFriendsList([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setFriendsLoading(false);
      });

    return () => controller.abort();
  }, [user?.id, activeTab]);

  // Load more when reaching near the end
  useEffect(() => {
    if (feed.length > 0 && cur >= feed.length - 3 && hasMore && !feedLoading) {
      loadFeed();
    }
  }, [cur, feed.length, hasMore, feedLoading, loadFeed]);

  const friendsIdSet = useMemo(() => {
    const ids = new Set();
    for (const f of friendsList) {
      if (f?.id != null) ids.add(String(f.id));
    }
    for (const f of user?.following || []) {
      const id = typeof f === "object" ? f?.id : f;
      if (id != null) ids.add(String(id));
    }
    return ids;
  }, [friendsList, user?.following]);

  /* ── Filter by tab + real-time muted/blocked/not-interested exclusions ── */
  const filteredFeed = useMemo(() => {
    const blockedSet = new Set((user?.blockedUsers || []).map(String));
    const mutedSet = new Set((userFeedback?.muted || []).map(String));
    const notIntSet = new Set((userFeedback?.notInterested || []).map(String));

    const visiblePosts = apiFeed.filter((p) => {
      const isVideo = p?.content_type === 'video' || determineContentType(p) === 'video';
      if (!isVideo) return false;
      if (!isReelsEligibleOrientation(p)) return false;
      const cid = String(p.creatorId ?? p.creator_id ?? p.user_id ?? p.creator?.id ?? '');
      if (cid && (blockedSet.has(cid) || mutedSet.has(cid))) return false;
      if (notIntSet.has(String(p.id))) return false;
      return true;
    });

    if (activeTab === "saved") {
      let saved = visiblePosts.filter((p) => user?.savedPosts?.includes(p.id) || savedTracker[p.id]);
      if (selectedCollection !== "all") {
        saved = saved.filter(p => user?.savedCollections?.[p.id] === selectedCollection);
      }
      return saved;
    }
    if (activeTab === "friends") {
      const friendReels = visiblePosts.filter((p) => {
        const cid = String(p.creatorId ?? p.creator_id ?? p.user_id ?? p.creator?.id ?? '');
        return cid && friendsIdSet.has(cid);
      });
      if (selectedFriendId != null) {
        return friendReels.filter((p) => {
          const cid = String(p.creatorId ?? p.creator_id ?? p.user_id ?? p.creator?.id ?? '');
          return cid === String(selectedFriendId);
        });
      }
      return friendReels;
    }
    return visiblePosts;
  }, [apiFeed, activeTab, user?.savedPosts, friendsIdSet, selectedFriendId, user?.blockedUsers, userFeedback?.muted, userFeedback?.notInterested, savedTracker, selectedCollection, user?.savedCollections]);

  const filteredFeedRef = useRef(filteredFeed);
  useEffect(() => {
    filteredFeedRef.current = filteredFeed;
    if (process.env.NODE_ENV === 'development') {
      console.log(`reels feed: ${filteredFeed.length} items (portrait only)`);
    }
  }, [filteredFeed]);

  // Fetch single post directly if deep-linked via /reels?post=<id> and not in feed
  useEffect(() => {
    if (!targetPostId) {
      setDeepLinkStatus('idle');
      return undefined;
    }

    const parsed = Number(targetPostId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setDeepLinkStatus('unavailable');
      return undefined;
    }

    if (filteredFeedRef.current.some((p) => String(p.id) === String(targetPostId))) {
      setDeepLinkStatus('idle');
      return undefined;
    }

    if (fetchedTargetRef.current === String(targetPostId)) return undefined;
    fetchedTargetRef.current = String(targetPostId);

    const controller = new AbortController();
    setDeepLinkStatus('loading');

    fetch(`${API_URL}/api/posts/${encodeURIComponent(targetPostId)}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return data?.success && data?.post ? data.post : null;
      })
      .then((rawPost) => {
        if (controller.signal.aborted) return;
        if (filteredFeedRef.current.some((p) => String(p.id) === String(targetPostId))) {
          setDeepLinkStatus('idle');
          return;
        }
        if (!rawPost) {
          setDeepLinkStatus('unavailable');
          return;
        }
        const norm = overlayCachedPost(upsertCachedPost(normalizePost(rawPost) || rawPost));
        if (!isReelsEligibleOrientation(norm)) {
          setDeepLinkStatus('unavailable');
          return;
        }
        setApiFeed((prev) => [norm, ...prev.filter((x) => String(x.id) !== String(norm.id))]);
        setCur(0);
        setDeepLinkStatus('idle');
        const cid = norm.creatorId ?? norm.user_id ?? norm.creator?.id;
        if (cid && !hasPassedQueueRef.current) {
          fetch(`${API_URL}/api/posts/user/${encodeURIComponent(cid)}?limit=20`, { signal: controller.signal })
            .then((r) => (r.ok ? r.json() : null))
            .then((cData) => {
              if (!cData?.success || !Array.isArray(cData.posts)) return;
              const portraitCreatorPosts = cData.posts
                .map((cp) => overlayCachedPost(normalizePost(cp) || cp))
                .filter((cp) => cp && cp.id != null && isPortraitVideoPost(cp));
              if (portraitCreatorPosts.length > 0) {
                upsertCachedPosts(portraitCreatorPosts);
                setApiFeed((prev) => {
                  const seen = new Set(prev.map((x) => String(x.id)));
                  const extras = portraitCreatorPosts.filter((cp) => !seen.has(String(cp.id)));
                  return extras.length > 0 ? [...prev, ...extras] : prev;
                });
              }
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        if (!filteredFeedRef.current.some((p) => String(p.id) === String(targetPostId))) {
          setDeepLinkStatus('unavailable');
        }
      });

    return () => {
      fetchedTargetRef.current = null;
      controller.abort();
    };
  }, [targetPostId]);

  useEffect(() => {
    const prevId = feed[_savedCur]?.id;
    const nextIdx = prevId ? filteredFeed.findIndex(p => p.id === prevId) : -1;
    setFeed(filteredFeed);
    if (targetPostId) {
      // Try to find the post index and jump directly to it
      const idx = filteredFeed.findIndex(p => String(p.id) === String(targetPostId));
      if (idx >= 0) {
        setCur(idx);
        setDeepLinkStatus('idle');
        // Keep ?post= in URL so deep link stays URL-matched; clear legacy postId only
        if (!hasPostQueryParam) {
          setSearchParams(prev => {
            const next = new URLSearchParams(prev);
            next.delete('postId');
            return next;
          }, { replace: true });
        }
      }
      // Single-post fetch & unavailable fallback handled by deep-link effect above
    } else if (nextIdx >= 0) {
      // Keep viewer on the same post after feed update
      setCur(nextIdx);
    } else {
      setCur(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredFeed]);

  /* ── Mark watched ── */
  useEffect(() => {
    if (feed[cur] && markWatched && user?.id) markWatched(feed[cur].id);
  }, [cur, feed, markWatched, user?.id]);

  /* ── Persist tab / cursor ── */
  useEffect(() => { _savedCur = cur; }, [cur]);
  useEffect(() => { _savedApiFeed = apiFeed; }, [apiFeed]);
  useEffect(() => { _savedOffset = offset; }, [offset]);
  useEffect(() => { _savedTab = activeTab; }, [activeTab]);

  /* ================================================================
     NAVIGATION
  ================================================================ */

  const feedRef = useRef(feed);
  useEffect(() => { feedRef.current = feed; }, [feed]);

  useEffect(() => {
    const handleEngagement = (e) => {
      const { postId, engagement, action, delta } = e.detail || {};
      if (!postId) return;

      if (engagement) {
        if (engagement.respectCount !== undefined) {
          setLiveRespectCounts(prev => ({ ...prev, [postId]: engagement.respectCount }));
        }
        if (engagement.hasRespected !== undefined) {
          setRespectedTracker(prev => ({ ...prev, [postId]: engagement.hasRespected }));
        }
        if (engagement.hasSaved !== undefined) {
          setSavedTracker(prev => ({ ...prev, [postId]: engagement.hasSaved }));
        }
        if (engagement.shareCount !== undefined) {
          setShareCounts(prev => ({ ...prev, [postId]: engagement.shareCount }));
        }
        if (engagement.commentCount !== undefined) {
          setLiveCommentCounts(prev => ({ ...prev, [postId]: engagement.commentCount }));
        }
        if (engagement.saveCount !== undefined) {
          setSaveCounts(prev => ({ ...prev, [postId]: engagement.saveCount }));
        }
        if (engagement.viewCount !== undefined) {
          setLiveViewCounts(prev => ({ ...prev, [postId]: engagement.viewCount }));
        }
      } else if (action && typeof delta === 'number') {
        const p = feedRef.current?.find(x => String(x.id) === String(postId)) || {};
        if (action === 'respect') {
          setLiveRespectCounts(prev => {
            const current = prev[postId] !== undefined ? prev[postId] : (p.totalRespects || 0);
            return { ...prev, [postId]: Math.max(0, current + delta) };
          });
          setRespectedTracker(prev => ({ ...prev, [postId]: delta > 0 }));
        } else if (action === 'comment') {
          setLiveCommentCounts(prev => {
            const current = prev[postId] !== undefined ? prev[postId] : (p.comments || 0);
            return { ...prev, [postId]: Math.max(0, current + delta) };
          });
        } else if (action === 'share') {
          setShareCounts(prev => {
            const current = prev[postId] !== undefined ? prev[postId] : (p.shares || 0);
            return { ...prev, [postId]: Math.max(0, current + delta) };
          });
        } else if (action === 'save') {
          setSavedTracker(prev => ({ ...prev, [postId]: delta > 0 }));
          setSaveCounts(prev => {
            const current = prev[postId] !== undefined ? prev[postId] : (p.saves ?? p.stats?.saves ?? 0);
            return { ...prev, [postId]: Math.max(0, current + delta) };
          });
        } else if (action === 'view') {
          setLiveViewCounts(prev => {
            const current = prev[postId] !== undefined ? prev[postId] : (p.watchCount ?? p.views ?? p.stats?.views ?? 0);
            return { ...prev, [postId]: Math.max(0, current + delta) };
          });
        }
      }
    };
    window.addEventListener('engagement_updated', handleEngagement);
    return () => window.removeEventListener('engagement_updated', handleEngagement);
  }, []);

  const closeAllSheets = useCallback(() => {
    setOpenCmt(null);
    setOpenViews(null);
    setOpenShare(null);
    setOpenSave(null);
    setOpenPrivacy(null);
    setAvOptions(null);
    setOpenAudio(null);
    setOpenReport(null);
  }, []);

  const goTo = useCallback((n) => {
    if (n < 0 || n >= feed.length) return;
    closeAllSheets();
    setPaused(false);
    setShowPauseIcon(false);
    hideControls();
    setCur(n);
    setScrollCount((prev) => prev + 1);
  }, [feed.length, closeAllSheets, hideControls]);

  const refreshReels = useCallback(async () => {
    if (feedAbortRef.current) feedAbortRef.current.abort();
    isFetchingFeed.current = false;
    setIsRefreshing(true);
    setPaused(false);
    setShowPauseIcon(false);
    setOffset(0);
    setHasMore(true);
    setCur(0);
    try {
      await loadFeed(true);
    } finally {
      setTimeout(() => setIsRefreshing(false), 300);
    }
  }, [loadFeed]);

  useEffect(() => {
    const handleDoubleTapReels = () => {
      closeAllSheets();
      refreshReels();
    };
    window.addEventListener('reels_double_tap_refresh', handleDoubleTapReels);
    return () => window.removeEventListener('reels_double_tap_refresh', handleDoubleTapReels);
  }, [refreshReels, closeAllSheets]);

  const ptrReelsIndicatorRef = usePullToRefresh(
    reelsViewportRef,
    refreshReels,
    !anySheetOpen && !feedLoading,
    { canPull: () => cur === 0 && !anySheetOpen && !feedLoading }
  );

  /* ── Controlled one-gesture-one-reel swipe, press-hold pause, keyboard & wheel ── */
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const pointerGestureRef = useRef(null);
  const pressHoldTimerRef = useRef(null);
  const holdPausedRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const gestureLockUntilRef = useRef(0);
  const wheelLockUntilRef = useRef(0);

  const clearPressHoldTimer = useCallback(() => {
    if (pressHoldTimerRef.current) {
      clearTimeout(pressHoldTimerRef.current);
      pressHoldTimerRef.current = null;
    }
  }, []);

  const stepReel = useCallback((delta) => {
    if (!delta || anySheetOpen) return false;
    const now = Date.now();
    if (now < gestureLockUntilRef.current) return false;
    const nextIdx = cur + delta;
    if (nextIdx < 0 || nextIdx >= feed.length) return false;
    gestureLockUntilRef.current = now + REEL_GESTURE_LOCK_MS;
    goTo(nextIdx);
    return true;
  }, [anySheetOpen, cur, feed.length, goTo]);

  useEffect(() => {
    return () => clearPressHoldTimer();
  }, [clearPressHoldTimer]);

  // Keyboard navigation (ArrowDown/PageDown = next, ArrowUp/PageUp = prev, Space = pause)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (anySheetOpen) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        stepReel(1);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        stepReel(-1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anySheetOpen, stepReel]);

  const handlePointerDown = useCallback((e) => {
    if (anySheetOpen) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target?.closest?.('button, a, input, textarea, [role="button"], [role="tab"]')) return;

    clearPressHoldTimer();
    holdPausedRef.current = false;
    suppressNextClickRef.current = false;
    pointerGestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      startTime: Date.now(),
      moved: false,
    };

    pressHoldTimerRef.current = setTimeout(() => {
      pressHoldTimerRef.current = null;
      if (pointerGestureRef.current && !pointerGestureRef.current.moved) {
        holdPausedRef.current = true;
        suppressNextClickRef.current = true;
        setPaused(true);
      }
    }, REEL_PRESS_HOLD_PAUSE_MS);
  }, [anySheetOpen, clearPressHoldTimer]);

  const handlePointerMove = useCallback((e) => {
    const g = pointerGestureRef.current;
    if (!g || (e.pointerId != null && g.pointerId != null && e.pointerId !== g.pointerId)) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (!g.moved && (Math.abs(dy) > 10 || Math.abs(dx) > 10)) {
      g.moved = true;
      clearPressHoldTimer();
      setIsDragging(true);
    }
    if (g.moved && Math.abs(dy) > Math.abs(dx)) {
      g.lastY = e.clientY;
      // Edge resistance when trying to drag past first or last reel
      const atBoundary = (cur === 0 && dy > 0) || (cur >= feed.length - 1 && dy < 0);
      setDragOffsetPx(atBoundary ? dy * 0.25 : dy * 0.85);
    }
  }, [clearPressHoldTimer, cur, feed.length]);

  const finishPointerGesture = useCallback((e, cancelled = false) => {
    clearPressHoldTimer();
    const g = pointerGestureRef.current;
    pointerGestureRef.current = null;

    if (holdPausedRef.current) {
      holdPausedRef.current = false;
      setPaused(false);
    }

    if (!g) {
      setIsDragging(false);
      setDragOffsetPx(0);
      return;
    }

    setIsDragging(false);
    setDragOffsetPx(0);

    if (cancelled || !g.moved) return;

    suppressNextClickRef.current = true;
    const endX = e?.clientX ?? g.startX;
    const endY = e?.clientY ?? g.lastY;
    const dx = endX - g.startX;
    const dy = endY - g.startY;
    const durationMs = Math.max(1, Date.now() - g.startTime);

    if (Math.abs(dx) > Math.abs(dy) * 1.2 && Math.abs(dx) >= 72) {
      if (dx < 0 && feed[cur]) navigate(`/profile/${feed[cur].creatorId}`);
      else if (dx > 0 && feed[cur]) setOpenCmt(feed[cur].id);
      return;
    }

    const viewportHeight = reelsViewportRef.current?.clientHeight || window.innerHeight || 800;
    const delta = resolveVerticalSwipeDelta({ deltaY: dy, durationMs, viewportHeight });
    if (delta !== 0) {
      stepReel(delta);
    }
  }, [clearPressHoldTimer, cur, feed, navigate, stepReel]);

  const handleViewportWheel = useCallback((e) => {
    if (anySheetOpen) return;
    const now = Date.now();
    if (now < wheelLockUntilRef.current || now < gestureLockUntilRef.current) return;
    if (Math.abs(e.deltaY) < REEL_WHEEL_DELTA_THRESHOLD) return;
    wheelLockUntilRef.current = now + REEL_WHEEL_COOLDOWN_MS;
    stepReel(e.deltaY > 0 ? 1 : -1);
  }, [anySheetOpen, stepReel]);

  /* ── Double tap (Respect) / Single tap (Pause) — scoped to video hitbox minus right rail width ── */
  const handleViewportClick = useCallback((e) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (anySheetOpen) return;
    if (e.target?.closest?.('button, a, [role="button"], [data-testid="reels-right-action-bar"]')) return;

    const currentPostItem = feed[cur];
    const activeCard =
      currentPostItem && reelsViewportRef.current
        ? reelsViewportRef.current.querySelector(`[data-testid="reel-slide-${currentPostItem.id}"]`)
        : null;
    const railEl = activeCard?.querySelector('[data-testid="reels-right-action-bar"]');
    const now = Date.now();
    const tapX = e.clientX;
    const tapY = e.clientY;
    const cardRect = (activeCard || e.currentTarget).getBoundingClientRect();

    if (activeCard && cardRect.width > 0 && (tapX !== 0 || tapY !== 0)) {
      const railWidth = railEl ? railEl.getBoundingClientRect().width : 72;
      const hitRight = railEl
        ? Math.min(cardRect.right - railWidth, railEl.getBoundingClientRect().left)
        : cardRect.right - railWidth;
      if (tapX < cardRect.left || tapX > hitRight) {
        return;
      }
    }

    const rect = cardRect;

    if (now - lastTapRef.current < 260) {
      // Double tap → cancel pending single-tap pause & trigger Respect burst
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = 0;

      const x = tapX - rect.left;
      const y = tapY - rect.top;
      const colors = ["#FF3B30","#34C759","#007AFF","#FF9500","#AF52DE","#FFCC00"];
      const color = colors[Math.floor(Math.random() * colors.length)];
      const id = Date.now() + Math.random();
      setFloatingIcons((prev) => [...prev, { id, x, y, color }]);
      setTimeout(() => setFloatingIcons((prev) => prev.filter((f) => f.id !== id)), 1000);
      if (feed[cur]) {
        const postId = feed[cur].id;
        const currentPost = feed[cur];
        const isCurrently = respectedTracker[postId] !== undefined
          ? respectedTracker[postId]
          : (currentPost?.hasRespected || currentPost?.has_respected || user?.respectedVideos?.includes(postId) || false);
        if (!isCurrently) handleRespect(postId);
      }
    } else {
      lastTapRef.current = now;
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        lastTapRef.current = 0;
        setPaused((p) => !p);
        setShowPauseIcon(true);
        revealControls();
        clearTimeout(pauseTimer.current);
        pauseTimer.current = setTimeout(() => {
          setShowPauseIcon(false);
        }, 1600);
      }, 240);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anySheetOpen, feed, cur, respectedTracker, user?.respectedVideos, revealControls]);

  /* ================================================================
     2. RESPECT — Optimistic + server sync
  ================================================================ */
  const handleRespect = useCallback(async (postId) => {
    if (giveRespect) {
      giveRespect(postId);
    }
  }, [giveRespect]);

  /* ================================================================
     3. COMMENT
  ================================================================ */

  /* ================================================================
     4. SAVE
  ================================================================ */
  const handleSavePress = (postId) => {
    const isSaved = savedTracker[postId] !== undefined
      ? savedTracker[postId]
      : (user?.savedPosts || []).some((id) => String(id) === String(postId));
    if (isSaved) {
      setSavedTracker((prev) => ({ ...prev, [postId]: false }));
      setSavedCollNames((prev) => { const n = { ...prev }; delete n[postId]; return n; });
      savePost && savePost(postId, "Saved", true);
    } else {
      setOpenSave(postId);
      setCollectionName("");
      setOpenCmt(null);
      setOpenShare(null);
      setOpenPrivacy(null);
    }
  };

  const handleConfirmSave = (quickName) => {
    if (!openSave) return;
    const colName = (quickName || collectionName.trim() || "Saved").slice(0, 100);
    setSavedTracker((prev) => ({ ...prev, [openSave]: true }));
    setSavedCollNames((prev) => ({ ...prev, [openSave]: colName }));
    savePost && savePost(openSave, colName, false);
    setOpenSave(null);
    setCollectionName("");
  };

  /* ================================================================
     5. SHARE
  ================================================================ */
  const handleShare = async (platform, postId) => {
    const deepLink = postUrl(postId);
    const shareText = "Check out this reel on Drandee!";
    // incrementShare is called only AFTER a confirmed share action, not on modal open
    if (platform === "whatsapp") {
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText + " " + deepLink)}`, "_blank", "noopener,noreferrer");
      incrementShare && incrementShare(postId);
    } else if (platform === "instagram") {
      navigator.clipboard?.writeText(deepLink).catch(() => {});
      window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer");
      incrementShare && incrementShare(postId);
    } else if (platform === "telegram") {
      window.open(`https://t.me/share/url?url=${encodeURIComponent(deepLink)}&text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
      incrementShare && incrementShare(postId);
    } else if (platform === "twitter") {
      window.open(`https://twitter.com/intent/tweet?url=${encodeURIComponent(deepLink)}&text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
      incrementShare && incrementShare(postId);
    } else if (platform === "more" || platform === "copy") {
      if (isSharing.current) return;
      try {
        if (navigator.share) {
          isSharing.current = true;
          await navigator.share({ title: "Drandee Reel", text: shareText, url: deepLink });
          incrementShare && incrementShare(postId); // only on confirmed share
        } else {
          await navigator.clipboard.writeText(deepLink);
          incrementShare && incrementShare(postId); // only on successful copy
          if (platform === "copy") {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } else {
            alert("Link copied to clipboard!");
          }
        }
      } catch (error) {
        console.log("Share cancelled or failed");
        // incrementShare is NOT called — user cancelled
      } finally {
        isSharing.current = false;
      }
    }
  };

  /* ================================================================
     6. FOLLOW
  ================================================================ */
  const handleFollow = (creatorId) => {
    const isFollowing = followTracker[creatorId] !== undefined ? followTracker[creatorId] : (user?.following?.includes(creatorId) ?? false);
    setFollowTracker((prev) => ({ ...prev, [creatorId]: !isFollowing }));
    if (isFollowing) unfollowUser && unfollowUser(creatorId);
    else followUser && followUser(creatorId);
  };

  /* ================================================================
     7. FEEDBACK
  ================================================================ */
  const handleNotInterested = (postId) => {
    markNotInterested && markNotInterested(postId);
    setFeedbackMsg((prev) => ({ ...prev, [postId]: "notInterested" }));
    setOpenPrivacy(null);
    setTimeout(() => {
      setApiFeed((prev) => prev.filter((p) => p.id !== postId));
      setFeedbackMsg((prev) => {
        const next = { ...prev };
        delete next[postId];
        return next;
      });
    }, 500);
  };

  const handleMute = (creatorId) => {
    const isAlreadyMuted = userFeedback?.muted?.includes(creatorId);
    muteCreator && muteCreator(creatorId);
    setOpenPrivacy(null);
    if (!isAlreadyMuted) {
      setApiFeed((prev) => prev.filter((p) => String(p.creatorId ?? p.user_id) !== String(creatorId)));
    }
  };

  /* Legacy report callback retained temporarily while ReportModal owns submission.
  const handleReport = (reason) => {
    if (!openReport) return;
    reportPost && reportPost(openReport.postId, reason);
    setOpenReport(null);
    setOpenPrivacy(null);
    setFeedbackMsg((prev) => ({ ...prev, [openReport.postId]: "reported" }));
    setTimeout(() => goTo(cur + 1 < feed.length ? cur + 1 : Math.max(0, cur - 1)), 600);
  }; */

  /* ================================================================
     RENDER
  ================================================================ */
  return (
    <div className="reels-page lg:pl-[240px] lg:pt-16">
      {/* Safe-area top status-bar fill (#080808 on mobile) */}
      <div data-testid="reels-status-bar-strip" aria-hidden="true" className="reels-status-bar-strip" />
      {/* ── CSS Keyframes injected inline so CSS file doesn't need @keyframes duplicated ── */}
      <style>{`
        @keyframes slideDown { from { transform:translateY(-20px); opacity:0; } to { transform:translateY(0); opacity:1; } }
        @keyframes slideUp   { from { transform:translateY(100%); } to { transform:translateY(0); } }
        @keyframes fadeIn    { from { opacity:0; } to { opacity:1; } }
        @keyframes spinDisc  { from { transform:rotate(0deg); } to { transform:rotate(360deg); } }
        @keyframes pulseGlow { 0%,100% { box-shadow:0 0 8px rgba(255,7,58,0.35); } 50% { box-shadow:0 0 22px rgba(255,7,58,0.75), 0 0 40px rgba(153,27,27,0.35); } }
        @keyframes floatUp   { 0% { transform:scale(0) rotate(-15deg); opacity:0; } 20% { transform:scale(1.2) rotate(10deg); opacity:1; } 100% { transform:scale(1) translateY(-120px); opacity:0; } }
        @keyframes badgeGlow { 0%,100% { background-position:0% 50%; } 50% { background-position:100% 50%; } }
        
        .pause-icon {
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          width: 64px;
          height: 64px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 999px;
          background: rgba(0, 0, 0, 0.45);
          pointer-events: none;
          z-index: 10;
          animation: fadeInOut 0.3s ease-out;
        }
        
        .speed-indicator { position: absolute; bottom: 100px; left: 50%; transform: translateX(-50%); background: rgba(0, 0, 0, 0.8); padding: 8px 16px; border-radius: 20px; border: 1px solid rgba(255, 7, 58, 0.5); z-index: 300; animation: fadeIn 0.2s; }
        .speed-indicator span { font-size: 13px; color: #FFFFFF; font-weight: 600; }

        /* Speed Modal */
        .speed-modal-overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.7); display: flex; align-items: flex-end; justify-content: center; z-index: 1000; animation: fadeIn 0.2s ease-out; }
        .speed-modal-content { background: var(--bg-elevated, #1C1C22); width: 100%; max-width: 500px; padding: 24px; border-radius: 16px 16px 0 0; border-top: 1px solid var(--border, #2E2E38); animation: slideUp 0.3s ease-out; }
        .speed-modal-content h4 { font-size: 18px; color: #FFFFFF; margin-bottom: 16px; text-align: center; font-weight: 700; margin-top: 0; }
        .speed-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; }
        .speed-grid button { padding: 12px 8px; background: rgba(255, 255, 255, 0.08); border: 1px solid var(--border, #2E2E38); border-radius: 8px; color: #FFFFFF; font-size: 13px; font-weight: 600; cursor: pointer; transition: all 0.2s; }
        .speed-grid button.active { background: linear-gradient(135deg, var(--primary), var(--primary-dark)); border-color: var(--primary); box-shadow: 0 0 10px rgba(255, 7, 58, 0.45); }
        .speed-grid button:hover { background: rgba(255, 7, 58, 0.18); transform: scale(1.05); }
        .speed-modal-content .close-btn { width: 100%; padding: 12px; background: linear-gradient(135deg, var(--primary), var(--primary-dark)); border: none; border-radius: 8px; color: #FFFFFF; font-size: 16px; font-weight: 600; cursor: pointer; transition: opacity 0.2s; }
        .speed-modal-content .close-btn:hover { opacity: 0.9; }

        /* Caption — clean white text over gradient scrim, never a solid black box */
        .caption-container { max-width: 100%; background: transparent; padding: 0; border-radius: 0; margin: 4px 0; cursor: pointer; }
        .caption-text { font-size: 14px; color: #FFFFFF; line-height: 1.45; word-wrap: break-word; margin-bottom: 4px; max-height: 60px; overflow: hidden; text-shadow: 0 1px 6px rgba(0, 0, 0, 0.92), 0 0 2px rgba(0, 0, 0, 0.85); }
        .caption-text.expanded { max-height: none; overflow: visible; }
        .more-less-btn { font-size: 12px; color: rgba(255, 255, 255, 0.88); background: none; border: none; cursor: pointer; font-weight: 600; display: inline-flex; align-items: center; min-height: 32px; padding: 0; text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9); }
        .hashtags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
        .hashtag { font-size: 13px; color: #FFFFFF; font-weight: 600; cursor: pointer; text-shadow: 0 1px 5px rgba(0, 0, 0, 0.9); transition: opacity 0.2s; }
        .hashtag:hover { opacity: 0.8; text-decoration: underline; }
        /* Tag Page */
        .tag-page-overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.8); display: flex; align-items: center; justify-content: center; z-index: 1000; animation: fadeIn 0.2s ease; }
        .tag-page-content { background: rgba(9, 10, 15, 0.98); width: 90%; max-width: 500px; max-height: 80vh; overflow-y: auto; border-radius: 16px; padding: 20px; animation: slideUp 0.3s ease; }
        .tag-page-content .close-btn { font-size: 16px; color: #FFFFFF; background: none; border: none; cursor: pointer; margin-bottom: 16px; }
        .tag-title { font-size: 20px; color: #FFFFFF; margin-bottom: 4px; }
        .tag-count { font-size: 14px; color: rgba(255, 255, 255, 0.6); margin-bottom: 16px; }
        .tag-reels-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .tag-reel { position: relative; aspect-ratio: 9/16; border-radius: 8px; overflow: hidden; cursor: pointer; transition: transform 0.2s; }
        .tag-reel:hover { transform: scale(0.98); }
        .tag-reel img { width: 100%; height: 100%; object-fit: cover; }
        .tag-reel-stats { position: absolute; bottom: 0; left: 0; right: 0; background: rgba(0, 0, 0, 0.7); padding: 4px; display: flex; flex-direction: column; gap: 2px; font-size: 10px; color: #FFFFFF; }
        
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes fadeInOut { from { opacity: 0; } to { opacity: 1; } }
        @keyframes slideUp { from { transform: translateY(100%); } to { transform: translateY(0); } }
      `}</style>

      {/* Progress bar */}
      <ProgressBar current={cur} total={feed.length} onSeek={(i) => goTo(i)} />

      {/* Top dynamic section */}
      <TopSection
        activeTab={activeTab}
        onTabChange={(nextTab) => {
          setActiveTab(nextTab);
          if (nextTab !== 'friends') setSelectedFriendId(null);
          setCur(0);
        }}
        onTabDoubleTap={refreshReels}
        onSearch={() => navigate("/search")}
        onClose={location.state?.from ? () => navigate(-1) : undefined}
        onViewsClick={() => feed[cur] && setOpenViews(feed[cur].id)}
        muted={isMuted}
        muteVisible={controlsVisible}
        onToggleMute={handleTopMuteClick}
        currentPost={
          feed[cur]
            ? {
                ...feed[cur],
                watchCount:
                  liveViewCounts[feed[cur].id] !== undefined
                    ? liveViewCounts[feed[cur].id]
                    : (feed[cur].watchCount ?? feed[cur].views ?? feed[cur].stats?.views ?? 0),
              }
            : null
        }
        scrollCount={scrollCount}
        user={user}
        friends={friendsList}
        selectedFriendId={selectedFriendId}
        onSelectFriend={(fid) => {
          setSelectedFriendId((prev) => (String(prev) === String(fid) ? null : fid));
          setCur(0);
        }}
        selectedCollection={selectedCollection}
        onCollectionChange={setSelectedCollection}
      />

      {/* Swipeable viewport */}
      <div
        className="reels-viewport"
        ref={reelsViewportRef}
        data-testid="reels-viewport"
        style={{ touchAction: 'pan-x' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointerGesture(e, false)}
        onPointerCancel={(e) => finishPointerGesture(e, true)}
        onWheel={handleViewportWheel}
        onClick={handleViewportClick}
      >
        {/* Pull-to-refresh indicator on Reels */}
        <div
          ref={ptrReelsIndicatorRef}
          style={{
            position: 'absolute', top: 64, left: '50%', marginLeft: -18,
            width: 36, height: 36, borderRadius: '50%',
            background: 'rgba(0,0,0,0.65)', border: '1px solid rgba(255,255,255,0.2)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transform: 'translateY(0px)', opacity: 0, zIndex: 90, pointerEvents: 'none',
            transition: 'opacity 120ms ease',
          }}
          aria-hidden="true"
        >
          <div style={{ width: 18, height: 18, border: '2px solid var(--primary)', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spinDisc 0.8s linear infinite' }} />
        </div>

        {isRefreshing && (
          <div
            role="status"
            aria-live="polite"
            style={{
              position: 'absolute', top: 68, left: '50%', transform: 'translateX(-50%)',
              zIndex: 95, background: 'rgba(0,0,0,0.75)', color: '#fff',
              padding: '6px 14px', borderRadius: 999, fontSize: 12, fontWeight: 600,
              border: '1px solid rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', gap: 8,
            }}
          >
            <span style={{ width: 12, height: 12, border: '2px solid var(--primary)', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spinDisc 0.8s linear infinite' }} />
            Refreshing reels...
          </div>
        )}
        {deepLinkStatus === 'unavailable' ? (
          <div className="reels-empty-wrap" data-testid="reel-unavailable-state">
            <p className="reels-empty-txt">This reel is unavailable</p>
            <button
              type="button"
              className="reels-retry-btn"
              onClick={() => {
                setDeepLinkStatus('idle');
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.delete('post');
                  next.delete('postId');
                  return next;
                }, { replace: true });
              }}
            >
              Back to Reels
            </button>
          </div>
        ) : feedLoading || deepLinkStatus === 'loading' ? (
          <div className="reels-empty-wrap">
            <div style={{ width: 40, height: 40, border: '3px solid rgba(255,7,58,0.25)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spinDisc 0.8s linear infinite', marginBottom: 16 }} />
            <p className="reels-empty-txt">Loading feed...</p>
          </div>
        ) : feedError && !feedLoading ? (
          <div className="reels-empty-wrap">
            <p className="reels-empty-txt">Error: {feedError}</p>
            <button className="reels-retry-btn" onClick={loadFeed}>Retry</button>
          </div>
        ) : feed.length === 0 ? (
          <div className="reels-empty-wrap" data-testid="reels-empty-state">
            {activeTab === "friends" ? (
              friendsLoading ? (
                <p className="reels-empty-txt">Loading friends...</p>
              ) : selectedFriendId ? (
                <>
                  <p className="reels-empty-txt">No reels from this friend yet</p>
                  <button
                    type="button"
                    className="reels-retry-btn"
                    style={{ minHeight: 44 }}
                    onClick={() => setSelectedFriendId(null)}
                  >
                    Show all friends
                  </button>
                </>
              ) : (
                <>
                  <p className="reels-empty-txt">Follow people to see their reels here</p>
                  <button
                    type="button"
                    data-testid="reels-friends-explore-btn"
                    className="reels-retry-btn"
                    style={{ background: '#FF073A', color: '#FFFFFF', fontWeight: 600, minHeight: 44 }}
                    onClick={() => navigate("/search")}
                  >
                    Explore
                  </button>
                </>
              )
            ) : (
              <>
                <p className="reels-empty-txt">
                  {activeTab === "saved" ? "No saved reels — tap bookmark to save"
                   : "No reels yet — check back soon"}
                </p>
                <button className="reels-retry-btn" onClick={() => loadFeed(true)}>Retry</button>
              </>
            )}
          </div>
        ) : (
          <>
            {feedbackMsg.__deeplink__ === 'notFound' && (
              <div style={{
                position: 'absolute', top: '50%', left: '50%',
                transform: 'translate(-50%, -50%)',
                background: 'rgba(0,0,0,0.75)', color: '#fff',
                padding: '12px 20px', borderRadius: 8,
                fontSize: 14, fontWeight: 600,
                zIndex: 200, pointerEvents: 'none',
                animation: 'fadeIn 0.2s'
              }}>
                Post not found
              </div>
            )}
            {feed.map((p, i) => {
            const respected = respectedTracker[p.id] !== undefined
              ? respectedTracker[p.id]
              : (p.hasRespected || p.has_respected || user?.respectedVideos?.includes(p.id) || false);
            const saved = savedTracker[p.id] !== undefined
              ? savedTracker[p.id]
              : (p.hasSaved || p.has_saved || user?.savedPosts?.includes(p.id) || false);
            const following = followTracker[p.creatorId] !== undefined ? followTracker[p.creatorId] : (user?.following?.includes(p.creatorId) ?? false);
            const colName = savedCollNames[p.id] || null;
            /* Use server-synced count first, then context, then feed data */
            const liveRespects = liveRespectCounts[p.id] !== undefined
              ? liveRespectCounts[p.id]
              : (posts.find((x) => x.id === p.id)?.totalRespects ?? p.totalRespects ?? 0);
            const isCreatorMuted = userFeedback?.muted?.includes(p.creatorId) ?? false;
            const isActive = i === cur;

            return (
              <div
                key={p.id}
                className="reels-card"
                data-testid={`reel-slide-${p.id}`}
                style={{
                  transform: isDragging && Math.abs(i - cur) <= 1
                    ? `translateY(calc(${(i - cur) * 100}% + ${dragOffsetPx}px))`
                    : `translateY(${(i - cur) * 100}%)`,
                  transition: isDragging ? 'none' : 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
                  background: "#080808",
                }}
              >
                {/* Video — only mount adjacent for performance */}
                {Math.abs(i - cur) <= 1 && (
                  <VideoPlayer
                    ref={isActive ? activeVideoRef : null}
                    post={p}
                    isActive={isActive}
                    paused={paused}
                    speed={speed}
                    globalMuted={isMuted}
                    onAutoplayBlockedMute={onAutoplayBlockedMute}
                    onUnmutedPlaySuccess={onUnmutedPlaySuccess}
                  />
                )}

                {/* Floating double-tap hearts */}
                {isActive && floatingIcons.map((f) => (
                  <div key={f.id} style={{ position: 'absolute', left: f.x - 40, top: f.y - 40, pointerEvents: 'none', animation: 'floatUp 1s ease-out forwards', zIndex: 10 }}>
                    <DoubleTapIcon color={f.color} />
                  </div>
                ))}

                {/* Feedback overlay */}
                {feedbackMsg[p.id] && isActive && (
                  <div className="reels-fb-overlay">
                    <span className="reels-fb-title">
                      {feedbackMsg[p.id] === "reported" ? "Report submitted" : "Thanks for your feedback"}
                    </span>
                    <span className="reels-fb-sub">We'll show fewer similar posts</span>
                  </div>
                )}

                {/* Pause icon on tap */}
                {showPauseIcon && isActive && (
                  <div className="pause-icon" data-testid="reels-pause-indicator">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="white" aria-hidden="true">
                      {paused ? (
                        <path d="M8 5v14l11-7z"/>
                      ) : (
                        <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>
                      )}
                    </svg>
                  </div>
                )}

                {/* Card body */}
                <div className="reels-card-body">
                  {/* Bottom section (left) */}
                  <BottomSection
                    post={p}
                    following={following}
                    saved={saved}
                    collectionName={colName}
                    user={user}
                    posts={posts}
                    paused={paused}
                    expandedCaption={expandedCaption[p.id] || false}
                    onToggleCaption={() => setExpandedCaption((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                    onFollow={handleFollow}
                    onTagClick={(tag) => navigate(`/tag/${tag}`)}
                    onAudioClick={() => setOpenAudio(p)}
                    onCreatorClick={(id, username) => navigate(username ? `/u/${encodeURIComponent(username)}` : `/profile/${id}`)}
                  />

                  {/* Right action bar */}
                  <RightActionBar
                    post={
                      saveCounts[p.id] !== undefined
                        ? { ...p, saves: saveCounts[p.id] }
                        : p
                    }
                    respected={respected}
                    saved={saved}
                    commentActive={openCmt === p.id}
                    shareActive={openShare === p.id}
                    liveRespects={liveRespects}
                    commentCount={liveCommentCounts[p.id] !== undefined ? liveCommentCounts[p.id] : (p.comments ?? p.stats?.comments ?? 0)}
                    shareCount={shareCounts[p.id] !== undefined ? shareCounts[p.id] : (p.shares ?? p.stats?.shares ?? 0)}
                    paused={paused}
                    onRespect={() => handleRespect(p.id)}
                    onComment={() => { setOpenCmt(p.id); setOpenShare(null); setOpenSave(null); }}
                    onShare={() => { setOpenShare(p.id); setOpenCmt(null); setOpenSave(null); }}
                    onSave={() => handleSavePress(p.id)}
                    onMore={() => { setOpenPrivacy({ post: p, isMuted: isCreatorMuted }); setOpenCmt(null); setOpenShare(null); setOpenSave(null); setShowSpeedControl(false); }}
                    onAudioClick={() => setOpenAudio(p)}
                  />
                </div>
              </div>
            );
          })}
          </>
        )}
      </div>

      {/* ── Bottom navigation ── */}
      <Navbar variant="overlay" transparent={true} onReelsDoubleTap={refreshReels} />

      {/* ================================================================
          AUDIO PAGE
      ================================================================ */}
      {openAudio && (
        <AudioPage
          post={openAudio}
          audioName={openAudio.audioName || openAudio.audio_name || null}
          audioCreator={openAudio.audioCreator || openAudio.creatorUsername || openAudio.creatorName || null}
          audioId={openAudio.audioId || openAudio.audio_id || null}
          onClose={() => setOpenAudio(null)}
          onUseAudio={() => { navigate("/upload"); setOpenAudio(null); }}
          onPlayReel={(reel) => {
            const idx = feed.findIndex(f => String(f.id) === String(reel.id));
            if (idx >= 0) {
              setCur(idx);
            } else {
              setApiFeed(prev => [reel, ...prev]);
              setCur(0);
            }
            setOpenAudio(null);
          }}
        />
      )}



      {/* ================================================================
          PRIVACY MENU
      ================================================================ */}
      {openPrivacy && (
        <PrivacyMenu
          post={openPrivacy.post}
          isMuted={openPrivacy.isMuted}
          isSaved={
            savedTracker[openPrivacy.post.id] !== undefined
              ? savedTracker[openPrivacy.post.id]
              : (openPrivacy.post.hasSaved || openPrivacy.post.has_saved || user?.savedPosts?.includes(openPrivacy.post.id) || false)
          }
          user={user}
          speed={speed}
          onToggleSpeedControl={() => setShowSpeedControl(true)}
          onPrivacyUpdated={(postId, visibility) => {
            setApiFeed((prev) => prev.map((x) => (x.id === postId ? { ...x, visibility } : x)));
          }}
          onNotInterested={handleNotInterested}
          onMute={handleMute}
          onReport={(postId, reason) => {
            reportPost && reportPost(postId, reason);
            setFeedbackMsg((prev) => ({ ...prev, [postId]: "reported" }));
            setOpenPrivacy(null);
            setTimeout(() => {
              setApiFeed((prev) => prev.filter((x) => x.id !== postId));
              setFeedbackMsg((prev) => {
                const next = { ...prev };
                delete next[postId];
                return next;
              });
            }, 600);
          }}
          onBlock={(creatorId) => {
            blockUser && blockUser(creatorId);
            setApiFeed((prev) => prev.filter((p) => String(p.creatorId ?? p.creator_id ?? p.userId ?? p.user_id) !== String(creatorId)));
          }}
          onDownload={(url) => { if (url) window.open(url, "_blank", "noopener,noreferrer"); }}
          onSave={(postId) => {
            const isCurrentlySaved = savedTracker[postId] !== undefined
              ? savedTracker[postId]
              : (user?.savedPosts || []).some((id) => String(id) === String(postId));
            if (isCurrentlySaved) {
              setSavedTracker((prev) => ({ ...prev, [postId]: false }));
              setSavedCollNames((prev) => { const n = { ...prev }; delete n[postId]; return n; });
              savePost && savePost(postId, "Saved", true);
            } else {
              setSavedTracker((prev) => ({ ...prev, [postId]: true }));
              setSavedCollNames((prev) => ({ ...prev, [postId]: "Saved" }));
              savePost && savePost(postId, "Saved", false);
            }
          }}
          onViewProfile={(creatorId) => navigate(`/profile/${creatorId}`)}
          onClose={() => setOpenPrivacy(null)}
        />
      )}

      {/* ================================================================
          SHEET — REPORT
      ================================================================ */}
      <ReportModal 
        isOpen={!!openReport} 
        onClose={() => setOpenReport(null)} 
        postId={openReport}
        dark={true}
      />

      {/* ================================================================
          SHEET — VIEWS
      ================================================================ */}
      <ViewersModal
        isOpen={!!openViews}
        onClose={() => setOpenViews(null)}
        postId={openViews}
        dark={true}
        isOwner={!!openViews && !!user?.id && String(feed.find(p => p.id === openViews)?.creatorId) === String(user.id)}
        viewCount={
          openViews && liveViewCounts[openViews] !== undefined
            ? liveViewCounts[openViews]
            : (feed.find(p => p.id === openViews)?.watchCount ?? feed.find(p => p.id === openViews)?.views ?? 0)
        }
      />

      {/* ================================================================
          SHEET — COMMENT
      ================================================================ */}
      <CommentModal 
        isOpen={!!openCmt} 
        onClose={() => setOpenCmt(null)} 
        postId={openCmt}
        postCreatorId={feed.find(p => p.id === openCmt)?.creatorId}
        dark={true}
      />

      {/* ================================================================
          SHEET — SHARE
      ================================================================ */}
      {openShare && (
        <div
          data-testid="reels-share-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Share"
          className="reels-overlay"
          onClick={() => setOpenShare(null)}
        >
          <div data-testid="reels-share-sheet" className="reels-sheet" onClick={(e) => e.stopPropagation()}>
            <div data-testid="reels-sheet-handle" className="reels-handle" />
            <p className="reels-sheet-title">Share</p>
            <div className="reels-share-banner">
              <LoopIcon />
              <span className="reels-share-banner-txt">Every share helps this creator get discovered</span>
            </div>
            <div className="reels-share-grid">
              {[
                { label: "WhatsApp", platform: "whatsapp", icon: <WAIcon />, color: "#25D366" },
                { label: "Instagram", platform: "instagram", icon: <IGIcon />, color: "#E4405F" },
                { label: "X", platform: "twitter", icon: <XIcon />, color: "var(--text-primary)", monochrome: true },
                { label: "Telegram", platform: "telegram", icon: <TGIcon />, color: "#26A5E4" },
                { label: "More", platform: "more", icon: <MoreIcon />, color: "var(--primary)" },
              ].map((s) => (
                <button key={s.label} type="button" aria-label={`Share via ${s.label}`} className="reels-share-opt" onClick={() => handleShare(s.platform, openShare)}>
                  <div
                    className="reels-share-ico"
                    style={
                      s.monochrome
                        ? { background: "rgba(255,255,255,0.08)", border: "0.5px solid var(--border)", color: "var(--text-primary)" }
                        : { background: `${s.color}15`, border: `0.5px solid ${s.color}30`, color: s.color }
                    }
                  >
                    {s.icon}
                  </div>
                  <span className="reels-share-label">{s.label}</span>
                </button>
              ))}
            </div>
            <button type="button" aria-label="Copy link" className="reels-copy-row" onClick={() => handleShare("copy", openShare)}>
              <LinkIcon />
              <span className="reels-copy-url">{SITE_HOST}/v/{openShare}</span>
              <span className="reels-copy-btn" style={{ color: copied ? "#1D9E75" : "var(--primary)" }}>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
        </div>
      )}

      {/* ================================================================
          SHEET — SAVE
      ================================================================ */}
      {openSave && (
        <div
          data-testid="reels-save-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Save post"
          className="reels-overlay"
          onClick={(e) => e.target === e.currentTarget && setOpenSave(null)}
        >
          <div data-testid="reels-save-sheet" className="reels-sheet" onClick={(e) => e.stopPropagation()}>
            <div data-testid="reels-sheet-handle" className="reels-handle" />
            <p className="reels-sheet-title">Save post</p>
            <div className="reels-save-body">
              <button type="button" className="reels-save-quick" onClick={() => handleConfirmSave("Saved")}>
                <div className="reels-save-quick-ico"><BookmarkSolidIcon /></div>
                <div style={{ flex: 1 }}>
                  <div className="reels-save-quick-label">Save</div>
                  <div className="reels-save-quick-sub">Added to your Saved list</div>
                </div>
                <ChevSmIcon />
              </button>
              <div className="reels-save-divider">
                <div className="reels-save-line" />
                <span className="reels-save-div-txt">or name your collection</span>
                <div className="reels-save-line" />
              </div>
              <label htmlFor="reels-coll-input" className="reels-input-label">Collection name</label>
              <input id="reels-coll-input" name="collectionName" className="reels-input" placeholder="e.g. Travel inspo, Cooking ideas..." value={collectionName} onChange={(e) => setCollectionName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && collectionName.trim() && handleConfirmSave()} autoFocus />
              {collectionName.trim() && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <BookmarkSmIcon />
                  <span style={{ fontSize: 11.5, color: "rgba(255,255,255,0.5)" }}>Will save to <b style={{ color: "var(--text-link, #FF6B8B)" }}>"{collectionName.trim()}"</b></span>
                </div>
              )}
              <button
                type="button"
                data-testid="reels-save-confirm-btn"
                className="reels-save-confirm"
                onClick={() => handleConfirmSave()}
                disabled={!collectionName.trim()}
              >
                Save to "{collectionName.trim() || "collection"}"
              </button>
              <button type="button" className="reels-cancel-btn" onClick={() => setOpenSave(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}


      {/* ================================================================
          SPEED CONTROL MODAL
      ================================================================ */}
      {showSpeedControl && (
        <>
          <div className="speed-modal-overlay" onClick={() => setShowSpeedControl(false)}>
            <div className="speed-modal-content" onClick={(e) => e.stopPropagation()}>
              <h4>Playback Speed</h4>
              
              <div className="speed-grid">
                {[0.3, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0].map(s => (
                  <button
                    key={s}
                    onClick={() => {
                      setSpeed(s);
                      setShowSpeedControl(false);
                    }}
                    className={speed === s ? 'active' : ''}
                  >
                    {s === 1.0 ? 'Normal' : `${s}x`}
                  </button>
                ))}
              </div>
              
              <button onClick={() => setShowSpeedControl(false)} className="close-btn">Close</button>
            </div>
          </div>
          
          <div className="speed-indicator">
            <span>Video playing at {speed}x speed</span>
          </div>
        </>
      )}

    </div>
  );
};

export default Reels;

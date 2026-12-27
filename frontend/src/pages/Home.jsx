import React, { useState, useContext, useCallback, useMemo, useRef, useEffect, Suspense } from 'react';
import FeedModeTabs from '../components/home/FeedModeTabs';
import { Feed } from '../components/home/Feed';
import { UserContext } from '../context/UserContext';
import { useSettings } from '../context/SettingsContext';
import { Search, Bell, RefreshCw, MapPin } from 'lucide-react';
import { detectApproximateCityRegion } from '../utils/locationLookup';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import DrandeeLogo from '../components/brand/DrandeeLogo';
import DrandeeWordmark from '../components/brand/DrandeeWordmark';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useReelsSound } from '../hooks/useReelsSound';
import { lazyWithRetry, lazyNamedWithRetry } from '../utils/lazyWithRetry';
import ErrorBoundary from '../components/ErrorBoundary';
import TheatreMode from '../components/theatre/TheatreMode';
import TheatreControls from '../components/theatre/TheatreControls';
import UpNextRail from '../components/theatre/UpNextRail';
import { resolveMediaUrl } from '../utils/mediaUrl';
import { trackEvent } from '../utils/analytics';

function buildTheatreSources(post) {
  if (!post) return [];
  const rawQualities = post.qualities || post.content?.qualities;
  const list = [];
  if (Array.isArray(rawQualities)) {
    for (const q of rawQualities) {
      if (!q) continue;
      const src = resolveMediaUrl(q.src || q.url);
      if (q.label && src) list.push({ label: String(q.label), src });
    }
  } else if (rawQualities && typeof rawQualities === 'object') {
    for (const [label, url] of Object.entries(rawQualities)) {
      const src = resolveMediaUrl(url);
      if (label && src) list.push({ label, src });
    }
  }
  if (list.length > 0) return list;
  const singleSrc = resolveMediaUrl(post.media_url || post.content?.videoUrl || post.videoUrl || post.video_url);
  return singleSrc ? [{ label: 'Auto', src: singleSrc }] : [];
}

const Navbar = lazyWithRetry(() => import('../components/Navbar'));
const MoreMenu = lazyWithRetry(() => import('../components/home/MoreMenu'));
const CommentModal = lazyWithRetry(() => import('../components/home/CommentModal'));
const ReportModal = lazyWithRetry(() => import('../components/home/ReportModal'));
const ViewersModal = lazyNamedWithRetry(() => import('../components/home/ViewersModal'), 'ViewersModal');
const SaveModal = lazyWithRetry(() => import('../components/home/SaveModal'));
const ShareModal = lazyWithRetry(() => import('../components/home/ShareModal'));
const AudioPage = lazyWithRetry(() => import('../components/reels/AudioPage'));
const ProfileContentViewer = lazyNamedWithRetry(
  () => import(/* webpackPrefetch: true */ '../components/profile/ProfileContentViewer'),
  'ProfileContentViewer'
);

const FEED_MODES = ['for_you', 'following', 'local'];

const normalizeFeedMode = (raw) => {
  const val = String(raw || '').trim().toLowerCase();
  return FEED_MODES.includes(val) ? val : 'for_you';
};


const Home = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // Single source of truth for feed mode stored in URL query (?feed=for_you|following|local)
  const feedMode = normalizeFeedMode(searchParams.get('feed'));
  const setFeedMode = useCallback((nextMode) => {
    const normalized = normalizeFeedMode(nextMode);
    if (normalized === feedMode) return;
    const nextParams = new URLSearchParams(searchParams);
    if (normalized === 'for_you') {
      nextParams.delete('feed');
    } else {
      nextParams.set('feed', normalized);
    }
    setSearchParams(nextParams, { replace: false });
  }, [feedMode, searchParams, setSearchParams]);

  const [activeMorePostId, setActiveMorePostId] = useState(null);
  const [activeMoreCreatorId, setActiveMoreCreatorId] = useState(null);
  const [activeCommentPostId, setActiveCommentPostId] = useState(null);
  const [activeReportPostId, setActiveReportPostId] = useState(null);
  const [activeViewsInfo, setActiveViewsInfo] = useState(null);
  const [activeSavePostId, setActiveSavePostId] = useState(null);
  const [activeSharePostId, setActiveSharePostId] = useState(null);
  const [activeViewPostId, setActiveViewPostId] = useState(null);
  const [activeViewPostSnapshot, setActiveViewPostSnapshot] = useState(null);
  const [postsByMode, setPostsByMode] = useState({
    for_you: [],
    following: [],
    local: [],
  });
  const [hiddenPosts, setHiddenPosts] = useState([]);
  const [refreshTriggerByMode, setRefreshTriggerByMode] = useState({
    for_you: 0,
    following: 0,
    local: 0,
  });
  const triggerRefresh = useCallback(() => {
    setRefreshTriggerByMode((prev) => ({
      ...prev,
      [feedMode]: (prev[feedMode] || 0) + 1,
    }));
  }, [feedMode]);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const { preferences } = useSettings() || {};

  // Overlays & Theatre state
  const [activeAudioPost, setActiveAudioPost] = useState(null);
  const [activeTheatrePost, setActiveTheatrePost] = useState(null);
  const [isTheatreClosing, setIsTheatreClosing] = useState(false);
  const [watchedTheatreIds, setWatchedTheatreIds] = useState([]);
  const feedScrollRef = useRef(null);
  const savedFeedScrollTopRef = useRef(0);
  const resumeFeedVideoRef = useRef(null);
  const restoreFocusElRef = useRef(null);
  const theatreVideoRef = useRef(null);
  const theatreOpenedAtRef = useRef(0);
  const theatreCloseTimerRef = useRef(null);

  React.useEffect(() => { document.title = 'Feed — Drandee'; }, []);

  const { giveRespect, savePost, incrementShare, unreadCount, muteCreator, user, updateUser, markWatched } = useContext(UserContext) || {};
  const dataSaverMode = Boolean(
    preferences?.dataSaverMode || user?.data_saver_mode || user?.dataSaverMode
  );
  const {
    onAutoplayBlockedMute: onTheatreBlockedMute,
    onUnmutedPlaySuccess: onTheatreUnmutedPlaySuccess,
  } = useReelsSound({
    activePostId: activeTheatrePost?.id ?? null,
    activeVideoRef: theatreVideoRef,
    paused: false,
    dataSaverMode,
  });
  const [showLocationPrompt, setShowLocationPrompt] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState('');

  const userCityLabel = (user?.city || user?.state || '').trim();

  const handleOpenLocationPrompt = useCallback(() => {
    setLocationError('');
    setShowLocationPrompt(true);
  }, []);

  const handleConfirmGeolocation = useCallback(async () => {
    if (locationBusy) return;
    setLocationBusy(true);
    setLocationError('');
    try {
      const { city, state } = await detectApproximateCityRegion();
      const res = await fetch('/api/user/location', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city, state }),
      });
      let data = {};
      try {
        data = await res.json();
      } catch (_) {}
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not save your city. Please try again.');
      }
      const savedCity = data.location?.city ?? city;
      const savedState = data.location?.state ?? state;
      updateUser?.({ city: savedCity, state: savedState });
      window.dispatchEvent(new Event('user_updated'));
      setShowLocationPrompt(false);
      setRefreshTriggerByMode((prev) => ({
        ...prev,
        local: (prev.local || 0) + 1,
      }));
    } catch (err) {
      setLocationError(err?.message || 'Could not set location. You can enter your city in Settings.');
    } finally {
      setLocationBusy(false);
    }
  }, [locationBusy, updateUser]);
  
  const handleNotInterested = async (postId) => {
    setHiddenPosts((prev) => (prev.includes(postId) ? prev : [...prev, postId]));
    try {
      await fetch(`/api/engagement/not-interested/${postId}`, {
        method: 'POST'});
    } catch (err) {
      console.log("Failed to mark not interested", err);
    }
  };

  // Stable callbacks — prevent Feed useEffect re-firing on every Home render
  const handleViewPost = useCallback((postId, post) => {
    setActiveViewPostId(postId);
    setActiveViewPostSnapshot(post || null);
  }, []);
  const handlePostsLoaded = useCallback((mode, posts) => {
    if (!mode || !Array.isArray(posts)) return;
    setPostsByMode((prev) => (prev[mode] === posts ? prev : { ...prev, [mode]: posts }));
  }, []);
  const handleMore = useCallback((postId, creatorId) => {
    setActiveMorePostId(postId);
    setActiveMoreCreatorId(creatorId ?? null);
  }, []);
  const handleComment = useCallback((postId) => setActiveCommentPostId(postId), []);
  const handleShare = useCallback((postId) => setActiveSharePostId(postId), []);
  const handleSave = useCallback((postId, currentlySaved) => {
    if (currentlySaved) {
      savePost?.(postId, 'Saved', true);
    } else {
      setActiveSavePostId(postId);
    }
  }, [savePost]);

  const recordTheatreWatch = useCallback((post) => {
    if (!post?.id) return;
    const elapsedMs = theatreOpenedAtRef.current
      ? Math.max(0, Date.now() - theatreOpenedAtRef.current)
      : 0;
    trackEvent('video_view', { surface: 'theatre', content_type: 'video' });
    fetch('/api/home/watch-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        postId: post.id,
        event: 'theatre_watch',
        watchTime: elapsedMs,
      }),
    }).catch(() => {});
  }, []);

  const pauseAllFeedVideos = useCallback(() => {
    const scope = feedScrollRef.current || document;
    const videos = scope.querySelectorAll?.('video') || [];
    videos.forEach((v) => {
      try {
        v.pause?.();
      } catch {
        // ignore
      }
    });
  }, []);

  const handleOpenTheatre = useCallback(
    (post, meta = {}) => {
      if (!post?.id) return;
      if (theatreCloseTimerRef.current) {
        clearTimeout(theatreCloseTimerRef.current);
        theatreCloseTimerRef.current = null;
      }
      savedFeedScrollTopRef.current = feedScrollRef.current ? feedScrollRef.current.scrollTop : 0;
      resumeFeedVideoRef.current = meta.wasPlaying ? meta.videoEl : null;
      restoreFocusElRef.current =
        meta.triggerEl || (typeof document !== 'undefined' ? document.activeElement : null);

      pauseAllFeedVideos();

      theatreOpenedAtRef.current = Date.now();
      setIsTheatreClosing(false);
      setActiveTheatrePost(post);
      setWatchedTheatreIds((prev) =>
        prev.includes(String(post.id)) ? prev : [...prev, String(post.id)]
      );
      markWatched?.(post.id, 'home_theatre');
      trackEvent('video_view', { surface: 'theatre', content_type: 'video' });
    },
    [pauseAllFeedVideos, markWatched]
  );

  const finalizeCloseTheatre = useCallback(() => {
    setActiveTheatrePost(null);
    setIsTheatreClosing(false);
    const savedScroll = savedFeedScrollTopRef.current;
    const scroller = feedScrollRef.current;
    if (scroller) {
      scroller.scrollTop = savedScroll;
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          if (feedScrollRef.current) feedScrollRef.current.scrollTop = savedScroll;
        });
      }
    }
    const vidToResume = resumeFeedVideoRef.current;
    resumeFeedVideoRef.current = null;
    if (vidToResume && typeof vidToResume.play === 'function') {
      try {
        Promise.resolve(vidToResume.play()).catch(() => {});
      } catch {
        // ignore autoplay resume error
      }
    }
    const focusTarget = restoreFocusElRef.current;
    restoreFocusElRef.current = null;
    if (focusTarget && typeof focusTarget.focus === 'function') {
      setTimeout(() => {
        try {
          focusTarget.focus({ preventScroll: true });
        } catch {
          focusTarget.focus();
        }
        if (feedScrollRef.current) feedScrollRef.current.scrollTop = savedScroll;
      }, 0);
    }
  }, []);

  const handleCloseTheatre = useCallback(() => {
    if (!activeTheatrePost || isTheatreClosing) return;
    recordTheatreWatch(activeTheatrePost);
    if (theatreVideoRef.current) {
      try {
        theatreVideoRef.current.pause?.();
      } catch {
        // ignore
      }
    }
    if (prefersReducedMotion) {
      finalizeCloseTheatre();
      return;
    }
    setIsTheatreClosing(true);
    theatreCloseTimerRef.current = setTimeout(() => {
      theatreCloseTimerRef.current = null;
      finalizeCloseTheatre();
    }, 180);
  }, [activeTheatrePost, isTheatreClosing, prefersReducedMotion, recordTheatreWatch, finalizeCloseTheatre]);

  const handleSelectUpNext = useCallback(
    (nextPost) => {
      if (!nextPost?.id) return;
      if (activeTheatrePost) {
        recordTheatreWatch(activeTheatrePost);
      }
      if (theatreVideoRef.current) {
        try {
          theatreVideoRef.current.pause?.();
        } catch {
          // ignore
        }
      }
      theatreOpenedAtRef.current = Date.now();
      setActiveTheatrePost(nextPost);
      setWatchedTheatreIds((prev) =>
        prev.includes(String(nextPost.id)) ? prev : [...prev, String(nextPost.id)]
      );
      markWatched?.(nextPost.id, 'home_theatre');
      trackEvent('video_view', { surface: 'theatre', content_type: 'video' });
    },
    [activeTheatrePost, recordTheatreWatch, markWatched]
  );

  useEffect(() => {
    return () => {
      if (theatreCloseTimerRef.current) clearTimeout(theatreCloseTimerRef.current);
    };
  }, []);

  // Autoplay theatre video with sound-first policy + NotAllowedError muted fallback
  useEffect(() => {
    const v = theatreVideoRef.current;
    if (!activeTheatrePost || !v || typeof v.play !== 'function') return undefined;
    let cancelled = false;
    try {
      v.muted = dataSaverMode;
    } catch {
      // ignore
    }
    try {
      const p = v.play();
      if (p && typeof p.then === 'function') {
        p.then(
          () => {
            if (!cancelled && !v.muted) onTheatreUnmutedPlaySuccess?.();
          },
          (err) => {
            if (cancelled || err?.name === 'AbortError') return;
            onTheatreBlockedMute?.();
            try {
              v.muted = true;
              Promise.resolve(v.play()).catch(() => {});
            } catch {
              // ignore
            }
          }
        );
      } else if (!v.muted) {
        onTheatreUnmutedPlaySuccess?.();
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        onTheatreBlockedMute?.();
      }
    }
    return () => {
      cancelled = true;
    };
  }, [activeTheatrePost, dataSaverMode, onTheatreBlockedMute, onTheatreUnmutedPlaySuccess]);

  const currentFeedItems = useMemo(
    () =>
      (postsByMode[feedMode] || []).filter(
        (p) => p && p.id != null && !String(p.type || '').startsWith('module_')
      ),
    [postsByMode, feedMode]
  );

  const upNextPosts = useMemo(() => {
    if (!activeTheatrePost) return [];
    const idx = currentFeedItems.findIndex((p) => String(p.id) === String(activeTheatrePost.id));
    const trailing = idx >= 0 ? currentFeedItems.slice(idx + 1) : currentFeedItems;
    return trailing
      .filter(
        (p) =>
          String(p.id) !== String(activeTheatrePost.id) &&
          !watchedTheatreIds.includes(String(p.id))
      )
      .slice(0, 6);
  }, [activeTheatrePost, currentFeedItems, watchedTheatreIds]);

  const theatreSources = useMemo(() => buildTheatreSources(activeTheatrePost), [activeTheatrePost]);

  const resolvedTheatrePost = useMemo(() => {
    if (!activeTheatrePost) return null;
    return (
      currentFeedItems.find((p) => String(p.id) === String(activeTheatrePost.id)) ||
      activeTheatrePost
    );
  }, [currentFeedItems, activeTheatrePost]);

  const feedInteractionProps = useMemo(() => ({
    onAudioClick: (post) => setActiveAudioPost(post),
    onTagClick: (tag) => navigate(`/tag/${String(tag).replace(/^#+/, '')}`),
    onOpenTheatre: handleOpenTheatre,
    onViewsClick: (postId, creatorId) => {
      const matched = (postsByMode[feedMode] || []).find((p) => String(p.id) === String(postId));
      setActiveViewsInfo({
        postId,
        isOwner: Boolean(user?.id) && String(creatorId) === String(user.id),
        viewCount: matched?.stats?.views ?? matched?.views ?? matched?.watchCount ?? 0,
      });
    },
  }), [feedMode, navigate, postsByMode, user?.id, handleOpenTheatre]);
  
  return (
    <>
      <main className="h-[100dvh] overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)] pb-[calc(64px+env(safe-area-inset-bottom,0px))] lg:pb-6 lg:pl-[240px] lg:pt-16">
        <section className="mx-auto flex h-full w-full max-w-[640px] md:max-w-[760px] lg:max-w-[600px] flex-col lg:border-x lg:border-[var(--border)] bg-[var(--bg-primary)]">
          <header className="flex-none border-b border-[var(--border)] bg-[var(--bg-primary)]">
            <div className="mx-auto flex min-h-16 w-full max-w-lg items-center justify-between px-4 pt-[env(safe-area-inset-top)] lg:hidden">
              <div className="flex items-center gap-3">
                <span className="logo-chip">
                  <DrandeeLogo className="w-8 h-8" />
                </span>
                <DrandeeWordmark className="text-xl" showGradient={false} />
              </div>
              <div className="flex items-center gap-2">
              <button 
                onClick={() => navigate('/search')}
                className="grid h-11 w-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-0 text-[var(--text-primary)]"
                aria-label="Search posts and creators"
              >
                <Search size={22} strokeWidth={2} />
              </button>
              <button 
                className="relative grid h-11 w-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-0 text-[var(--text-primary)]"
                onClick={() => navigate('/notifications')}
                aria-label="Open notifications"
              >
                <Bell size={22} strokeWidth={2} />
                <AnimatePresence>
                  {unreadCount > 0 && (
                    <motion.span 
                      initial={{ scale: 0 }}
                      animate={{ scale: [0, 1.2, 1], transition: { duration: 0.5, ease: 'easeOut' } }}
                      exit={{ scale: 0 }}
                      key={unreadCount}
                      className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border border-[var(--bg-primary)] bg-[var(--primary)] px-1 text-[10px] font-bold text-white shadow-sm"
                    >
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
              {isDesktop && (
                <button
                  onClick={triggerRefresh}
                  className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-0 text-[var(--text-primary)]"
                  aria-label="Refresh feed"
                >
                  <RefreshCw size={18} strokeWidth={2} />
                </button>
              )}
              </div>
            </div>

            <FeedModeTabs mode={feedMode} setMode={setFeedMode} />

            {/* Location status bar: pin+city tag when set; Set location button when unset */}
            <div className="flex items-center justify-between px-4 py-1.5 border-t border-[var(--border)] bg-[var(--bg-elevated,var(--bg-secondary))]">
              {userCityLabel ? (
                <button
                  type="button"
                  data-testid="home-location-tag"
                  onClick={() => navigate('/settings')}
                  aria-label={`Location set to ${userCityLabel}. Change in Settings`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--bg-primary)] border border-[var(--border)] text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--primary)] transition-colors min-h-[44px]"
                >
                  <MapPin size={13} className="text-[var(--primary)]" aria-hidden="true" />
                  <span>{userCityLabel}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="home-set-location-btn"
                  onClick={handleOpenLocationPrompt}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--primary-btn,var(--primary))] text-white text-[12px] font-semibold hover:bg-[var(--primary-dark)] transition-colors min-h-[44px]"
                >
                  <MapPin size={13} aria-hidden="true" />
                  <span>Set location</span>
                </button>
              )}
              <span className="text-[11px] text-[var(--text-muted)]">
                {userCityLabel ? 'Local discovery active' : 'City-level only'}
              </span>
            </div>
          </header>
      
          <section className="relative h-full w-full flex-1 overflow-hidden" aria-label="Home feed">
            <div
              key={feedMode}
              id={`feed-panel-${feedMode}`}
              role="tabpanel"
              aria-labelledby={`feed-tab-${feedMode}`}
              className="h-full w-full"
            >
              <Feed
                mode={feedMode}
                isActive={true}
                onMore={handleMore}
                onComment={handleComment}
                onShare={handleShare}
                onSave={handleSave}
                onRespect={giveRespect}
                hiddenPosts={hiddenPosts}
                onViewPost={handleViewPost}
                onPostsLoaded={handlePostsLoaded}
                onRequestLocation={handleOpenLocationPrompt}
                refreshTrigger={refreshTriggerByMode[feedMode] || 0}
                interactionProps={feedInteractionProps}
                scrollContainerRef={feedScrollRef}
                suspendPlayback={Boolean(activeTheatrePost)}
              />
            </div>
          </section>
        </section>
        <Suspense fallback={null}>
          <Navbar
            onHomeTap={() => window.dispatchEvent(new CustomEvent('feed_scroll_top'))}
            onHomeDoubleTap={triggerRefresh}
          />
        </Suspense>
      </main>
      {showLocationPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="location-consent-title"
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 px-4"
          onClick={() => !locationBusy && setShowLocationPrompt(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[var(--bg-elevated,var(--bg-secondary))] border border-[var(--border)] p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full bg-[var(--primary)]/15 flex items-center justify-center text-[var(--primary)]">
                <MapPin size={20} aria-hidden="true" />
              </div>
              <h2 id="location-consent-title" className="text-[17px] font-bold text-[var(--text-primary)]">
                Set your city for Local feed
              </h2>
            </div>
            <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
              Drandee asks your browser once for approximate location to look up your city and region.
              Exact GPS coordinates are never saved or tracked, and you can change or remove your city anytime in Settings.
            </p>
            {locationError && (
              <div role="alert" className="rounded-xl border border-[var(--error)]/40 bg-[var(--error)]/10 px-3 py-2 text-[13px] text-[var(--text-primary)]">
                {locationError}
              </div>
            )}
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={handleConfirmGeolocation}
                disabled={locationBusy}
                className="w-full min-h-[44px] rounded-xl bg-[var(--primary-btn,var(--primary))] text-white font-semibold text-[14px] hover:bg-[var(--primary-dark)] disabled:opacity-60"
              >
                {locationBusy ? 'Detecting city...' : 'Use current location'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLocationPrompt(false);
                  navigate('/settings');
                }}
                disabled={locationBusy}
                className="w-full min-h-[44px] rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] text-[var(--text-primary)] font-medium text-[14px]"
              >
                Enter manually in Settings
              </button>
              <button
                type="button"
                onClick={() => setShowLocationPrompt(false)}
                disabled={locationBusy}
                className="w-full min-h-[44px] rounded-xl text-[var(--text-muted)] text-[13px] font-medium"
              >
                Not now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Modals/Overlays */}
      <ErrorBoundary variant="route">
      {!!activeMorePostId && (
        <Suspense fallback={null}>
          <MoreMenu
            isOpen={!!activeMorePostId}
            onClose={() => { setActiveMorePostId(null); setActiveMoreCreatorId(null); }}
            postId={activeMorePostId}
            creatorId={activeMoreCreatorId}
            onNotInterested={handleNotInterested}
            onMute={muteCreator}
            onReport={(postId) => {
              setActiveReportPostId(postId);
            }}
          />
        </Suspense>
      )}
      
      {!!activeCommentPostId && (
        <Suspense fallback={null}>
          <CommentModal
            isOpen={!!activeCommentPostId}
            onClose={() => setActiveCommentPostId(null)}
            postId={activeCommentPostId}
          />
        </Suspense>
      )}
      
      {!!activeReportPostId && (
        <Suspense fallback={null}>
          <ReportModal
            isOpen={!!activeReportPostId}
            onClose={() => setActiveReportPostId(null)}
            postId={activeReportPostId}
          />
        </Suspense>
      )}
      
      {!!activeViewsInfo?.postId && (
        <Suspense fallback={null}>
          <ViewersModal
            isOpen={!!activeViewsInfo?.postId}
            onClose={() => setActiveViewsInfo(null)}
            postId={activeViewsInfo?.postId}
            isOwner={Boolean(activeViewsInfo?.isOwner)}
            viewCount={activeViewsInfo?.viewCount ?? 0}
          />
        </Suspense>
      )}

      {!!activeSavePostId && (
        <Suspense fallback={null}>
          <SaveModal
            isOpen={!!activeSavePostId}
            onClose={() => setActiveSavePostId(null)}
            postId={activeSavePostId}
          />
        </Suspense>
      )}

      {!!activeSharePostId && (
        <Suspense fallback={null}>
          <ShareModal
            isOpen={!!activeSharePostId}
            onClose={() => setActiveSharePostId(null)}
            postId={activeSharePostId}
            onShareComplete={() => {
              if (incrementShare && activeSharePostId) incrementShare(activeSharePostId);
            }}
          />
        </Suspense>
      )}

      <AnimatePresence>
        {activeAudioPost && (
          <Suspense fallback={null}>
            <AudioPage
              post={activeAudioPost}
              audioId={activeAudioPost.audioId || activeAudioPost.audio_id || null}
              audioName={activeAudioPost.audioName || activeAudioPost.audio_name || null}
              audioCreator={activeAudioPost.audioCreator || activeAudioPost.creator?.username || activeAudioPost.creator?.displayName || null}
              onClose={() => setActiveAudioPost(null)}
              onUseAudio={() => {
                setActiveAudioPost(null);
                navigate('/upload');
              }}
              onPlayReel={(reel) => {
                setActiveAudioPost(null);
                navigate(`/reels?postId=${reel.id}`);
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {activeViewPostId && (
        <Suspense fallback={null}>
          <ProfileContentViewer
            posts={(postsByMode[feedMode] || []).filter((p) => p && p.id != null && !String(p.type || '').startsWith('module_'))}
            selectedPostId={activeViewPostId}
            selectedPostSnapshot={activeViewPostSnapshot}
            tab="all"
            onClose={() => { setActiveViewPostId(null); setActiveViewPostSnapshot(null); }}
            onNavigate={() => {}}
          />
        </Suspense>
      )}

      <TheatreMode
        open={Boolean(resolvedTheatrePost)}
        exiting={isTheatreClosing}
        onClose={() => {
          if (activeCommentPostId || activeSharePostId || activeSavePostId) return;
          handleCloseTheatre();
        }}
      >
        {resolvedTheatrePost && (
          <div className="relative w-full h-full flex items-center justify-center bg-black">
            <video
              key={String(resolvedTheatrePost.id)}
              ref={theatreVideoRef}
              data-testid="theatre-player-video"
              src={theatreSources[0]?.src || ''}
              poster={resolveMediaUrl(
                resolvedTheatrePost.content?.thumbnailUrl ||
                  resolvedTheatrePost.thumbnailUrl ||
                  resolvedTheatrePost.thumbnail ||
                  null
              ) || undefined}
              playsInline
              className="w-full h-full object-contain bg-black"
            />
            <TheatreControls
              videoRef={theatreVideoRef}
              sources={theatreSources}
              title={resolvedTheatrePost.caption || resolvedTheatrePost.content?.caption || ''}
              creator={resolvedTheatrePost.creator?.username || resolvedTheatrePost.creatorUsername || ''}
              respected={Boolean(
                resolvedTheatrePost.userInteraction?.hasRespected ||
                  resolvedTheatrePost.hasRespected ||
                  resolvedTheatrePost.has_respected
              )}
              saved={Boolean(
                resolvedTheatrePost.userInteraction?.hasSaved ||
                  resolvedTheatrePost.hasSaved ||
                  resolvedTheatrePost.has_saved ||
                  user?.savedPosts?.includes(resolvedTheatrePost.id)
              )}
              onRespect={() => giveRespect?.(resolvedTheatrePost.id)}
              onSave={() => {
                const isCurrentlySaved = Boolean(
                  resolvedTheatrePost.userInteraction?.hasSaved ||
                    resolvedTheatrePost.hasSaved ||
                    resolvedTheatrePost.has_saved ||
                    user?.savedPosts?.includes(resolvedTheatrePost.id)
                );
                handleSave(resolvedTheatrePost.id, isCurrentlySaved);
              }}
              onComment={() => handleComment(resolvedTheatrePost.id)}
              onShare={() => handleShare(resolvedTheatrePost.id)}
              onClose={handleCloseTheatre}
              playing={true}
              duration={resolvedTheatrePost.duration || (resolvedTheatrePost.durationMs ? resolvedTheatrePost.durationMs / 1000 : 0)}
              renderAboveSeekBar={({ controlsVisible, nearEnd }) => (
                <UpNextRail
                  items={upNextPosts}
                  visible={controlsVisible || nearEnd}
                  onSelect={handleSelectUpNext}
                  reducedMotion={prefersReducedMotion}
                />
              )}
            />
          </div>
        )}
      </TheatreMode>
      </ErrorBoundary>
    </>
  );
};

export default Home;

import React, { useState, useContext, useCallback, useMemo, Suspense } from 'react';
import FeedModeTabs from '../components/home/FeedModeTabs';
import { Feed } from '../components/home/Feed';
import { UserContext } from '../context/UserContext';
import { Search, Bell, RefreshCw } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import DrandeeLogo from '../components/brand/DrandeeLogo';
import DrandeeWordmark from '../components/brand/DrandeeWordmark';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { lazyWithRetry, lazyNamedWithRetry } from '../utils/lazyWithRetry';
import ErrorBoundary from '../components/ErrorBoundary';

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
  
  // Overlays state
  const [activeAudioPost, setActiveAudioPost] = useState(null);

  React.useEffect(() => { document.title = 'Feed — Drandee'; }, []);
  
  const { giveRespect, savePost, incrementShare, unreadCount, muteCreator, user } = useContext(UserContext) || {};
  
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

  const feedInteractionProps = useMemo(() => ({
    onAudioClick: (post) => setActiveAudioPost(post),
    onTagClick: (tag) => navigate(`/tag/${String(tag).replace(/^#+/, '')}`),
    onViewsClick: (postId, creatorId) => {
      const matched = (postsByMode[feedMode] || []).find((p) => String(p.id) === String(postId));
      setActiveViewsInfo({
        postId,
        isOwner: Boolean(user?.id) && String(creatorId) === String(user.id),
        viewCount: matched?.stats?.views ?? matched?.views ?? matched?.watchCount ?? 0,
      });
    },
  }), [feedMode, navigate, postsByMode, user?.id]);
  
  return (
    <>
      <main className="h-[100dvh] overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)] pb-[calc(64px+env(safe-area-inset-bottom,0px))] lg:pb-6 lg:pl-[240px] lg:pt-16">
        <section className="mx-auto flex h-full w-full max-w-[640px] md:max-w-[760px] lg:max-w-[600px] flex-col lg:border-x lg:border-[var(--border)] bg-[var(--bg-primary)]">
          <header className="flex-none border-b border-[var(--border)] bg-[var(--bg-primary)]">
            <div className="mx-auto flex min-h-16 w-full max-w-lg items-center justify-between px-4 pt-[env(safe-area-inset-top)] lg:hidden">
              <div className="flex items-center gap-3">
                <DrandeeLogo className="w-8 h-8" />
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
                refreshTrigger={refreshTriggerByMode[feedMode] || 0}
                interactionProps={feedInteractionProps}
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
      </ErrorBoundary>
    </>
  );
};

export default Home;

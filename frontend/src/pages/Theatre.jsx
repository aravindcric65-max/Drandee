import React, { Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import TheatreMode from '../components/theatre/TheatreMode';
import TheatreControls from '../components/theatre/TheatreControls';
import UpNextRail from '../components/theatre/UpNextRail';
import SuggestSheet from '../components/theatre/SuggestSheet';
import { UserContext } from '../context/UserContext';
import { useSettings } from '../context/SettingsContext';
import { useReelsSound } from '../hooks/useReelsSound';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { normalizePost } from '../utils/normalizePost';
import { resolveMediaUrl } from '../utils/mediaUrl';
import { getPostThumbSources } from '../utils/media';
import {
  applyEngagementEventToPosts,
  getCachedPost,
  overlayCachedPost,
  upsertCachedPost,
  upsertCachedPosts,
  usePostFocusSync,
} from '../utils/engagementSync';
import { buildTheatreSources, isLandscapeVideoPost } from '../utils/postNavigation';
import { postUrl } from '../config/seo';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { API_URL } from '../api';

const CommentModal = lazyWithRetry(() => import('../components/home/CommentModal'));
const ShareModal = lazyWithRetry(() => import('../components/home/ShareModal'));
const SaveModal = lazyWithRetry(() => import('../components/home/SaveModal'));
const ReportModal = lazyWithRetry(() => import('../components/home/ReportModal'));

function dedupeLandscapePosts(items) {
  const seen = new Set();
  const out = [];
  for (const raw of items || []) {
    if (!raw || raw.id == null) continue;
    const norm = overlayCachedPost(normalizePost(raw) || raw);
    if (!isLandscapeVideoPost(norm)) continue;
    const key = String(norm.id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export default function Theatre() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const targetPostId = searchParams.get('post') || searchParams.get('id');

  const { user, giveRespect, savePost, incrementShare } = useContext(UserContext) || {};
  const { preferences } = useSettings() || {};
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const dataSaverMode = Boolean(
    preferences?.dataSaverMode || user?.data_saver_mode || user?.dataSaverMode
  );

  const [queue, setQueue] = useState(() => {
    const initial = [];
    if (location.state?.post) initial.push(location.state.post);
    if (Array.isArray(location.state?.queue)) initial.push(...location.state.queue);
    return dedupeLandscapePosts(initial);
  });
  const [activeId, setActiveId] = useState(() => targetPostId || queue[0]?.id || null);
  const [loading, setLoading] = useState(!queue.length);
  const [errorMsg, setErrorMsg] = useState('');
  const [videoLoadedData, setVideoLoadedData] = useState(false);

  const [activeCommentPostId, setActiveCommentPostId] = useState(null);
  const [activeSharePostId, setActiveSharePostId] = useState(null);
  const [activeSavePostId, setActiveSavePostId] = useState(null);
  const [activeReportPostId, setActiveReportPostId] = useState(null);
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);

  const videoRef = useRef(null);

  useEffect(() => {
    if (targetPostId) {
      setActiveId(targetPostId);
    }
  }, [targetPostId]);

  usePostFocusSync(activeId);

  useEffect(() => {
    if (process.env.NODE_ENV === 'development') {
      console.log(`theatre feed: ${queue.length} items (long_form/landscape only)`);
    }
  }, [queue.length]);

  // Sync live engagement updates across screens
  useEffect(() => {
    const onEng = (e) => {
      setQueue((prev) => applyEngagementEventToPosts(prev, e.detail));
    };
    window.addEventListener('engagement_updated', onEng);
    return () => window.removeEventListener('engagement_updated', onEng);
  }, []);

  // Load requested post + creator/related landscape queue
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const fromSearchQueue =
        typeof location.state?.from === 'string' &&
        location.state.from.startsWith('/search') &&
        queue.length > 0;
      if ((!targetPostId && queue.length > 0) || fromSearchQueue) {
        setLoading(false);
        return;
      }
      setErrorMsg('');
      const fetchedItems = [];
      let sourceCreatorId = location.state?.sourceUserId || null;

      if (targetPostId) {
        try {
          const cached = getCachedPost(targetPostId);
          if (cached && isLandscapeVideoPost(cached)) {
            fetchedItems.push(cached);
          }
          const res = await fetch(`${API_URL}/api/posts/${encodeURIComponent(targetPostId)}`);
          if (res.ok) {
            const data = await res.json();
            if (data?.success && data.post) {
              const norm = upsertCachedPost(normalizePost(data.post) || data.post);
              if (!isLandscapeVideoPost(norm)) {
                if (!cancelled) {
                  setErrorMsg('This video is only available in vertical/detail view.');
                  setLoading(false);
                }
                return;
              }
              fetchedItems.unshift(norm);
              sourceCreatorId =
                sourceCreatorId || norm.creatorId || norm.user_id || norm.creator?.id || null;
            }
          }
        } catch {
          // ignore if state snapshot already works
        }
      }

      if (sourceCreatorId) {
        try {
          const cRes = await fetch(`${API_URL}/api/posts/user/${encodeURIComponent(sourceCreatorId)}?limit=30`);
          if (cRes.ok) {
            const cData = await cRes.json();
            if (cData?.success && Array.isArray(cData.posts)) {
              upsertCachedPosts(cData.posts);
              fetchedItems.push(...cData.posts);
            }
          }
        } catch {
          // ignore
        }
      }

      if (fetchedItems.length < 2) {
        try {
          const hRes = await fetch(`${API_URL}/api/feed/theatre?limit=25`);
          if (hRes.ok) {
            const hData = await hRes.json();
            const homeItems = hData?.posts || hData?.data?.items || [];
            if (Array.isArray(homeItems)) {
              upsertCachedPosts(homeItems);
              fetchedItems.push(...homeItems);
            }
          }
        } catch {
          // ignore
        }
      }

      if (cancelled) return;

      setQueue((prev) => {
        const merged = dedupeLandscapePosts([...fetchedItems, ...prev]);
        return merged;
      });
      setLoading(false);
      if (fetchedItems.length === 0 && !queue.length) {
        setErrorMsg('Landscape video not found.');
      }
    }

    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetPostId]);

  const activePost = useMemo(() => {
    if (!queue.length) return null;
    return queue.find((p) => String(p.id) === String(activeId)) || queue[0];
  }, [queue, activeId]);

  const upNextItems = useMemo(() => {
    if (!activePost) return [];
    return queue.filter((p) => String(p.id) !== String(activePost.id));
  }, [queue, activePost]);

  const theatreSources = useMemo(() => buildTheatreSources(activePost), [activePost]);
  const theatreThumb = useMemo(() => getPostThumbSources(activePost), [activePost]);

  const {
    onAutoplayBlockedMute,
    onUnmutedPlaySuccess,
  } = useReelsSound({
    activePostId: activePost?.id ?? null,
    activeVideoRef: videoRef,
    paused: false,
    dataSaverMode,
  });

  useEffect(() => {
    const v = videoRef.current;
    if (!activePost || !v || typeof v.play !== 'function') return undefined;
    let cancelled = false;
    try {
      v.muted = dataSaverMode;
      const p = v.play();
      if (p && typeof p.then === 'function') {
        p.then(
          () => {
            if (!cancelled && !v.muted) onUnmutedPlaySuccess?.();
          },
          (err) => {
            if (cancelled || err?.name === 'AbortError') return;
            onAutoplayBlockedMute?.();
            try {
              v.muted = true;
              Promise.resolve(v.play()).catch(() => {});
            } catch {
              // ignore
            }
          }
        );
      } else if (!v.muted) {
        onUnmutedPlaySuccess?.();
      }
    } catch {
      // ignore
    }
    return () => {
      cancelled = true;
    };
  }, [activePost, dataSaverMode, onAutoplayBlockedMute, onUnmutedPlaySuccess]);

  const handleClose = useCallback(() => {
    if (typeof window !== 'undefined' && (location.state?.from || window.history.length > 1)) {
      navigate(-1);
    } else {
      navigate('/feed');
    }
  }, [location.state?.from, navigate]);

  const handleSelectUpNext = useCallback(
    (nextPost) => {
      if (!nextPost || !isLandscapeVideoPost(nextPost)) return;
      setIsSuggestOpen(false);
      setVideoLoadedData(false);
      setActiveId(nextPost.id);
      setSearchParams({ post: String(nextPost.id) }, { replace: true });
    },
    [setSearchParams]
  );

  if (loading && !activePost) {
    return (
      <main className="min-h-screen bg-[#080808] text-white flex items-center justify-center" role="status">
        Loading Theatre...
      </main>
    );
  }

  if (errorMsg && !activePost) {
    return (
      <main className="min-h-screen bg-[#080808] text-white flex flex-col items-center justify-center gap-4 p-6">
        <p className="text-[15px] text-[#9CA3AF] m-0" role="alert">{errorMsg}</p>
        <button
          type="button"
          onClick={handleClose}
          className="min-h-[44px] px-5 rounded-full text-white font-semibold"
          style={{ backgroundColor: '#FF073A' }}
        >
          Go back
        </button>
      </main>
    );
  }

  if (!activePost) return null;

  return (
    <main data-testid="theatre-route-page" aria-label="Theatre mode">
      <TheatreMode
        open={true}
        exiting={false}
        onSwipeUp={() => setIsSuggestOpen(true)}
        onClose={() => {
          if (activeCommentPostId || activeSharePostId || activeSavePostId || activeReportPostId || isSuggestOpen) {
            return;
          }
          handleClose();
        }}
      >
        <div className="relative w-full h-full flex items-center justify-center bg-black">
          <video
            key={String(activePost.id)}
            ref={videoRef}
            data-testid="theatre-player-video"
            src={theatreSources[0]?.src || undefined}
            poster={!videoLoadedData ? theatreThumb.src || undefined : undefined}
            playsInline
            onLoadedData={() => setVideoLoadedData(true)}
            className="w-full h-full object-contain bg-black"
          />
          <TheatreControls
            videoRef={videoRef}
            sources={theatreSources}
            title={activePost.caption || activePost.content?.caption || ''}
            creator={activePost.creator?.username || activePost.creatorUsername || ''}
            creatorId={activePost.creator?.id ?? activePost.creatorId ?? activePost.user_id ?? null}
            creatorAvatar={resolveMediaUrl(activePost.creator?.avatarUrl || activePost.creatorAvatarUrl || null) || ''}
            respected={Boolean(
              activePost.userInteraction?.hasRespected ||
                activePost.hasRespected ||
                activePost.has_respected ||
                user?.respectedVideos?.some((id) => String(id) === String(activePost.id))
            )}
            saved={Boolean(
              activePost.userInteraction?.hasSaved ||
                activePost.hasSaved ||
                activePost.has_saved ||
                user?.savedPosts?.some((id) => String(id) === String(activePost.id))
            )}
            respectsCount={activePost.stats?.respects ?? activePost.totalRespects ?? activePost.respects ?? 0}
            commentsCount={activePost.stats?.comments ?? activePost.comments ?? 0}
            sharesCount={activePost.stats?.shares ?? activePost.shares ?? 0}
            savesCount={activePost.saves ?? activePost.stats?.saves ?? 0}
            saveUsesPicker={Boolean(savePost)}
            captionsAvailable={Boolean(
              activePost.captions || activePost.subtitles || activePost.captionUrl || activePost.tracks?.length
            )}
            shareUrl={postUrl(activePost.id)}
            onRespect={() => giveRespect?.(activePost.id, false, 'theatre')}
            onSave={() => {
              const isCurrentlySaved = Boolean(
                activePost.userInteraction?.hasSaved ||
                  activePost.hasSaved ||
                  activePost.has_saved ||
                  user?.savedPosts?.some((id) => String(id) === String(activePost.id))
              );
              if (savePost) {
                setActiveSavePostId(activePost.id);
                return;
              }
              savePost?.(activePost.id, 'Saved', isCurrentlySaved);
            }}
            onComment={() => setActiveCommentPostId(activePost.id)}
            onShare={() => setActiveSharePostId(activePost.id)}
            onReport={() => setActiveReportPostId(activePost.id)}
            onOpenSuggestions={() => setIsSuggestOpen(true)}
            onCreatorClick={(cid) => cid && navigate(`/profile/${cid}`)}
            onClose={handleClose}
            playing={true}
            duration={activePost.duration || (activePost.durationMs ? activePost.durationMs / 1000 : 0)}
            upNextItems={upNextItems.slice(0, 3)}
            onSelectUpNext={handleSelectUpNext}
            renderAboveSeekBar={({ controlsVisible, nearEnd, hasEnded }) => (
              <UpNextRail
                items={upNextItems}
                visible={(controlsVisible || nearEnd) && !hasEnded}
                onSelect={handleSelectUpNext}
                onCreatorClick={(cid) => cid && navigate(`/profile/${cid}`)}
                onMoreVideos={() => setIsSuggestOpen(true)}
                reducedMotion={prefersReducedMotion}
              />
            )}
          />
        </div>
      </TheatreMode>

      <SuggestSheet
        open={isSuggestOpen}
        items={upNextItems}
        loading={false}
        onSelect={handleSelectUpNext}
        onCreatorClick={(cid) => cid && navigate(`/profile/${cid}`)}
        onClose={() => setIsSuggestOpen(false)}
      />

      <Suspense fallback={null}>
        {activeCommentPostId && (
          <CommentModal
            isOpen={true}
            onClose={() => setActiveCommentPostId(null)}
            postId={activeCommentPostId}
            postCreatorId={activePost.creatorId ?? activePost.creator?.id}
            dark={true}
          />
        )}
        {activeSharePostId && (
          <ShareModal
            isOpen={true}
            onClose={() => setActiveSharePostId(null)}
            postId={activeSharePostId}
            post={activePost}
            onShareComplete={() => incrementShare?.(activeSharePostId)}
          />
        )}
        {activeSavePostId && (
          <SaveModal
            isOpen={true}
            onClose={() => setActiveSavePostId(null)}
            postId={activeSavePostId}
          />
        )}
        {activeReportPostId && (
          <ReportModal
            isOpen={true}
            onClose={() => setActiveReportPostId(null)}
            postId={activeReportPostId}
            dark={true}
          />
        )}
      </Suspense>
    </main>
  );
}

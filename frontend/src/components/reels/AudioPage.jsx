import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MusicNoteIcon } from './ReelsIcons';
import { ArrowLeft, CheckCircle2, Eye, Heart, Music, Play, RefreshCw } from 'lucide-react';
import { motion } from 'framer-motion';
import { SafeImage } from '../common/SafeImage';

const fmt = (n) => {
  const num = Number(n || 0);
  if (!num) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
};

const PLACEHOLDER_TITLES = new Set(['original audio', 'unknown', '']);

const isStoredTitle = (raw) => {
  if (!raw || typeof raw !== 'string') return false;
  return !PLACEHOLDER_TITLES.has(raw.trim().toLowerCase());
};

export const AudioPage = ({
  audioName,
  audioCreator,
  audioId: propAudioId,
  post,
  onClose,
  onUseAudio,
  onPlayReel,
}) => {
  const navigate = useNavigate();
  const params = useParams();

  const resolvedAudioId = (() => {
    const candidate = propAudioId ?? post?.audioId ?? post?.audio_id ?? params?.audioId ?? null;
    const parsed = parseInt(candidate, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  })();

  const resolvedPostId = (() => {
    const candidate = post?.id ?? params?.postId ?? null;
    const parsed = parseInt(candidate, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  })();

  const [audioMeta, setAudioMeta] = useState(null);
  const [audioReels, setAudioReels] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalReels, setTotalReels] = useState(null);
  const [totalViews, setTotalViews] = useState(null);
  const [totalRespects, setTotalRespects] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [retryToken, setRetryToken] = useState(0);

  const handleBack = useCallback(() => {
    if (onClose) {
      onClose();
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/reels');
    }
  }, [navigate, onClose]);

  const fetchAudioPage = useCallback(
    async (targetPage = 1, append = false, signal) => {
      const endpoint = resolvedAudioId
        ? `/api/audio/${resolvedAudioId}/reels?page=${targetPage}&limit=12`
        : resolvedPostId
          ? `/api/audio/post/${resolvedPostId}?page=${targetPage}&limit=12`
          : null;

      if (!endpoint) {
        setAudioReels(post ? [post] : []);
        setTotalReels(post ? 1 : 0);
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setErrorMsg('');

      try {
        const res = await fetch(endpoint, { signal });
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }

        if (!res.ok || data?.success === false) {
          throw new Error(data?.error || `Failed to load audio (${res.status})`);
        }

        const incomingReels = Array.isArray(data?.reels) ? data.reels : [];
        const pagination = data?.pagination || {};
        const serverAudio = data?.audio || null;

        setAudioMeta(serverAudio);
        setAudioReels((prev) => {
          if (!append) return incomingReels;
          const seen = new Set(prev.map((r) => String(r.id)));
          return [...prev, ...incomingReels.filter((r) => !seen.has(String(r.id)))];
        });

        const resolvedCount =
          data?.totalReels ??
          serverAudio?.totalReels ??
          pagination.totalCount ??
          incomingReels.length;
        setTotalReels(Number(resolvedCount) || 0);
        setTotalViews(
          data?.totalViews ??
            serverAudio?.totalViews ??
            incomingReels.reduce((s, r) => s + Number(r.views || r.watchCount || 0), 0)
        );
        setTotalRespects(
          data?.totalRespects ??
            serverAudio?.totalRespects ??
            incomingReels.reduce((s, r) => s + Number(r.respects || r.totalRespects || 0), 0)
        );
        setHasMore(Boolean(pagination.hasMore));
        setPage(targetPage);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setErrorMsg(err?.message || 'Unable to load audio details.');
        if (!append) {
          setAudioReels([]);
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [resolvedAudioId, resolvedPostId, post]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchAudioPage(1, false, controller.signal);
    return () => controller.abort();
  }, [fetchAudioPage, retryToken]);

  const creatorUsername =
    audioMeta?.creatorUsername ||
    post?.creatorUsername ||
    post?.creator?.username ||
    audioReels[0]?.creatorUsername ||
    audioReels[0]?.creator?.username ||
    null;

  const creatorDisplayName =
    audioMeta?.creatorDisplayName ||
    post?.creator?.displayName ||
    post?.creatorName ||
    (isStoredTitle(audioCreator) ? audioCreator : null);

  const creatorIsVerified = Boolean(
    audioMeta?.creatorIsVerified || post?.creator?.isVerified || audioReels[0]?.creator?.isVerified
  );

  const storedTitle = isStoredTitle(audioMeta?.title)
    ? audioMeta.title
    : isStoredTitle(post?.audioName)
      ? post.audioName
      : isStoredTitle(audioName)
        ? audioName
        : null;

  const displayTitle =
    storedTitle || (creatorUsername ? `Original audio · @${creatorUsername}` : 'Original audio');

  const computedReelsCount =
    totalReels !== null ? totalReels : audioReels.length;
  const computedViews =
    totalViews !== null
      ? totalViews
      : Number(post?.watchCount || post?.views || 0) ||
        audioReels.reduce((s, r) => s + Number(r.views || r.watchCount || 0), 0);
  const computedRespects =
    totalRespects !== null
      ? totalRespects
      : Number(post?.totalRespects || 0) ||
        audioReels.reduce((s, r) => s + Number(r.respects || r.totalRespects || 0), 0);

  const handleReelTap = (reel) => {
    if (onPlayReel) {
      onPlayReel(reel);
      onClose && onClose();
    } else {
      onClose && onClose();
      navigate(`/reels?postId=${reel.id}`);
    }
  };

  const handleCreatorTap = () => {
    if (!creatorUsername) return;
    onClose && onClose();
    navigate(`/u/${encodeURIComponent(creatorUsername)}`);
  };

  const handleUse = () => {
    if (onUseAudio) {
      onUseAudio();
    } else {
      onClose && onClose();
      navigate('/upload');
    }
  };

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', damping: 25, stiffness: 200 }}
      className="fixed inset-0 z-[200] bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col"
      role="dialog"
      aria-label="Audio details"
    >
      {/* Header */}
      <div className="flex items-center gap-3 p-4 pt-[max(1rem,env(safe-area-inset-top))] border-b border-[var(--border)] bg-[var(--bg-elevated,var(--bg-secondary))]">
        <button
          type="button"
          onClick={handleBack}
          aria-label="Back"
          className="p-2 -ml-1 min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--border-light)] transition-colors"
        >
          <ArrowLeft size={22} />
        </button>
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Audio</h2>
      </div>

      <div className="flex-1 overflow-y-auto pb-10">
        <div className="p-4 sm:p-5 bg-[var(--bg-elevated,var(--bg-secondary))] border-b border-[var(--border)]">
          <div className="flex items-center gap-4 mb-5">
            <div className="w-20 h-20 rounded-xl overflow-hidden bg-gradient-to-br from-[var(--primary)] to-[var(--primary-dark,var(--primary))] flex items-center justify-center shadow-[0_4px_24px_rgba(255,7,58,0.28)] shrink-0">
              {audioMeta?.thumbnailUrl ? (
                <SafeImage
                  src={audioMeta.thumbnailUrl}
                  alt={displayTitle}
                  transformWidth={160}
                  showSkeleton={false}
                  fallback={
                    <div className="w-full h-full flex items-center justify-center text-white animate-[spin_6s_linear_infinite]">
                      <MusicNoteIcon />
                    </div>
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-white animate-[spin_6s_linear_infinite]">
                  <MusicNoteIcon />
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-bold text-[var(--text-primary)] truncate" title={displayTitle}>
                {displayTitle}
              </h1>

              {creatorUsername ? (
                <button
                  type="button"
                  onClick={handleCreatorTap}
                  className="inline-flex items-center gap-1.5 mt-1 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors truncate max-w-full"
                >
                  <span className="truncate">
                    {creatorDisplayName ? `${creatorDisplayName} · ` : ''}@{creatorUsername}
                  </span>
                  {creatorIsVerified && (
                    <CheckCircle2 size={14} className="text-[var(--primary)] shrink-0" aria-label="Verified creator" />
                  )}
                </button>
              ) : creatorDisplayName ? (
                <p className="text-[var(--text-secondary)] text-sm mt-1 truncate">by {creatorDisplayName}</p>
              ) : null}

              <div className="mt-2">
                <span className="inline-block px-3 py-1 rounded-full bg-[var(--primary)]/15 text-[var(--primary)] text-xs font-semibold border border-[var(--primary)]/30">
                  {loading ? '...' : `${computedReelsCount} ${computedReelsCount === 1 ? 'reel' : 'reels'}`}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-5">
            {[
              { val: loading ? '...' : fmt(computedViews), label: 'Total Views' },
              { val: loading ? '...' : String(computedReelsCount), label: 'Reels' },
              { val: loading ? '...' : fmt(computedRespects), label: 'Respects' },
            ].map((s, i) => (
              <div
                key={s.label}
                className={`text-center py-3 rounded-xl border ${
                  i === 1
                    ? 'bg-[var(--primary)]/10 border-[var(--primary)]/25'
                    : 'bg-[var(--bg-primary)] border-[var(--border)]'
                }`}
              >
                <div className="text-lg font-bold text-[var(--text-primary)] tabular-nums">{s.val}</div>
                <div className="text-xs text-[var(--text-muted)] mt-1">{s.label}</div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={handleUse}
            className="w-full bg-[var(--primary)] hover:opacity-90 text-white font-bold py-3.5 rounded-xl transition-all shadow-[0_4px_16px_rgba(255,7,58,0.28)] flex items-center justify-center gap-2"
          >
            <Music size={18} />
            <span>Use This Audio</span>
          </button>
        </div>

        <div className="p-4">
          <h3 className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            {loading
              ? 'Loading reels...'
              : errorMsg
                ? 'Could not load reels'
                : audioReels.length > 0
                  ? 'Reels using this audio'
                  : 'No public reels found'}
          </h3>

          {loading ? (
            <div className="grid grid-cols-3 gap-1.5" role="status" aria-label="Loading audio reels">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-[9/16] rounded-lg bg-[var(--bg-secondary)] border border-[var(--border)] animate-pulse"
                />
              ))}
            </div>
          ) : errorMsg ? (
            <div className="py-12 px-4 text-center rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)]">
              <p className="text-sm text-[var(--text-secondary)] mb-4">{errorMsg}</p>
              <button
                type="button"
                onClick={() => setRetryToken((t) => t + 1)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                <RefreshCw size={15} />
                Retry
              </button>
            </div>
          ) : audioReels.length === 0 ? (
            <div className="py-12 px-4 text-center rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)]">
              <p className="text-sm text-[var(--text-muted)]">No public reels use this audio yet.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-1.5">
                {audioReels.map((reel) => {
                  const thumb = reel.thumbnailUrl || reel.thumbnail || reel.imageUrl || reel.content?.thumbnailUrl;
                  return (
                    <button
                      type="button"
                      key={reel.id}
                      onClick={() => handleReelTap(reel)}
                      className="aspect-[9/16] relative rounded-lg overflow-hidden bg-[var(--bg-secondary)] border border-[var(--border)] cursor-pointer group text-left"
                    >
                      {thumb ? (
                        <SafeImage
                          src={thumb}
                          alt={reel.caption || 'Reel thumbnail'}
                          transformWidth={320}
                          loading="lazy"
                          showSkeleton={false}
                          fallback={
                            <div className="w-full h-full flex items-center justify-center bg-[var(--bg-secondary)] text-[var(--text-muted)]">
                              <Play size={22} />
                            </div>
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-[var(--bg-secondary)] text-[var(--text-muted)]">
                          <Play size={22} />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-2 text-white">
                        <div className="flex items-center gap-1 text-[11px] font-semibold">
                          <Eye size={11} />
                          <span>{fmt(reel.views ?? reel.watchCount)}</span>
                        </div>
                        <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-400">
                          <Heart size={11} />
                          <span>{fmt(reel.respects ?? reel.totalRespects)}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {hasMore && (
                <div className="mt-5 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => fetchAudioPage(page + 1, true)}
                    className="px-6 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text-primary)] text-sm font-semibold hover:bg-[var(--border-light)] disabled:opacity-50 transition-colors"
                  >
                    {loadingMore ? 'Loading...' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </motion.div>
  );
};

export default AudioPage;

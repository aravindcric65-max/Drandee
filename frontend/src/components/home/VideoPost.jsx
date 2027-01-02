import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Volume2, VolumeX, Play, Pause, Music, VideoOff } from 'lucide-react';
import { FeedCreatorHeader } from './FeedCreatorHeader';
import { PostActions } from './PostActions';
import { PostInfo } from './PostInfo';
import { motion, AnimatePresence } from 'framer-motion';
import {
  resolveImage,
  resolveMediaUrl,
  isMediaFailed,
  markMediaFailed,
  clearMediaFailed,
  isSignedMediaUrlExpired,
  refreshPostMediaUrl,
} from '../../utils/mediaUrl';
import { getPostThumbSources } from '../../utils/media';
import { MediaThumb } from '../common/MediaThumb';
import { useSettings } from '../../context/SettingsContext';
import { feedMediaRatio, resolveFeedMediaAspectRatio } from '../../utils/feedMediaRatio';

export { feedMediaRatio };

export function resolveVideoAspectRatio(post, naturalSize = null) {
  return resolveFeedMediaAspectRatio(post, naturalSize);
}

export function isTheatreEligiblePost(post, naturalSize = null) {
  const storedCt = String(post?.content_type || '').toLowerCase();
  if (storedCt === 'long_form') return true;
  if (storedCt === 'reel') return false;
  if (storedCt === 'video' && String(post?.type || '').toLowerCase() === 'home') return false;
  const { ratio } = resolveVideoAspectRatio(post, naturalSize);
  return ratio >= 1.5;
}

export const VideoPost = ({ post, isActive, index, interactionProps }) => {
  const { preferences } = useSettings() || {};
  const autoplayEnabled = preferences?.autoplayVideos !== false;
  const dataSaverMode = !!preferences?.dataSaverMode;
  const videoRef = useRef(null);
  const videoContainerRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [isBuffering, setIsBuffering] = useState(false);
  const [bursts, setBursts] = useState([]);
  const lastTapRef = useRef(0);
  const firedEvents = useRef(new Set());
  const clickTimerRef = useRef(null);
  const burstTimersRef = useRef([]);

  const {
    src: rawThumbSrc,
    fallbackSrc: thumbFallbackSrc,
    videoSrc: resolvedThumbVideoSrc,
  } = useMemo(() => getPostThumbSources(post), [post]);

  const videoUrl = useMemo(() => {
    return resolvedThumbVideoSrc || resolveMediaUrl(post.content?.videoUrl || post.videoUrl || post.video_url);
  }, [resolvedThumbVideoSrc, post.content, post.videoUrl, post.video_url]);

  const thumbnailUrl = useMemo(() => {
    if (!rawThumbSrc || isMediaFailed(rawThumbSrc)) return null;
    return resolveImage(rawThumbSrc, 640) || rawThumbSrc;
  }, [rawThumbSrc]);

  const [videoDuration, setVideoDuration] = useState(0);
  const [videoError, setVideoError] = useState(() => !videoUrl || isMediaFailed(videoUrl));
  const [videoReady, setVideoReady] = useState(false);
  const [naturalSize, setNaturalSize] = useState(null);

  const { ratio: resolvedAspectRatio } = useMemo(
    () => resolveVideoAspectRatio(post, naturalSize),
    [post, naturalSize]
  );

  const isTheatreEligible = !videoError && Boolean(videoUrl) && isTheatreEligiblePost(post, naturalSize);
  const suspendPlayback = Boolean(interactionProps?.suspendPlayback);

  // Autoplay when active and enabled in Feed Preferences (never loop on broken media)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || videoError || !videoUrl || isMediaFailed(videoUrl)) return;

    if (isActive && autoplayEnabled && !suspendPlayback) {
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsPlaying(true);
          })
          .catch(() => {
            // Autoplay prevented by browser - gracefully fallback to paused state
            setIsPlaying(false);
          });
      }
    } else {
      video.pause();
      setIsPlaying(false);
      if (!isActive && !suspendPlayback) {
        video.currentTime = 0;
        firedEvents.current = new Set();
      }
    }
  }, [isActive, autoplayEnabled, suspendPlayback, post, videoError, videoUrl]);

  // Cleanup on unmount
  useEffect(() => {
    const timers = burstTimersRef.current;
    return () => {
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current = null;
      }
      if (clickTimerRef.current) {
        clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
      timers.forEach((tid) => clearTimeout(tid));
      firedEvents.current = null;
    };
  }, []);

  const togglePlay = useCallback((e) => {
    e.stopPropagation();
    if (!videoRef.current) return;
    
    if (isPlaying) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
    setIsPlaying(!isPlaying);
  }, [isPlaying]);

  const handleDoubleClick = useCallback((e) => {
    e.stopPropagation();
    e.preventDefault();
    
    // Cancel any pending single-click (viewer open) timer
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    
    const now = Date.now();
    if (now - lastTapRef.current < 350) return; // Debounce duplicate click/dblclick events
    lastTapRef.current = now;
    
    // Get click coordinates relative to the container
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX ?? rect.left + rect.width / 2) - rect.left;
    const y = (e.clientY ?? rect.top + rect.height / 2) - rect.top;
    
    const newBurst = { id: Date.now(), x, y };
    setBursts(prev => [...prev, newBurst]);
    
    // Trigger the actual respect action (forceAdd=true to prevent unlike)
    if (interactionProps?.onRespect) {
      interactionProps.onRespect(post.id, true);
    }

    // Clean up burst after animation completes (1 second)
    const tid = setTimeout(() => {
      setBursts(prev => prev.filter(b => b.id !== newBurst.id));
    }, 1000);
    burstTimersRef.current.push(tid);
  }, [interactionProps, post.id]);

  const toggleMute = useCallback((e) => {
    e.stopPropagation();
    if (!videoRef.current) return;
    
    videoRef.current.muted = !isMuted;
    setIsMuted(!isMuted);
  }, [isMuted]);

  const handleTimeUpdate = useCallback(() => {
    if (!videoRef.current) return;
    const { currentTime, duration } = videoRef.current;
    if (duration > 0) {
      const p = (currentTime / duration) * 100;
      setProgress(p);

      
      if (firedEvents.current) {
        const fire = (event) => {
          if (!firedEvents.current) return;
          if (!firedEvents.current.has(event)) {
            firedEvents.current.add(event);
            fetch('/api/home/watch-event', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ postId: post.id, event, watchTime: currentTime * 1000 })
            }).catch(() => {});
          }
        };

        if (p > 0 && p < 5) {
          if (firedEvents.current.has('video_complete') && !firedEvents.current.has('video_rewatch')) {
            fire('video_rewatch');
          } else {
            fire('video_start');
          }
        }
        if (p >= 25) fire('video_25');
        if (p >= 50) fire('video_50');
        if (p >= 75) fire('video_75');
        if (p >= 99) fire('video_complete');
      }
    }
  }, [post.id]);

  const handleWaiting = useCallback(() => setIsBuffering(true), []);
  const handlePlaying = useCallback(() => setIsBuffering(false), []);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      togglePlay(e);
    } else if (e.key === 'm') {
      e.preventDefault();
      toggleMute(e);
    }
  }, [togglePlay, toggleMute]);

  const formatTime = useCallback((seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }, []);

  const [refreshedMedia, setRefreshedMedia] = useState(null);
  const retriedRefreshRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    retriedRefreshRef.current = false;
    setRefreshedMedia(null);
  }, [post.id, videoUrl]);

  const rawVideoCandidate = refreshedMedia?.videoUrl || videoUrl;
  const activeVideoUrl = resolveMediaUrl(rawVideoCandidate, { allowExpired: false }) || (
    isSignedMediaUrlExpired(rawVideoCandidate) ? null : rawVideoCandidate
  );
  const activeThumbnailUrl = refreshedMedia?.thumbnailUrl || thumbnailUrl;

  const attemptPostRefresh = useCallback(
    (failedUrl) => {
      if (!post?.id || retriedRefreshRef.current) return;
      retriedRefreshRef.current = true;
      refreshPostMediaUrl(post.id).then((fresh) => {
        if (!isMountedRef.current || !fresh?.videoUrl) return;
        if (fresh.videoUrl !== failedUrl) {
          clearMediaFailed(fresh.videoUrl);
          if (fresh.thumbnailUrl) clearMediaFailed(fresh.thumbnailUrl);
          setRefreshedMedia(fresh);
          setVideoError(false);
          setVideoReady(false);
        }
      });
    },
    [post?.id]
  );

  useEffect(() => {
    const unchecked = resolveMediaUrl(rawVideoCandidate);
    if (unchecked && isSignedMediaUrlExpired(unchecked)) {
      attemptPostRefresh(unchecked);
    }
    const broken = !activeVideoUrl || isMediaFailed(activeVideoUrl);
    setVideoError(broken);
    setVideoReady(broken);
    setNaturalSize(null);
    if (broken) {
      setIsPlaying(false);
      setIsBuffering(false);
    }
  }, [post.id, activeVideoUrl, rawVideoCandidate, attemptPostRefresh]);

  const handleLoadedMetadata = useCallback(() => {
    if (videoRef.current) {
      setVideoDuration(videoRef.current.duration);
      const { videoWidth, videoHeight } = videoRef.current;
      if (videoWidth > 0 && videoHeight > 0) {
        setNaturalSize({ width: videoWidth, height: videoHeight });
      }
    }
    setVideoReady(true);
  }, []);

  const handleVideoError = useCallback(() => {
    if (activeVideoUrl) markMediaFailed(activeVideoUrl);
    setVideoError(true);
    setVideoReady(true);
    setIsPlaying(false);
    setIsBuffering(false);
    attemptPostRefresh(activeVideoUrl);
  }, [activeVideoUrl, attemptPostRefresh]);

  return (
    <div 
      className="w-full bg-transparent flex flex-col"
      role="article"
      aria-label="Video post"
    >
      <FeedCreatorHeader 
        post={post} 
        onFollow={interactionProps.onFollow} 
        onMore={interactionProps.onMore} 
      />

      {/* Video Content */}
      <div className="mt-1.5 lg:flex lg:flex-row lg:gap-3 lg:items-center">
      <div
        ref={videoContainerRef}
        data-testid={`video-container-${post.id}`}
        className="relative w-full lg:flex-1 bg-[var(--bg-secondary)] border-y sm:border border-[var(--border)] rounded-none sm:rounded-[20px] overflow-hidden flex items-center justify-center group cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/50"
        style={{
          aspectRatio: String(resolvedAspectRatio),
        }}
        onDoubleClick={handleDoubleClick}
        onClick={(e) => {
          if (e?.detail >= 2 || clickTimerRef.current) {
            // Second tap or native multi-click within 260ms — treat as double-tap Respect and cancel single-tap
            if (clickTimerRef.current) {
              clearTimeout(clickTimerRef.current);
              clickTimerRef.current = null;
            }
            handleDoubleClick(e);
            return;
          }
          const targetEl = videoContainerRef.current;
          clickTimerRef.current = setTimeout(() => {
            clickTimerRef.current = null;
            if (isTheatreEligible && typeof interactionProps?.onOpenTheatre === 'function') {
              interactionProps.onOpenTheatre(post, {
                triggerEl: targetEl,
                videoEl: videoRef.current,
                wasPlaying: Boolean(videoRef.current ? !videoRef.current.paused : isPlaying),
              });
            } else {
              interactionProps?.onViewPost?.(post.id, post);
            }
          }, 260);
        }}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        role="button"
        aria-label={`View video post by ${post.creator?.displayName || 'user'}`}
      >
        {!videoError && activeVideoUrl ? (
          <>
            {!videoReady && !dataSaverMode && !activeThumbnailUrl && (
              <div
                className="absolute inset-0 bg-[var(--bg-secondary)] animate-pulse pointer-events-none"
                aria-label="Loading video"
              />
            )}
            <video
              ref={videoRef}
              src={activeVideoUrl}
              poster={!videoReady && activeThumbnailUrl && !isMediaFailed(activeThumbnailUrl) ? activeThumbnailUrl : undefined}
              preload={dataSaverMode ? "none" : "metadata"}
              playsInline
              width={400}
              height={500}
              className="w-full h-full object-cover object-center"
              loop
              muted={isMuted}
              onTimeUpdate={handleTimeUpdate}
              onWaiting={handleWaiting}
              onPlaying={handlePlaying}
              onLoadedMetadata={handleLoadedMetadata}
              onLoadedData={() => setVideoReady(true)}
              onError={handleVideoError}
              aria-label={post.caption || 'Video content'}
            />
            {isTheatreEligible && typeof interactionProps?.onOpenTheatre === 'function' && (
              <div
                data-testid="video-theatre-hint"
                className="absolute top-3 right-3 z-20 px-2.5 py-1 rounded-full bg-black/65 text-white text-[11px] font-medium pointer-events-none border border-white/15"
              >
                Tap for theatre
              </div>
            )}
          </>
        ) : (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--bg-secondary)] text-[var(--text-muted)] gap-2 p-6 text-center"
            data-testid="media-unavailable-tile"
          >
            {(rawThumbSrc || thumbFallbackSrc) ? (
              <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-35">
                <MediaThumb
                  postId={post.id}
                  kind="post"
                  src={activeThumbnailUrl || rawThumbSrc}
                  fallbackSrc={thumbFallbackSrc}
                  videoSrc={null}
                  alt=""
                  loading="lazy"
                  className="w-full h-full"
                  style={{ aspectRatio: 'auto' }}
                />
              </div>
            ) : null}
            <VideoOff size={28} strokeWidth={1.6} className="relative z-10 opacity-60" aria-hidden="true" />
            <div className="relative z-10 text-[var(--text-secondary)] text-sm font-medium">
              Media not available
            </div>
          </div>
        )}
        
        {/* Play/Pause Overlay Indicator */}
        <AnimatePresence>
          {!isPlaying && !videoError && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.2 }}
              className="absolute inset-0 flex items-center justify-center bg-black/20 pointer-events-none"
              aria-hidden="true"
            >
              <div className="w-16 h-16 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white">
                <Play size={32} fill="white" className="ml-1" />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Unique Drandee Respect Animation Bursts */}
        <AnimatePresence>
          {bursts.map(burst => (
            <motion.div
              key={burst.id}
              initial={{ opacity: 0, scale: 0.2, rotate: -20 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={{ opacity: 0, scale: 1.4, filter: 'blur(4px)' }}
              transition={{ duration: 0.6, type: 'spring', bounce: 0.5 }}
              className="absolute pointer-events-none z-30 flex items-center justify-center"
              style={{ left: burst.x - 40, top: burst.y - 40, width: 80, height: 80 }}
              aria-hidden="true"
            >
              <div className="relative flex items-center justify-center">
                {/* Outer Glow */}
                <motion.div 
                  initial={{ scale: 0.8, opacity: 0.8 }}
                  animate={{ scale: 2, opacity: 0 }}
                  transition={{ duration: 0.6, ease: "easeOut" }}
                  className="absolute inset-0 rounded-full bg-primary mix-blend-screen"
                />
                {/* Core Shape */}
                <svg width="60" height="60" viewBox="0 0 24 24" fill="none" className="text-primary drop-shadow-xl relative z-10">
                  <path d="M12 2l2.4 7.6h8l-6.4 4.8 2.4 7.6-6.4-4.8-6.4 4.8 2.4-7.6-6.4-4.8h8z" fill="currentColor" />
                </svg>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        {/* Play/Pause Toggle */}
        <button 
          onClick={togglePlay}
          className="absolute bottom-3 left-3 w-11 h-11 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white z-20 hover:bg-black/80 transition-colors focus:outline-none focus:ring-2 focus:ring-white/30"
          aria-label={isPlaying ? 'Pause video' : 'Play video'}
        >
          {isPlaying ? <Pause size={16} /> : <Play size={16} fill="white" />}
        </button>

        {/* Mute Toggle */}
        <button 
          onClick={toggleMute}
          className="absolute bottom-3 left-16 w-11 h-11 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white z-20 hover:bg-black/80 transition-colors focus:outline-none focus:ring-2 focus:ring-white/30"
          aria-label={isMuted ? 'Unmute video' : 'Mute video'}
        >
          {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>

        {/* Duration / Timer Pill */}
        <div className="absolute bottom-3 right-3 px-2.5 py-1.5 rounded-md bg-black/60 backdrop-blur-md text-white text-[11px] font-semibold tracking-wider z-20 min-w-[48px] text-center">
          {formatTime(videoDuration)}
        </div>

        {/* Buffering Indicator */}
        <AnimatePresence>
          {isBuffering && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 flex items-center justify-center bg-black/10 z-10 pointer-events-none"
              aria-hidden="true"
            >
              <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Minimal Progress Bar */}
        <div 
          className="absolute bottom-0 left-0 w-full h-[3px] bg-white/20"
          role="progressbar"
          aria-valuenow={Math.round(progress)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Video progress"
        >
          <div 
            className="h-full bg-[var(--primary)] transition-all duration-75 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* Desktop vertical action rail (right of media) */}
      <div className="hidden lg:block shrink-0">
        <PostActions post={post} onViews={interactionProps?.onViewsClick} {...interactionProps} vertical />
      </div>
      </div>

      {/* Caption directly below content */}
      <div className="mt-2.5 px-3 sm:px-1">
        <PostInfo post={post} onTagClick={interactionProps?.onTagClick} />
        
        {/* Original Audio Indicator */}
        <div 
          onClick={(e) => {
            e.stopPropagation();
            interactionProps?.onAudioClick && interactionProps.onAudioClick(post);
          }}
          className="inline-flex items-center gap-2 mt-1.5 px-3 py-1.5 min-h-[36px] bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text-primary)] rounded-lg max-w-[260px] cursor-pointer group hover:bg-[var(--border-light)] transition-colors"
        >
          <div className={`shrink-0 text-[var(--text-primary)] ${isPlaying ? 'animate-[spin_3s_linear_infinite]' : ''}`}>
            <Music size={15} />
          </div>
          <span className="text-[13px] font-medium whitespace-nowrap overflow-hidden text-ellipsis flex-1">
            {post.audioName ||
              post.audio_name ||
              post.content?.audio?.title ||
              post.audio?.title ||
              ((post.creator?.username || post.creatorUsername)
                ? `Original audio · @${(post.creator?.username || post.creatorUsername).replace(/^@+/, '')}`
                : 'Original audio')}
          </span>
          {(post.audioName || post.audio_name || post.content?.audio?.title || post.audio?.title) && (
            <span className="text-[12px] text-[var(--text-muted)] shrink-0 truncate max-w-[90px]">
              · {post.audioCreator || post.creator?.displayName || post.creator?.username || 'Author'}
            </span>
          )}
        </div>
      </div>

      {/* Action Bar (mobile only — desktop uses the vertical rail beside the media) */}
      <div className="mt-1.5 px-3 sm:px-1 lg:hidden">
        <PostActions post={post} onViews={interactionProps?.onViewsClick} {...interactionProps} />
      </div>
    </div>
  );
};

export default VideoPost;
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Volume2, VolumeX, Play, Pause, Music, VideoOff } from 'lucide-react';
import { FeedCreatorHeader } from './FeedCreatorHeader';
import { PostActions } from './PostActions';
import { PostInfo } from './PostInfo';
import { motion, AnimatePresence } from 'framer-motion';
import { resolveImage, resolveMediaUrl, isMediaFailed, markMediaFailed } from '../../utils/mediaUrl';
import { SafeImage } from '../common/SafeImage';
import { useSettings } from '../../context/SettingsContext';

export function resolveVideoAspectRatio(post, naturalSize = null) {
  const nw = naturalSize?.width;
  const nh = naturalSize?.height;
  if (typeof nw === 'number' && typeof nh === 'number' && nw > 0 && nh > 0) {
    return {
      ratio: Number(Math.min(Math.max(nw / nh, 0.45), 2.4).toFixed(4)),
      isPortrait: nh > nw,
    };
  }

  const raw = post?.aspectRatio ?? post?.aspect_ratio ?? post?.content?.aspectRatio;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ratio = Number(Math.min(Math.max(raw, 0.45), 2.4).toFixed(4));
    return { ratio, isPortrait: ratio < 0.95 };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const parts = trimmed.match(/^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/i);
    if (parts) {
      const w = parseFloat(parts[1]);
      const h = parseFloat(parts[2]);
      if (w > 0 && h > 0) {
        const ratio = Number(Math.min(Math.max(w / h, 0.45), 2.4).toFixed(4));
        return { ratio, isPortrait: ratio < 0.95 };
      }
    }
    const num = parseFloat(trimmed);
    if (Number.isFinite(num) && num > 0) {
      const ratio = Number(Math.min(Math.max(num, 0.45), 2.4).toFixed(4));
      return { ratio, isPortrait: ratio < 0.95 };
    }
  }

  const mw = Number(post?.width ?? post?.content?.width);
  const mh = Number(post?.height ?? post?.content?.height);
  if (Number.isFinite(mw) && Number.isFinite(mh) && mw > 0 && mh > 0) {
    const ratio = Number(Math.min(Math.max(mw / mh, 0.45), 2.4).toFixed(4));
    return { ratio, isPortrait: ratio < 0.95 };
  }

  return { ratio: 0.8, isPortrait: true };
}

export const VideoPost = ({ post, isActive, index, interactionProps }) => {
  const { preferences } = useSettings() || {};
  const autoplayEnabled = preferences?.autoplayVideos !== false;
  const dataSaverMode = !!preferences?.dataSaverMode;
  const videoRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [isBuffering, setIsBuffering] = useState(false);
  const [bursts, setBursts] = useState([]);
  const lastTapRef = useRef(0);
  const firedEvents = useRef(new Set());
  const clickTimerRef = useRef(null);
  const burstTimersRef = useRef([]);

  const videoUrl = useMemo(() => {
    return resolveMediaUrl(post.content?.videoUrl || post.videoUrl);
  }, [post.content, post.videoUrl]);

  const thumbnailUrl = useMemo(() => {
    const imgFallback =
      post.imageUrl && !/\.(mp4|webm|mov|m3u8)(\?|$)/i.test(post.imageUrl)
        ? post.imageUrl
        : null;
    let url = post.content?.thumbnailUrl || post.thumbnailUrl || post.thumbnail || imgFallback;
    if (url && /\.(mp4|webm|mov|m3u8)(\?|$)/i.test(url)) return null;
    if (url && url.includes('via.placeholder.com')) {
      url = url.replace('via.placeholder.com', 'placehold.co');
    }
    return resolveImage(url, 640);
  }, [post.content, post.thumbnailUrl, post.thumbnail, post.imageUrl]);

  const [videoDuration, setVideoDuration] = useState(0);
  const [videoError, setVideoError] = useState(() => !videoUrl || isMediaFailed(videoUrl));
  const [videoReady, setVideoReady] = useState(false);
  const [naturalSize, setNaturalSize] = useState(null);

  const { ratio: resolvedAspectRatio, isPortrait } = useMemo(
    () => resolveVideoAspectRatio(post, naturalSize),
    [post, naturalSize]
  );

  // Autoplay when active and enabled in Feed Preferences (never loop on broken media)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || videoError || !videoUrl || isMediaFailed(videoUrl)) return;

    if (isActive && autoplayEnabled) {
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
      if (!isActive) {
        video.currentTime = 0;
        firedEvents.current = new Set();
      }
    }
  }, [isActive, autoplayEnabled, post, videoError, videoUrl]);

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
    if (now - lastTapRef.current < 500) return; // Debounce duplicate events
    lastTapRef.current = now;
    
    // Get click coordinates relative to the container
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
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

  useEffect(() => {
    const broken = !videoUrl || isMediaFailed(videoUrl);
    setVideoError(broken);
    setVideoReady(broken);
    setNaturalSize(null);
    if (broken) {
      setIsPlaying(false);
      setIsBuffering(false);
    }
  }, [post.id, videoUrl]);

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
    if (videoUrl) markMediaFailed(videoUrl);
    setVideoError(true);
    setVideoReady(true);
    setIsPlaying(false);
    setIsBuffering(false);
  }, [videoUrl]);

  const maxHeightExpr = isPortrait ? 'min(75dvh, 680px)' : 'min(75dvh, 720px)';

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
      <div className="w-full lg:flex-1 flex justify-center">
      <div
        data-testid={`video-container-${post.id}`}
        className="relative w-full bg-[var(--bg-secondary)] border border-[var(--border)] rounded-[20px] overflow-hidden flex items-center justify-center group cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/50"
        style={{
          aspectRatio: String(resolvedAspectRatio),
          maxHeight: maxHeightExpr,
          maxWidth: `min(100%, calc(${maxHeightExpr} * ${resolvedAspectRatio}))`,
        }}
        onDoubleClick={handleDoubleClick}
        onClick={() => {
          if (clickTimerRef.current) {
            // Second click within delay window — this is a double-click
            clearTimeout(clickTimerRef.current);
            clickTimerRef.current = null;
            return;
          }
          clickTimerRef.current = setTimeout(() => {
            clickTimerRef.current = null;
            interactionProps?.onViewPost?.(post.id, post);
          }, 250);
        }}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        role="button"
        aria-label={`View video post by ${post.creator?.displayName || 'user'}`}
      >
        {!videoError && videoUrl ? (
          <>
            {!videoReady && !dataSaverMode && !thumbnailUrl && (
              <div
                className="absolute inset-0 bg-[var(--bg-secondary)] animate-pulse pointer-events-none"
                aria-label="Loading video"
              />
            )}
            <video
              ref={videoRef}
              src={videoUrl}
              poster={thumbnailUrl && !isMediaFailed(thumbnailUrl) ? thumbnailUrl : undefined}
              preload={dataSaverMode ? "none" : "metadata"}
              playsInline
              width={400}
              height={500}
              className="w-full h-full object-contain"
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
          </>
        ) : (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--bg-secondary)] text-[var(--text-muted)] gap-2 p-6 text-center"
            data-testid="media-unavailable-tile"
          >
            {thumbnailUrl && !isMediaFailed(thumbnailUrl) ? (
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                <SafeImage
                  src={thumbnailUrl}
                  alt="Thumbnail"
                  width={400}
                  height={500}
                  transformWidth={640}
                  loading="lazy"
                  decoding="async"
                  showSkeleton={false}
                  fallback="none"
                  containerClassName="w-full h-full"
                  className="w-full h-full object-cover opacity-35"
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
      </div>
      <div className="hidden lg:block shrink-0">
        <PostActions post={post} onViews={interactionProps?.onViewsClick} {...interactionProps} vertical />
      </div>
      </div>

      {/* Caption directly below content */}
      <div className="mt-2.5 px-1">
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
      <div className="mt-1.5 px-1 lg:hidden">
        <PostActions post={post} onViews={interactionProps?.onViewsClick} {...interactionProps} />
      </div>
    </div>
  );
};

export default VideoPost;
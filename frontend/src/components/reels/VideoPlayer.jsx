import React, { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from 'react';
import { VideoOff } from 'lucide-react';
import {
  resolveMediaUrl,
  resolveImage,
  isMediaFailed,
  markMediaFailed,
  clearMediaFailed,
  isSignedMediaUrlExpired,
  refreshPostMediaUrl,
} from '../../utils/mediaUrl';
import { SafeImage } from '../common/SafeImage';
import { useSettings } from '../../context/SettingsContext';

export const VideoPlayer = forwardRef(({ post, isActive, paused, speed = 1.0, globalMuted = false, onAutoplayBlockedMute, onUnmutedPlaySuccess, onLoadedData }, ref) => {
  const { preferences } = useSettings() || {};
  const autoplayEnabled = preferences?.autoplayVideos !== false;
  const dataSaverMode = !!preferences?.dataSaverMode;
  const videoRef = useRef(null);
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
  }, [post?.id, post?.videoUrl, post?.content?.videoUrl]);

  const rawVideoInput = refreshedMedia?.videoUrl || post?.videoUrl || post?.content?.videoUrl;
  const canonicalVideoUrl = resolveMediaUrl(rawVideoInput, { allowExpired: false });
  const rawPoster =
    refreshedMedia?.thumbnailUrl ||
    post?.thumbnailUrl ||
    post?.content?.thumbnailUrl ||
    post?.thumbnail ||
    post?.imageUrl ||
    post?.content?.imageUrl ||
    null;
  const canonicalThumbnail =
    rawPoster && !/\.(mp4|webm|mov|m3u8)(\?|$)/i.test(rawPoster)
      ? resolveImage(rawPoster, 640)
      : null;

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
          setHasMetadata(false);
        }
      });
    },
    [post?.id]
  );

  const [videoError, setVideoError] = useState(() => Boolean(canonicalVideoUrl && isMediaFailed(canonicalVideoUrl)));
  const [hasMetadata, setHasMetadata] = useState(false);
  const wasPlayingAttemptedRef = useRef(false);

  useImperativeHandle(ref, () => videoRef.current);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || videoError || !canonicalVideoUrl || isMediaFailed(canonicalVideoUrl)) return;
    v.muted = Boolean(globalMuted);
    if (isActive && !paused && autoplayEnabled) {
      wasPlayingAttemptedRef.current = true;
      try {
        const playPromise = v.play?.();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise.then(
            () => {
              if (!globalMuted && !v.muted) {
                onUnmutedPlaySuccess?.(post?.id);
              }
            },
            (err) => {
              if (err?.name === 'AbortError') return;
              if (!globalMuted) {
                try { v.muted = true; } catch (_) {}
                onAutoplayBlockedMute?.(post?.id);
                try {
                  const retryPromise = v.play?.();
                  if (retryPromise && typeof retryPromise.catch === 'function') {
                    retryPromise.catch(() => {});
                  }
                } catch (_) {}
              }
            }
          );
        } else if (!globalMuted && !v.muted) {
          onUnmutedPlaySuccess?.(post?.id);
        }
      } catch (err) {
        if (!globalMuted && err?.name !== 'AbortError') {
          try { v.muted = true; } catch (_) {}
          onAutoplayBlockedMute?.(post?.id);
        }
      }
    } else if ((wasPlayingAttemptedRef.current || !v.paused) && typeof v.pause === 'function') {
      wasPlayingAttemptedRef.current = false;
      v.pause();
    }
  }, [post?.id, isActive, paused, autoplayEnabled, videoError, canonicalVideoUrl, globalMuted, onAutoplayBlockedMute, onUnmutedPlaySuccess]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.playbackRate = speed;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?.id]);

  useEffect(() => {
    const rawUnchecked = resolveMediaUrl(rawVideoInput);
    if (rawUnchecked && isSignedMediaUrlExpired(rawUnchecked)) {
      attemptPostRefresh(rawUnchecked);
    }
    const broken = Boolean(canonicalVideoUrl && isMediaFailed(canonicalVideoUrl));
    setVideoError(broken);
    setHasMetadata(broken);
  }, [post?.id, canonicalVideoUrl, rawVideoInput, attemptPostRefresh]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = Boolean(globalMuted);
    }
  }, [globalMuted, post?.id]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || typeof IntersectionObserver !== 'function') return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => { if (!entry.isIntersecting && !v.paused) v.pause(); },
      { threshold: 0.5 }
    );
    observer.observe(v);
    return () => observer.disconnect();
  }, []);

  const handleVideoError = useCallback(() => {
    if (canonicalVideoUrl) markMediaFailed(canonicalVideoUrl);
    setVideoError(true);
    setHasMetadata(true);
    attemptPostRefresh(canonicalVideoUrl);
  }, [canonicalVideoUrl, attemptPostRefresh]);

  const handleVideoLoadedMetadata = useCallback(() => {
    setHasMetadata(true);
  }, []);

  const handleVideoLoadedData = useCallback((e) => {
    setHasMetadata(true);
    onLoadedData?.(e);
  }, [onLoadedData]);

  return (
    <div data-testid="reel-video-container" className="reels-video-container" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', backgroundColor: '#080808', zIndex: 1 }}>
      {canonicalVideoUrl?.trim() ? (
        !videoError ? (
          <>
            {!hasMetadata && (
              <div
                data-testid="reel-aspect-placeholder"
                className="absolute inset-0 pointer-events-none"
                style={{
                  width: '100%',
                  height: '100%',
                  aspectRatio: '9 / 16',
                  background: canonicalThumbnail ? 'transparent' : '#080808',
                }}
                aria-label="Loading reel"
              />
            )}
            <video
              ref={videoRef}
              src={canonicalVideoUrl}
              poster={canonicalThumbnail && !isMediaFailed(canonicalThumbnail) ? canonicalThumbnail : undefined}
              loop
              muted={Boolean(globalMuted)}
              playsInline
              preload={dataSaverMode ? "none" : "metadata"}
              controls={false}
              onLoadedMetadata={handleVideoLoadedMetadata}
              onLoadedData={handleVideoLoadedData}
              onError={handleVideoError}
              aria-label={post?.caption || 'Reel video'}
              className="reels-video w-full h-full object-contain object-center"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                zIndex: 1,
                aspectRatio: hasMetadata ? undefined : '9 / 16',
                backgroundColor: '#080808',
                objectFit: 'contain',
                objectPosition: 'center',
              }}
            />
          </>
        ) : (
          <div
            data-testid="media-unavailable-tile"
            style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#080808', color: '#9CA3AF', gap: 8 }}
          >
            {canonicalThumbnail && !isMediaFailed(canonicalThumbnail) ? (
              <SafeImage
                postId={post?.id}
                src={canonicalThumbnail}
                alt="Post"
                transformWidth={640}
                showSkeleton={false}
                fallback="none"
                containerClassName="absolute inset-0"
                style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'center', opacity: 0.35 }}
              />
            ) : null}
            <VideoOff size={28} strokeWidth={1.6} style={{ position: 'relative', zIndex: 1, opacity: 0.6 }} aria-hidden="true" />
            <div style={{ position: 'relative', zIndex: 1, color: 'var(--text-secondary)', fontSize: 13, fontWeight: 500, textAlign: 'center', padding: '0 24px' }}>
              Media not available
            </div>
          </div>
        )
      ) : post?.contentType === 'text' || post?.type === 'text' ? (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 20px', background: '#080808' }}>
           <p style={{ color: '#FFFFFF', fontSize: '1.2rem', textAlign: 'center', fontWeight: '500', lineHeight: '1.5' }}>{post.caption || post.content?.text || post.content?.caption || ''}</p>
        </div>
      ) : canonicalThumbnail ? (
        <SafeImage
          src={canonicalThumbnail}
          alt="Reel content"
          transformWidth={640}
          containerClassName="absolute inset-0"
          className="w-full h-full object-contain object-center"
          style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'center', backgroundColor: '#080808' }}
          fallbackText="Media not available"
        />
      ) : (
        <div
          data-testid="media-unavailable-tile"
          style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#080808', color: '#9CA3AF', gap: 8 }}
        >
          <VideoOff size={28} strokeWidth={1.6} style={{ opacity: 0.6 }} aria-hidden="true" />
          <span style={{ color: '#D1D5DB', fontSize: 13, fontWeight: 500 }}>Media not available</span>
        </div>
      )}
    </div>
  );
});

VideoPlayer.displayName = 'VideoPlayer';
export default VideoPlayer;

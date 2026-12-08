import React, { useEffect, useRef, useState, forwardRef, useImperativeHandle } from 'react';
import { resolveMediaUrl, resolveImage, isMediaFailed } from '../../utils/mediaUrl';
import { SafeImage } from '../common/SafeImage';
import { useSettings } from '../../context/SettingsContext';

export const VideoPlayer = forwardRef(({ post, isActive, paused, speed = 1.0, globalMuted = true, onLoadedData }, ref) => {
  const { preferences } = useSettings() || {};
  const autoplayEnabled = preferences?.autoplayVideos !== false;
  const dataSaverMode = !!preferences?.dataSaverMode;
  const videoRef = useRef(null);
  const [videoError, setVideoError] = useState(false);

  useImperativeHandle(ref, () => videoRef.current);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isActive && !paused && autoplayEnabled) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [isActive, paused, autoplayEnabled]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.playbackRate = speed;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?.id]);

  useEffect(() => {
    setVideoError(false);
  }, [post?.id]);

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
    if (!v) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (!entry.isIntersecting && !v.paused) v.pause(); },
      { threshold: 0.5 }
    );
    observer.observe(v);
    return () => observer.disconnect();
  }, []);

  const canonicalVideoUrl = resolveMediaUrl(post?.videoUrl || post?.content?.videoUrl);
  const rawPoster =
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

  return (
    <div style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', background: 'var(--bg-primary, #121215)' }}>
      {canonicalVideoUrl?.trim() ? (
        !videoError ? (
          <video
            ref={videoRef}
            src={canonicalVideoUrl}
            poster={isMediaFailed(canonicalThumbnail) ? undefined : canonicalThumbnail}
            loop
            muted={Boolean(globalMuted)}
            playsInline
            preload={dataSaverMode ? "none" : "metadata"}
            controls={false}
            onLoadedData={onLoadedData}
            onError={() => setVideoError(true)}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-secondary)', gap: 8 }}>
            {canonicalThumbnail ? (
              <SafeImage
                src={canonicalThumbnail}
                alt="Post"
                transformWidth={640}
                showSkeleton={false}
                fallback="none"
                containerClassName="absolute inset-0"
                style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.45 }}
              />
            ) : null}
            <div style={{ position: 'relative', zIndex: 1, color: 'var(--text-secondary)', fontSize: 13, textAlign: 'center', padding: '0 24px' }}>
              Media not available
            </div>
          </div>
        )
      ) : post?.contentType === 'text' || post?.type === 'text' ? (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 20px', background: 'linear-gradient(to bottom right, #2a2a3a, #1a1a24)' }}>
           <p style={{ color: '#fff', fontSize: '1.2rem', textAlign: 'center', fontWeight: '500', lineHeight: '1.5', textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>{post.caption || post.content?.text || post.content?.caption || ''}</p>
        </div>
      ) : canonicalThumbnail ? (
        <SafeImage
          src={canonicalThumbnail}
          alt="Reel content"
          transformWidth={640}
          containerClassName="absolute inset-0"
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          fallbackText="Media not available"
        />
      ) : (
        <div style={{ position: 'absolute', inset: 0, background: 'var(--bg-secondary)' }} />
      )}
      {/* Gradient vignette */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: 'linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.18) 55%, transparent 100%)',
      }} />
    </div>
  );
});

VideoPlayer.displayName = 'VideoPlayer';
export default VideoPlayer;

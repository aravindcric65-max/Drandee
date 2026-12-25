import React, { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FeedCreatorHeader } from './FeedCreatorHeader';
import { PostActions } from './PostActions';
import { PostInfo } from './PostInfo';
import { SafeImage } from '../common/SafeImage';
import { resolveVideoAspectRatio } from './VideoPost';

export const PhotoPost = ({ post, isActive, index, interactionProps }) => {
  const [bursts, setBursts] = useState([]);
  const [naturalSize, setNaturalSize] = useState(null);
  const lastTapRef = useRef(0);
  const containerRef = useRef(null);
  const clickTimerRef = useRef(null);
  const burstTimersRef = useRef([]);

  const { ratio: resolvedAspectRatio, isPortrait } = useMemo(
    () => resolveVideoAspectRatio(post, naturalSize),
    [post, naturalSize]
  );
  const maxHeightExpr = isPortrait ? 'min(75dvh, 680px)' : 'min(75dvh, 720px)';

  const rawImageUrl = useMemo(() => {
    return post.content?.imageUrl || post.imageUrl || null;
  }, [post.content, post.imageUrl]);

  const imageAlt = useMemo(() => {
    return post.content?.caption || post.caption || 'Photo';
  }, [post.content, post.caption]);

  const handleDoubleClick = useCallback((e) => {
    e.stopPropagation();
    e.preventDefault();
    
    // Cancel any pending single-click (viewer open) timer
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    
    const now = Date.now();
    if (now - lastTapRef.current < 500) return;
    lastTapRef.current = now;
    
    // Get click coordinates relative to the container
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    const newBurst = { id: Date.now(), x, y };
    setBursts(prev => [...prev, newBurst]);
    
    // Trigger respect action (forceAdd=true to prevent unlike)
    if (interactionProps?.onRespect) {
      interactionProps.onRespect(post.id, true);
    }

    // Clean up burst after animation completes (1 second)
    const tid = setTimeout(() => {
      setBursts(prev => prev.filter(b => b.id !== newBurst.id));
    }, 1000);
    burstTimersRef.current.push(tid);
  }, [interactionProps, post.id]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      // Simulate double tap on keyboard
      if (interactionProps?.onRespect) {
        interactionProps.onRespect(post.id, true);
      }
    }
  }, [interactionProps, post.id]);

  // Cleanup click & burst timers on unmount
  useEffect(() => {
    const timers = burstTimersRef.current;
    return () => {
      if (clickTimerRef.current) {
        clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
      timers.forEach((tid) => clearTimeout(tid));
    };
  }, []);

  return (
    <div 
      className="w-full bg-transparent flex flex-col"
      role="article"
      aria-label="Photo post"
    >
      <FeedCreatorHeader 
        post={post} 
        onFollow={interactionProps.onFollow} 
        onMore={interactionProps.onMore} 
      />

      {/* Photo Content */}
      <div className="mt-1.5 lg:flex lg:flex-row lg:gap-3 lg:items-center">
      <div className="w-full lg:flex-1 flex justify-center">
      <div 
        ref={containerRef}
        className="relative w-full bg-[var(--bg-secondary)] border border-[var(--border)] rounded-[20px] overflow-hidden flex items-center justify-center cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/50"
        style={{
          aspectRatio: String(resolvedAspectRatio),
          maxHeight: maxHeightExpr,
          maxWidth: `min(100%, calc(${maxHeightExpr} * ${resolvedAspectRatio}))`,
        }}
        onDoubleClick={handleDoubleClick}
        onClick={() => {
          if (clickTimerRef.current) {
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
        aria-label={`View photo post by ${post.creator?.displayName || 'user'}`}
      >
        <SafeImage
          src={rawImageUrl}
          alt={imageAlt}
          width={400}
          height={500}
          transformWidth={640}
          loading={index < 2 ? "eager" : "lazy"}
          fetchPriority={index === 0 ? "high" : undefined}
          decoding="async"
          className="w-full h-full object-contain"
          fallbackText="Media not available"
          draggable={false}
          onLoad={(e) => {
            const img = e?.currentTarget;
            if (img?.naturalWidth > 0 && img?.naturalHeight > 0) {
              setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
            }
          }}
        />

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
                  className="absolute inset-0 rounded-full bg-red-500 mix-blend-screen"
                />
                {/* Core Shape */}
                <svg width="60" height="60" viewBox="0 0 24 24" fill="none" className="text-red-500 drop-shadow-xl relative z-10">
                  <path d="M12 2l2.4 7.6h8l-6.4 4.8 2.4 7.6-6.4-4.8-6.4 4.8 2.4-7.6-6.4-4.8h8z" fill="currentColor" />
                </svg>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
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
      </div>

      {/* Action Bar (mobile only — desktop uses the vertical rail beside the media) */}
      <div className="mt-1.5 px-1 lg:hidden">
        <PostActions post={post} onViews={interactionProps?.onViewsClick} {...interactionProps} />
      </div>
    </div>
  );
};

export default PhotoPost;
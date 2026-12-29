import React, { useState, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  RespectIcon, CommentIcon, ShareIcon, BookmarkIcon, EyeIcon
} from '../reels/ReelsIcons';

export const PostActions = ({
  post,
  onRespect,
  onComment,
  onShare,
  onSave,
  onViews,
  userInteraction = {},
  stats = {},
  vertical = false
}) => {
  // Optimistic State
  const [hasRespected, setHasRespected] = useState(
    userInteraction.hasRespected ?? post.has_respected ?? post.hasRespected ?? false
  );
  const [respects, setRespects] = useState(
    stats.respects ?? post.totalRespects ?? post.respects ?? 0
  );
  // saves is initialized from post.saves (the reliable top-level field populated by postModel),
  // with stats.saves as fallback. Do NOT use stats.saves || 0 alone — stats may be stale.
  const [saves, setSaves] = useState(post.saves ?? stats.saves ?? 0);

  const [hasSaved, setHasSaved] = useState(
    userInteraction.hasSaved ?? post.has_saved ?? post.hasSaved ?? false
  );

  // Sync respect/hasSaved state when external engagement events update the parent
  React.useEffect(() => {
    setHasRespected(
      userInteraction.hasRespected ?? post.has_respected ?? post.hasRespected ?? post.userInteraction?.hasRespected ?? false
    );
  }, [userInteraction.hasRespected, post.has_respected, post.hasRespected, post.userInteraction?.hasRespected, post.id]);

  React.useEffect(() => {
    setRespects(stats.respects ?? post.totalRespects ?? post.respects ?? 0);
  }, [stats.respects, post.totalRespects, post.respects, post.id]);

  React.useEffect(() => {
    setHasSaved(
      userInteraction.hasSaved ?? post.has_saved ?? post.hasSaved ?? post.userInteraction?.hasSaved ?? false
    );
  }, [userInteraction.hasSaved, post.has_saved, post.hasSaved, post.userInteraction?.hasSaved, post.id]);

  // Sync saves count separately — driven ONLY by post.saves changing on the post object.
  // This fires when Feed.jsx processes engagement_updated and updates the post in its state.
  // Keeping this separate prevents a hasSaved change from resetting the optimistic saves count.
  React.useEffect(() => {
    setSaves(post.saves ?? stats.saves ?? 0);
  }, [post.saves, post.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [bursts, setBursts] = useState([]);
  const [actionError, setActionError] = useState('');
  const errorTimerRef = React.useRef(null);
  
  const isSubmittingRespect = React.useRef(false);
  const isSubmittingSave = React.useRef(false);

  const showErrorFeedback = useCallback((msg) => {
    setActionError(msg);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setActionError(''), 3000);
  }, []);

  React.useEffect(() => () => {
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
  }, []);

  const handleRespect = useCallback(async (e) => {
    if (e) e.stopPropagation();
    if (isSubmittingRespect.current) return;
    isSubmittingRespect.current = true;
    setActionError('');
    
    const newVal = !hasRespected;
    setHasRespected(newVal);

    // Add burst animation when giving respect
    if (newVal) {
      const newBurst = { id: Date.now(), x: 20, y: 20 };
      setBursts(prev => [...prev, newBurst]);
      setTimeout(() => {
        setBursts(prev => prev.filter(b => b.id !== newBurst.id));
      }, 1000);
    }

    try {
      if (onRespect) {
        const result = await onRespect(post.id);
        if (result && result.success === false) {
          throw new Error(result.error || 'Could not update respect.');
        }
      }
    } catch (error) {
      console.error('Respect error:', error);
      setHasRespected(!newVal);
      showErrorFeedback('Could not update respect. Please try again.');
    } finally {
      isSubmittingRespect.current = false;
    }
  }, [hasRespected, onRespect, post.id, showErrorFeedback]);

  const handleSave = useCallback(async (e) => {
    if (e) e.stopPropagation();
    if (isSubmittingSave.current) return;
    isSubmittingSave.current = true;
    setActionError('');

    try {
      if (onSave) {
        const result = await onSave(post.id, hasSaved);
        if (result && result.success === false) {
          throw new Error(result.error || 'Could not update saved state.');
        }
      }
    } catch (error) {
      console.error('Save error:', error);
      showErrorFeedback(error?.message || 'Could not update saved post.');
    } finally {
      isSubmittingSave.current = false;
    }
  }, [hasSaved, onSave, post.id, showErrorFeedback]);

  const handleKeyDown = useCallback((e, action) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      action(e);
    }
  }, []);

  const actionStyle = useMemo(() =>
    vertical
      ? "flex flex-col items-center justify-center gap-1 transition-colors duration-[150ms] group rounded-xl hover:bg-[var(--primary)]/10 px-1 py-2 min-w-[44px] min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-inset"
      : "flex items-center justify-center gap-1.5 transition-colors duration-[150ms] group rounded-xl hover:bg-[var(--primary)]/10 py-2 px-2.5 min-w-[44px] min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-inset"
  , [vertical]);

  const formatCount = useMemo(() => (count) => {
    if (!count) return '0';
    if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
    if (count >= 1000) return `${(count / 1000).toFixed(1)}K`;
    return String(count);
  }, []);

  const commentCount = useMemo(() => {
    return stats.comments ?? post.comments ?? post.engagement?.commentCount ?? 0;
  }, [stats.comments, post.comments, post.engagement?.commentCount]);

  const viewCount = useMemo(() => {
    return stats.views ?? post.views ?? post.watchCount ?? post.engagement?.viewCount ?? 0;
  }, [stats.views, post.views, post.watchCount, post.engagement?.viewCount]);

  const shareCount = useMemo(() => {
    return stats.shares ?? post.shares ?? post.share_count ?? post.engagement?.shareCount ?? 0;
  }, [stats.shares, post.shares, post.share_count, post.engagement?.shareCount]);

  return (
    <div 
      className={
        vertical
          ? "w-14 flex flex-col gap-4 py-2 z-10 relative"
          : "w-full py-1 flex items-center justify-between border-t border-[var(--border)] pt-3 z-10 relative px-1"
      }
      role="group"
      aria-label="Post actions"
    >
      <div className={
        vertical
          ? "flex flex-col items-center gap-4"
          : "flex items-center gap-2 sm:gap-3 md:gap-4 overflow-x-auto hide-scrollbar"
      }>
        {/* Views */}
        <motion.button 
          whileTap={{ scale: 0.95 }}
          onClick={(e) => { e.stopPropagation(); onViews && onViews(post.id, post.creator?.id); }}
          onKeyDown={(e) => handleKeyDown(e, () => onViews && onViews(post.id))}
          className={actionStyle}
          aria-label="Viewers list"
          title="Viewers"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-[var(--border-light)] group-hover:bg-[var(--primary)]/15 transition-colors">
            <EyeIcon w={18} />
          </div>
          <span className="text-[length:var(--text-caption)] font-medium tabular-nums text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]">
            {formatCount(viewCount)}
          </span>
        </motion.button>

        {/* Respect */}
        <motion.button 
          whileTap={{ scale: 0.95 }}
          onClick={handleRespect}
          onKeyDown={(e) => handleKeyDown(e, handleRespect)}
          className={actionStyle}
          aria-label={hasRespected ? 'Remove respect' : 'Give respect'}
          title={hasRespected ? 'Remove respect' : 'Respect'}
          aria-pressed={hasRespected}
          style={{ color: hasRespected ? 'var(--primary)' : 'currentColor' }}
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-[var(--border-light)] group-hover:bg-[var(--primary)]/15 transition-colors">
            <RespectIcon active={hasRespected} />
          </div>
          {(!post.privacy?.hideRespectCount && !post.hide_like_count && !post.hideLikeCount) && (
            <span className={`text-[length:var(--text-caption)] font-semibold tabular-nums ${
            hasRespected ? 'text-[var(--primary)]' : 'text-[var(--text-secondary)]'
            }`}>
              {formatCount(respects)}
            </span>
          )}
        </motion.button>

        {/* Comment */}
        <motion.button 
          whileTap={{ scale: 0.95 }}
          onClick={(e) => { e.stopPropagation(); onComment && onComment(post.id); }}
          onKeyDown={(e) => handleKeyDown(e, () => onComment && onComment(post.id))}
          className={actionStyle}
          aria-label="Comment on post"
          title="Comment"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-[var(--border-light)] group-hover:bg-[var(--primary)]/15 transition-colors">
            <CommentIcon />
          </div>
          <span className="text-[length:var(--text-caption)] font-semibold tabular-nums text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]">
            {formatCount(commentCount)}
          </span>
        </motion.button>

        {/* Share */}
        <motion.button 
          whileTap={{ scale: 0.95 }}
          onClick={(e) => { e.stopPropagation(); onShare && onShare(post.id); }}
          onKeyDown={(e) => handleKeyDown(e, () => onShare && onShare(post.id))}
          className={actionStyle}
          aria-label="Share post"
          title="Share"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-[var(--border-light)] group-hover:bg-[var(--primary)]/15 transition-colors">
            <ShareIcon />
          </div>
          {(!post.privacy?.hideShareCount) && (
            <span className="text-[length:var(--text-caption)] font-semibold tabular-nums text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]">
              {formatCount(shareCount)}
            </span>
          )}
        </motion.button>
        
        {/* Save */}
        <motion.button 
          whileTap={{ scale: 0.95 }}
          onClick={handleSave}
          onKeyDown={(e) => handleKeyDown(e, handleSave)}
          className={actionStyle}
          aria-label={hasSaved ? 'Remove from saved' : 'Save post'}
          title={hasSaved ? 'Remove from saved' : 'Save'}
          aria-pressed={hasSaved}
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-[var(--border-light)] group-hover:bg-[var(--primary)]/15 transition-colors">
            <BookmarkIcon active={hasSaved} />
          </div>
          <span className={`text-[length:var(--text-caption)] font-semibold tabular-nums ${
            hasSaved ? 'text-[var(--primary)]' : 'text-[var(--text-secondary)]'
          } transition-colors group-hover:text-[var(--text-primary)]`}>
            {formatCount(saves)}
          </span>
        </motion.button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="text-[11px] font-medium text-[#FF073A] px-2 py-1 rounded bg-[#FF073A]/10"
        >
          {actionError}
        </div>
      )}

      {/* Unique Respect Animation Bursts */}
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
              <motion.div 
                initial={{ scale: 0.8, opacity: 0.8 }}
                animate={{ scale: 2, opacity: 0 }}
                transition={{ duration: 0.6, ease: "easeOut" }}
                className="absolute inset-0 rounded-full bg-red-500 mix-blend-screen"
              />
              <RespectIcon active={true} />
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

export default PostActions;
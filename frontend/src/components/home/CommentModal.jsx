import React, { useState, useContext, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { UserContext } from '../../context/UserContext';
import { SendIcon } from '../reels/ReelsIcons';
import { useNavigate } from 'react-router-dom';
import { Pin, X } from 'lucide-react';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import { useTheatrePanelPlacement } from '../theatre/TheatrePanelHost';

export const CommentModal = ({
  isOpen,
  onClose,
  postId,
  postCreatorId,
  dark = false,
  theatrePlacement = false,
  portalTarget = null,
  isRotated = false,
  reducedMotion = false,
}) => {
  const { user, postComments, addComment} = useContext(UserContext) || {};
  const { targetEl: theatrePortalTarget, isSidePanel } = useTheatrePanelPlacement({
    enabled: theatrePlacement,
    isOpen,
    portalTarget,
    isRotated,
  });
  const isDarkPanel = dark || theatrePlacement;
  const [cmtText, setCmtText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [commentError, setCommentError] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [visibleCount, setVisibleCount] = useState(20);
  const [isAnimating, setIsAnimating] = useState(false);
  const navigate = useNavigate();
  
  const modalRef = useRef(null);
  const commentsListRef = useRef(null);
  const inputRef = useRef(null);
  const comments = useMemo(
    () => (postId ? postComments?.[postId] || [] : []),
    [postId, postComments]
  );

  const handleEscapeClose = useCallback(() => {
    if (replyTo) setReplyTo(null);
    else onClose?.();
  }, [replyTo, onClose]);

  useModalFocusTrap(isOpen, modalRef, { onEscape: handleEscapeClose, initialFocusRef: inputRef });

  useEffect(() => {
    if (isOpen) {
      setCommentError('');
      setIsTyping(false);
      setVisibleCount(20);
    }
  }, [isOpen, postId]);

  useEffect(() => {
    if (commentsListRef.current && !replyTo) {
      commentsListRef.current.scrollTop = commentsListRef.current.scrollHeight;
    }
  }, [comments.length, replyTo]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const handleSend = useCallback(async () => {
    if (!cmtText.trim() || !postId) return;
    setIsSending(true);
    setCommentError('');
    try {
      if (addComment) {
        const result = await addComment(postId, cmtText.trim(), user?.id, user?.username || user?.name || 'User', replyTo?.id);
        if (result && result.success === false) {
          setCommentError(result.error || 'Could not post comment. Please try again.');
          return;
        }
      }
      setCmtText('');
      setReplyTo(null);
    } catch (error) {
      console.error('Failed to add comment:', error);
      setCommentError('Could not post comment. Please try again.');
    } finally {
      setIsSending(false);
    }
  }, [cmtText, postId, addComment, user, replyTo]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }, [handleSend]);

  const handleNavigateToProfile = useCallback((userId) => {
    if (userId) navigate(`/profile/${userId}`);
  }, [navigate]);

  const handlePinToggle = async (commentId) => {
    try {
      await fetch(`/api/engagement/comments/${commentId}/pin`, {
        method: 'PUT'});
      // A full app would force refresh the comments array here.
    } catch(err) {
      console.error(err);
    }
  };

  const modalVariants = {
    hidden: { y: '100%', opacity: 0.9 },
    visible: {
      y: 0,
      opacity: 1,
      transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
    },
    exit: {
      y: '100%',
      opacity: 0.9,
      transition: { duration: 0.16, ease: 'easeIn' },
    },
  };

  // Group comments into parents and children cleanly without re-filtering on every keystroke
  const topLevelComments = useMemo(
    () => comments.filter((c) => !c.parent_comment_id),
    [comments]
  );
  const repliesByParent = useMemo(() => {
    const map = new Map();
    for (const c of comments) {
      if (!c.parent_comment_id) continue;
      const list = map.get(c.parent_comment_id) || [];
      list.push(c);
      map.set(c.parent_comment_id, list);
    }
    return map;
  }, [comments]);
  const visibleTopComments = useMemo(
    () => topLevelComments.slice(0, visibleCount),
    [topLevelComments, visibleCount]
  );
  const hasMoreComments = topLevelComments.length > visibleCount;
  const isPostAuthor = user?.id === postCreatorId;

  const handleListScroll = useCallback(
    (e) => {
      if (!hasMoreComments) return;
      const el = e.currentTarget;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
        setVisibleCount((n) => n + 20);
      }
    },
    [hasMoreComments]
  );

  const modalContent = theatrePlacement ? (
    isOpen ? (
      <div
        data-testid="comment-modal-overlay"
        data-theatre-placement={isSidePanel ? 'side-panel' : 'bottom-sheet'}
        role="dialog"
        aria-modal="true"
        aria-label="Comments"
        className={`theatre-panel-backdrop ${isSidePanel ? 'theatre-panel-backdrop--side' : 'theatre-panel-backdrop--sheet'}`}
        onClick={(e) => {
          e.stopPropagation();
          onClose?.();
        }}
      >
        <div
          data-testid="comment-modal-sheet"
          ref={modalRef}
          onClick={(e) => e.stopPropagation()}
          className={`${isSidePanel ? 'theatre-side-panel' : 'theatre-bottom-sheet-panel'}${reducedMotion ? ' theatre-panel--reduced' : ''} relative`}
        >
          <div className="w-full pt-2.5 pb-3 flex flex-col items-center border-b border-white/10 bg-[#121215] relative shrink-0">
            {!isSidePanel && (
              <div
                data-testid="comment-modal-handle"
                style={{ width: 36, height: 4 }}
                className="bg-white/20 rounded-full mb-2.5 cursor-pointer shrink-0"
                onClick={onClose}
              />
            )}
            <h3 className="text-white font-bold text-base tracking-wide">Comments</h3>
            <p className="text-[#9CA3AF] text-[11px] mt-1 font-medium">{comments.length} comments</p>
            <button
              type="button"
              data-testid="theatre-panel-close-btn"
              aria-label="Close comments"
              className="theatre-panel-close-btn"
              onClick={onClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div ref={commentsListRef} onScroll={handleListScroll} className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 space-y-5">
            {topLevelComments.length === 0 ? (
              <div className="w-full h-full flex flex-col items-center justify-center text-white/50 text-sm py-12">
                <p>No comments yet. Be the first!</p>
              </div>
            ) : (
              <>
                {visibleTopComments.map((cmt) => (
                  <div key={cmt.id} className="flex flex-col gap-2">
                    <div className="flex gap-3 group">
                      <div onClick={() => handleNavigateToProfile(cmt.userId)} className="w-9 h-9 rounded-full bg-[#FF073A] flex items-center justify-center text-white font-bold text-xs shrink-0 cursor-pointer">
                        {cmt.user ? cmt.user.charAt(0).toUpperCase() : 'U'}
                      </div>
                      <div className="flex flex-col flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span onClick={() => handleNavigateToProfile(cmt.userId)} className="text-[#9CA3AF] text-xs font-semibold cursor-pointer">@{cmt.user}</span>
                          {cmt.is_pinned && <Pin size={10} className="text-[#FF073A] fill-[#FF073A]" />}
                        </div>
                        <span className="text-white text-sm mt-0.5 whitespace-pre-wrap">{cmt.text}</span>
                        <div className="flex items-center gap-4 mt-1">
                          <span className="text-[10px] text-white/50 hover:text-white cursor-pointer" onClick={() => { setReplyTo(cmt); inputRef.current?.focus(); }}>Reply</span>
                          {isPostAuthor && (
                            <span className="text-[10px] text-white/50 hover:text-white cursor-pointer" onClick={() => handlePinToggle(cmt.id)}>{cmt.is_pinned ? 'Unpin' : 'Pin'}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="pl-12 flex flex-col gap-3 mt-1">
                      {(repliesByParent.get(cmt.id) || []).map((reply) => (
                        <div key={reply.id} className="flex gap-3">
                          <div onClick={() => handleNavigateToProfile(reply.userId)} className="w-7 h-7 rounded-full bg-[#991B1B] flex items-center justify-center text-white font-bold text-[10px] shrink-0 cursor-pointer">
                            {reply.user ? reply.user.charAt(0).toUpperCase() : 'U'}
                          </div>
                          <div className="flex flex-col flex-1 min-w-0">
                            <span onClick={() => handleNavigateToProfile(reply.userId)} className="text-[#9CA3AF] text-[10px] font-semibold cursor-pointer">@{reply.user}</span>
                            <span className="text-white text-xs mt-0.5 whitespace-pre-wrap">{reply.text}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {hasMoreComments && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      data-testid="comments-load-more"
                      onClick={() => setVisibleCount((n) => n + 20)}
                      className="min-h-[44px] px-4 rounded-full text-xs font-semibold border border-white/15 text-white bg-[#1C1C22]"
                    >
                      Load more comments ({topLevelComments.length - visibleCount} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="w-full flex flex-col bg-[#121215] border-t border-white/10 shrink-0 pb-[env(safe-area-inset-bottom)]">
            {replyTo && (
              <div className="px-4 py-2 bg-[#1C1C22] border-b border-white/10 flex justify-between items-center">
                <span className="text-xs text-[#9CA3AF]">Replying to @{replyTo.user}</span>
                <button onClick={() => setReplyTo(null)} className="text-xs text-white">Cancel</button>
              </div>
            )}
            {commentError && (
              <div
                role="alert"
                className="mx-3 mt-2 rounded-lg border border-[#FF073A]/40 bg-[#FF073A]/10 px-3 py-1.5 text-xs font-medium text-white"
              >
                {commentError}
              </div>
            )}
            <div className="p-3 flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                aria-label="Add a comment"
                placeholder="Add a comment..."
                value={cmtText}
                onPointerDown={() => setIsTyping(true)}
                onChange={(e) => { setIsTyping(true); setCmtText(e.target.value); }}
                onKeyDown={handleKeyDown}
                disabled={isSending}
                className="flex-1 bg-[#1C1C22] border border-white/15 text-white placeholder-[#9CA3AF] rounded-full px-4 py-2.5 text-sm focus:outline-none focus:border-[#FF073A]"
              />
              <button type="button" onClick={handleSend} disabled={!cmtText.trim() || isSending} aria-label="Send comment" title="Send comment" className="w-11 h-11 rounded-full bg-[#FF073A] flex items-center justify-center text-white disabled:opacity-50 transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/60">
                <SendIcon />
              </button>
            </div>
          </div>
        </div>
      </div>
    ) : null
  ) : (
    <AnimatePresence>
      {isOpen && (
        <div
          data-testid="comment-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Comments"
          className={`fixed inset-0 z-[210] flex items-end justify-center sm:px-4 ${isDarkPanel ? 'bg-black/55' : 'bg-black/45'}`}
          onClick={onClose}
        >
          <motion.div
            data-testid="comment-modal-sheet"
            ref={modalRef}
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onAnimationStart={() => setIsAnimating(true)}
            onAnimationComplete={() => setIsAnimating(false)}
            onClick={(e) => e.stopPropagation()}
            style={{
              height: isTyping || cmtText.length > 0 ? '70dvh' : '50dvh',
              minHeight: 320,
              maxHeight: '70dvh',
              willChange: isAnimating ? 'transform' : 'auto',
              transition: 'height 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className={`w-full sm:max-w-[540px] ${isTyping || cmtText.length > 0 ? 'h-[70dvh]' : 'h-[50dvh]'} min-h-[320px] max-h-[70dvh] z-[220] ${isDarkPanel ? 'bg-[var(--bg-elevated)]' : 'bg-[var(--bg-primary)]'} border-t border-[var(--border)] rounded-t-[20px] flex flex-col shadow-2xl overflow-hidden overscroll-contain relative`}
          >
            <div className={`w-full pt-2.5 pb-3 flex flex-col items-center border-b border-[var(--border)] bg-[var(--bg-secondary)] relative shrink-0`}>
              <div
                data-testid="comment-modal-handle"
                style={{ width: 36, height: 4 }}
                className="bg-white/20 rounded-full mb-2.5 cursor-pointer shrink-0"
                onClick={onClose}
              />
              <h3 className={`${isDarkPanel ? 'text-white' : 'text-[var(--text-primary)]'} font-bold text-base tracking-wide`}>Comments</h3>
              <p className={`${isDarkPanel ? 'text-white/60' : 'text-[var(--text-secondary)]'} text-[11px] mt-1 font-medium`}>{comments.length} comments</p>
            </div>
            
            <div ref={commentsListRef} onScroll={handleListScroll} className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
              {topLevelComments.length === 0 ? (
                <div className={`w-full h-full flex flex-col items-center justify-center ${isDarkPanel ? 'text-white/40' : 'text-[var(--text-secondary)]'} text-sm py-12`}>
                  <p>No comments yet. Be the first!</p>
                </div>
              ) : (
                <>
                  {visibleTopComments.map((cmt) => (
                    <div key={cmt.id} className="flex flex-col gap-2">
                      <div className="flex gap-3 group">
                        <div onClick={() => handleNavigateToProfile(cmt.userId)} className="w-9 h-9 rounded-full bg-[var(--primary)] flex items-center justify-center text-white font-bold text-xs shrink-0 cursor-pointer">
                          {cmt.user ? cmt.user.charAt(0).toUpperCase() : 'U'}
                        </div>
                        <div className="flex flex-col flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span onClick={() => handleNavigateToProfile(cmt.userId)} className={`${isDarkPanel ? 'text-white/60' : 'text-[var(--text-secondary)]'} text-xs font-semibold cursor-pointer`}>@{cmt.user}</span>
                            {cmt.is_pinned && <Pin size={10} className="text-[var(--primary)] fill-[var(--primary)]" />}
                          </div>
                          <span className={`${isDarkPanel ? 'text-white' : 'text-[var(--text-primary)]'} text-sm mt-0.5 whitespace-pre-wrap`}>{cmt.text}</span>
                          <div className="flex items-center gap-4 mt-1">
                            <span className={`text-[10px] ${isDarkPanel ? 'text-white/40 hover:text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'} cursor-pointer`} onClick={() => { setReplyTo(cmt); inputRef.current?.focus(); }}>Reply</span>
                            {isPostAuthor && (
                              <span className={`text-[10px] ${isDarkPanel ? 'text-white/40 hover:text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'} cursor-pointer`} onClick={() => handlePinToggle(cmt.id)}>{cmt.is_pinned ? 'Unpin' : 'Pin'}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      {/* Render Replies */}
                      <div className="pl-12 flex flex-col gap-3 mt-1">
                        {(repliesByParent.get(cmt.id) || []).map((reply) => (
                          <div key={reply.id} className="flex gap-3">
                            <div onClick={() => handleNavigateToProfile(reply.userId)} className="w-7 h-7 rounded-full bg-[var(--primary-light)] flex items-center justify-center text-white font-bold text-[10px] shrink-0 cursor-pointer">
                              {reply.user ? reply.user.charAt(0).toUpperCase() : 'U'}
                            </div>
                            <div className="flex flex-col flex-1 min-w-0">
                              <span onClick={() => handleNavigateToProfile(reply.userId)} className="text-[var(--text-secondary)] text-[10px] font-semibold cursor-pointer">@{reply.user}</span>
                              <span className="text-[var(--text-primary)] text-xs mt-0.5 whitespace-pre-wrap">{reply.text}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  {hasMoreComments && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        data-testid="comments-load-more"
                        onClick={() => setVisibleCount((n) => n + 20)}
                        className="min-h-[44px] px-4 rounded-full text-xs font-semibold border border-[var(--border)] text-[var(--text-primary)] bg-[var(--bg-secondary)]"
                      >
                        Load more comments ({topLevelComments.length - visibleCount} remaining)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Input Box */}
            <div className="w-full flex flex-col bg-[var(--bg-secondary)] border-t border-[var(--border)] shrink-0 pb-[env(safe-area-inset-bottom)]">
              {replyTo && (
                <div className="px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border)] flex justify-between items-center">
                  <span className="text-xs text-[var(--text-secondary)]">Replying to @{replyTo.user}</span>
                  <button onClick={() => setReplyTo(null)} className="text-xs text-[var(--text-primary)]">Cancel</button>
                </div>
              )}
              {commentError && (
                <div
                  role="alert"
                  className="mx-3 mt-2 rounded-lg border border-[#FF073A]/40 bg-[#FF073A]/10 px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  {commentError}
                </div>
              )}
              <div className="p-3 flex items-center gap-2">
                <input 
                  ref={inputRef} type="text" aria-label="Add a comment" placeholder="Add a comment..." value={cmtText}
                  onPointerDown={() => setIsTyping(true)}
                  onChange={(e) => { setIsTyping(true); setCmtText(e.target.value); }}
                  onKeyDown={handleKeyDown} disabled={isSending}
                  className="flex-1 bg-[var(--bg-primary)] border-[var(--border)] text-[var(--text-primary)] placeholder-[var(--text-muted)] border rounded-full px-4 py-2.5 text-sm focus:outline-none focus:border-[var(--primary)]"
                />
                <button type="button" onClick={handleSend} disabled={!cmtText.trim() || isSending} aria-label="Send comment" title="Send comment" className="w-11 h-11 rounded-full bg-[var(--primary)] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-50 transition-all hover:bg-[var(--primary-light)] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/60">
                  <SendIcon />
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (theatrePlacement && theatrePortalTarget) {
    return createPortal(modalContent, theatrePortalTarget);
  }
  return modalContent;
};
export default CommentModal;
import React, { useState, useContext, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { UserContext } from '../../context/UserContext';
import { SendIcon } from '../reels/ReelsIcons';
import { useNavigate } from 'react-router-dom';
import { Pin } from 'lucide-react';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';

export const CommentModal = ({ isOpen, onClose, postId, postCreatorId, dark = false }) => {
  const { user, postComments, addComment} = useContext(UserContext) || {};
  const [cmtText, setCmtText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [commentError, setCommentError] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const navigate = useNavigate();
  
  const modalRef = useRef(null);
  const commentsListRef = useRef(null);
  const inputRef = useRef(null);
  const comments = postId ? (postComments?.[postId] || []) : [];

  const handleEscapeClose = useCallback(() => {
    if (replyTo) setReplyTo(null);
    else onClose?.();
  }, [replyTo, onClose]);

  useModalFocusTrap(isOpen, modalRef, { onEscape: handleEscapeClose, initialFocusRef: inputRef });

  useEffect(() => {
    if (isOpen) {
      setCommentError('');
      setIsTyping(false);
    }
  }, [isOpen]);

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
    hidden: { y: '100%', opacity: 0, scale: 0.95 },
    visible: { y: 0, opacity: 1, scale: 1, transition: { type: 'spring', bounce: 0, duration: 0.4, damping: 25, mass: 1 } },
    exit: { y: '100%', opacity: 0, scale: 0.95, transition: { duration: 0.3, ease: 'easeInOut' } }
  };

  // Group comments into parents and children
  const topLevelComments = comments.filter(c => !c.parent_comment_id);
  const replies = comments.filter(c => c.parent_comment_id);
  const isPostAuthor = user?.id === postCreatorId;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          data-testid="comment-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Comments"
          className={`fixed inset-0 z-[210] flex items-end justify-center sm:px-4 ${dark ? 'bg-black/55' : 'bg-black/45'} backdrop-blur-sm`}
          onClick={onClose}
        >
          <motion.div 
            data-testid="comment-modal-sheet"
            ref={modalRef}
            variants={modalVariants} initial="hidden" animate="visible" exit="exit" onClick={(e) => e.stopPropagation()}
            style={{
              height: isTyping || cmtText.length > 0 ? '70dvh' : '50dvh',
              minHeight: 320,
              maxHeight: '70dvh',
            }}
            className={`w-full sm:max-w-[540px] ${isTyping || cmtText.length > 0 ? 'h-[70dvh]' : 'h-[50dvh]'} min-h-[320px] max-h-[70dvh] z-[220] ${dark ? 'bg-[var(--bg-elevated)]' : 'bg-[var(--bg-primary)]'} border-t border-[var(--border)] rounded-t-[20px] flex flex-col shadow-2xl overflow-hidden overscroll-contain relative`}
          >
            <div className={`w-full pt-2.5 pb-3 flex flex-col items-center border-b border-[var(--border)] bg-[var(--bg-secondary)] relative shrink-0`}>
              <div
                data-testid="comment-modal-handle"
                style={{ width: 36, height: 4 }}
                className="bg-white/20 rounded-full mb-2.5 cursor-pointer shrink-0"
                onClick={onClose}
              />
              <h3 className={`${dark ? 'text-white' : 'text-[var(--text-primary)]'} font-bold text-base tracking-wide`}>Comments</h3>
              <p className={`${dark ? 'text-white/60' : 'text-[var(--text-secondary)]'} text-[11px] mt-1 font-medium`}>{comments.length} comments</p>
            </div>
            
            <div ref={commentsListRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-5 scroll-smooth">
              {topLevelComments.length === 0 ? (
                <div className={`w-full h-full flex flex-col items-center justify-center ${dark ? 'text-white/40' : 'text-[var(--text-secondary)]'} text-sm py-12`}>
                  <p>No comments yet. Be the first!</p>
                </div>
              ) : (
                topLevelComments.map(cmt => (
                  <div key={cmt.id} className="flex flex-col gap-2">
                    <div className="flex gap-3 group">
                      <div onClick={() => handleNavigateToProfile(cmt.userId)} className="w-9 h-9 rounded-full bg-[var(--primary)] flex items-center justify-center text-white font-bold text-xs shrink-0 cursor-pointer">
                        {cmt.user ? cmt.user.charAt(0).toUpperCase() : 'U'}
                      </div>
                      <div className="flex flex-col flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span onClick={() => handleNavigateToProfile(cmt.userId)} className={`${dark ? 'text-white/60' : 'text-[var(--text-secondary)]'} text-xs font-semibold cursor-pointer`}>@{cmt.user}</span>
                          {cmt.is_pinned && <Pin size={10} className="text-[var(--primary)] fill-[var(--primary)]" />}
                        </div>
                        <span className={`${dark ? 'text-white' : 'text-[var(--text-primary)]'} text-sm mt-0.5 whitespace-pre-wrap`}>{cmt.text}</span>
                        <div className="flex items-center gap-4 mt-1">
                          <span className={`text-[10px] ${dark ? 'text-white/40 hover:text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'} cursor-pointer`} onClick={() => { setReplyTo(cmt); inputRef.current?.focus(); }}>Reply</span>
                          {isPostAuthor && (
                            <span className={`text-[10px] ${dark ? 'text-white/40 hover:text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'} cursor-pointer`} onClick={() => handlePinToggle(cmt.id)}>{cmt.is_pinned ? 'Unpin' : 'Pin'}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {/* Render Replies */}
                    <div className="pl-12 flex flex-col gap-3 mt-1">
                      {replies.filter(r => r.parent_comment_id === cmt.id).map(reply => (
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
                ))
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
};
export default CommentModal;
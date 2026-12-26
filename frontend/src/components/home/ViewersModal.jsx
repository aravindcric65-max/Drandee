import React, { useEffect, useState, useContext, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { UserContext } from '../../context/UserContext';
import { X, Eye } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getRank } from '../../utils/rankSystem';
import { getBadge } from '../../utils/badgeSystem';
import DefaultAvatar from '../DefaultAvatar';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';

export const ViewersModal = ({ isOpen, onClose, postId, dark = false, isOwner = false, viewCount = 0 }) => {
  const [viewers, setViewers] = useState([]);
  const [loading, setLoading] = useState(false);
  const { followUser, unfollowUser, user: currentUser } = useContext(UserContext) || {};
  const navigate = useNavigate();
  const modalRef = useRef(null);

  useModalFocusTrap(isOpen, modalRef, { onEscape: onClose });

  useEffect(() => {
    // Only call the viewers list API when the current user owns the post.
    // Non-owners must never trigger a 403 — we simply don't make the request.
    if (!isOpen || !postId || !isOwner) {
      setViewers([]);
      return;
    }

    let cancelled = false;

    const fetchViewers = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/engagement/viewers/${postId}?limit=20`);
        if (cancelled) return;
        if (!res.ok) {
          setViewers([]);
          return;
        }
        const data = await res.json();
        if (!cancelled && data.success) {
          setViewers(data.data?.viewers || []);
        }
      } catch (err) {
        if (!cancelled) setViewers([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchViewers();
    return () => { cancelled = true; };
  }, [isOpen, postId, isOwner]);

  const fmt = (n) => {
    if (!n) return '0';
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  };

  const handleFollowToggle = async (e, targetUserId, isFollowing) => {
    e.stopPropagation();
    try {
      if (isFollowing) {
        await unfollowUser(targetUserId);
      } else {
        await followUser(targetUserId);
      }
      // Optimistic update
      setViewers(prev => prev.map(v => 
        v.id === targetUserId ? { ...v, isFollowing: !isFollowing } : v
      ));
    } catch (error) {
      // follow toggle failure is non-fatal
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <React.Fragment>
          {/* Backdrop */}
          <motion.div
            data-testid="viewers-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[210] bg-black/60 backdrop-blur-sm"
          />

          {/* Half-screen Sheet */}
          <motion.div
            data-testid="viewers-modal-sheet"
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label="Viewers"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
            className="fixed inset-x-0 bottom-0 z-[220] h-[60vh] rounded-t-3xl bg-[var(--bg-elevated,var(--bg-primary))] border-t border-[var(--border)] flex flex-col shadow-2xl overscroll-contain pb-[env(safe-area-inset-bottom)]"
          >
            {/* Handle Bar */}
            <div className="w-full flex justify-center pt-3 pb-1" onPointerDown={(e) => e.preventDefault()} onClick={onClose} style={{ touchAction: 'none' }}>
              <div className="w-12 h-1.5 rounded-full bg-[var(--border)]" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <Eye size={18} className="text-[var(--primary)]" />
                <h3 className="text-lg font-bold text-[var(--text-primary)]">
                  Views{isOwner ? '' : ` · ${fmt(viewCount)}`}
                </h3>
              </div>
              <button 
                type="button"
                aria-label="Close viewers"
                onClick={onClose}
                className="w-11 h-11 flex items-center justify-center rounded-full bg-[var(--bg-primary)] text-[var(--text-muted)] hover:bg-[var(--border-light)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/60"
              >
                <X size={18} />
              </button>
            </div>

            {/* Viewers List */}
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
              {!isOwner ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
                  <Eye size={40} className="opacity-20" />
                  <p className="text-sm font-medium">{fmt(viewCount)} {viewCount === 1 ? 'view' : 'views'}</p>
                  <p className="text-xs opacity-60">Viewer details are only visible to the creator.</p>
                </div>
              ) : loading ? (
                <div className="flex flex-col gap-4">
                  {[1, 2, 3, 4].map(i => (
                    <div key={i} className="flex items-center gap-3 animate-pulse">
                      <div className="w-10 h-10 rounded-full bg-[var(--border)]" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-24 bg-[var(--border)] rounded" />
                        <div className="h-2 w-16 bg-[var(--border-light)] rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : viewers.length > 0 ? (
                <div className="flex flex-col gap-4">
                  {viewers.map((viewer) => {
                    const isSelf = currentUser?.id === viewer.id;
                    const rank = getRank(viewer.totalRespects || 0);
                    const rankTitle = typeof rank === 'object' ? rank.title : rank;
                    const badge = getBadge(viewer.totalRespects || 0);

                    return (
                      <div 
                        key={viewer.id} 
                        className="flex items-center justify-between p-2 rounded-xl hover:bg-[var(--border-light)] transition-colors cursor-pointer"
                        onClick={() => {
                          onClose();
                          navigate(`/profile/${viewer.id}`);
                        }}
                      >
                        <div className="flex items-center gap-3">
                          <DefaultAvatar
                            size={44}
                            src={viewer.avatarUrl}
                            creatorName={viewer.displayName || viewer.username}
                            className="flex-shrink-0"
                          />
                          <div className="flex flex-col">
                            <span className="text-sm font-semibold text-[var(--text-primary)]">
                              {viewer.displayName || viewer.username}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              {rankTitle && (
                                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--border-light)] text-[var(--accent-gold,#F59E0B)]">
                                  {rankTitle}
                                </span>
                              )}
                              {badge && (
                                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--primary)]/20 text-[var(--primary)]">
                                  {badge}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {!isSelf && (
                          <button
                            type="button"
                            onClick={(e) => handleFollowToggle(e, viewer.id, viewer.isFollowing)}
                            className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/40 ${
                              viewer.isFollowing 
                                ? 'bg-[#1C1C22] text-[#9CA3AF] border border-[#2E2E38] hover:bg-[#121215] active:bg-[#121215]'
                                : 'bg-[#FF073A] text-white border border-transparent hover:bg-[#991B1B] active:bg-[#991B1B]'
                            }`}
                          >
                            {viewer.isFollowing ? 'Following' : 'Follow'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-[var(--text-muted)]">
                  <Eye size={40} className="mb-3 opacity-20" />
                  <p className="text-sm">No views yet</p>
                </div>
              )}
            </div>
          </motion.div>
        </React.Fragment>
      )}
    </AnimatePresence>
  );
};

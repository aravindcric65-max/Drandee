import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { WAIcon, IGIcon, XIcon, TGIcon, LinkIcon, CheckCircleIcon } from '../reels/ReelsIcons';
import { postUrl } from '../../config/seo';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import { useTheatrePanelPlacement } from '../theatre/TheatrePanelHost';

export const ShareModal = ({
  isOpen,
  onClose,
  postId,
  post = null,
  onShareComplete,
  dark = false,
  theatrePlacement = false,
  portalTarget = null,
  isRotated = false,
  reducedMotion = false,
}) => {
  const [copied, setCopied] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const modalRef = useRef(null);
  const firstButtonRef = useRef(null);
  const { targetEl: theatrePortalTarget, isSidePanel } = useTheatrePanelPlacement({
    enabled: theatrePlacement,
    isOpen,
    portalTarget,
    isRotated,
  });

  useModalFocusTrap(isOpen, modalRef, { onEscape: onClose, initialFocusRef: firstButtonRef });

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const deepLink = useMemo(() => {
    return postUrl(postId);
  }, [postId]);

  const shareText = useMemo(() => {
    return "Check out this post on Drandee!";
  }, []);

  const handleShare = useCallback(async (platform) => {
    if (isSharing) return;
    
    setIsSharing(true);
    
    try {
      if (platform === "whatsapp") {
        window.open(`https://wa.me/?text=${encodeURIComponent(shareText + " " + deepLink)}`, "_blank", "noopener,noreferrer");
      } else if (platform === "instagram") {
        try {
          await navigator.clipboard?.writeText(deepLink);
        } catch (_) {}
        window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer");
      } else if (platform === "telegram") {
        window.open(`https://t.me/share/url?url=${encodeURIComponent(deepLink)}&text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
      } else if (platform === "twitter") {
        window.open(`https://twitter.com/intent/tweet?url=${encodeURIComponent(deepLink)}&text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
      } else if (platform === "copy") {
        try {
          await navigator.clipboard.writeText(deepLink);
          onShareComplete?.();
          setCopied(true);
          setTimeout(() => {
            setCopied(false);
            onClose();
          }, 1500);
          return;
        } catch (err) {
          console.error("Failed to copy", err);
        }
      }
      onShareComplete?.();
      onClose();
    } catch (error) {
      console.error("Share error:", error);
    } finally {
      setIsSharing(false);
    }
  }, [deepLink, shareText, isSharing, onClose, onShareComplete]);

  const handleKeyDown = useCallback((e, action) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      action();
    }
  }, []);

  const quoteText = useMemo(() => {
    const raw = post?.text_body || post?.textBody || post?.content?.text || '';
    return typeof raw === 'string' && raw.trim() ? raw.trim() : '';
  }, [post]);

  const quoteAuthor = post?.creator?.displayName || post?.creatorName || (post?.creator?.username ? `@${post.creator.username}` : '');

  const handleNativeShare = useCallback(async () => {
    if (typeof navigator?.share !== 'function') return;
    try {
      await navigator.share({
        title: quoteAuthor ? `${quoteAuthor} on Drandee` : 'Drandee',
        text: quoteText || shareText,
        url: deepLink,
      });
      onShareComplete?.();
      onClose?.();
    } catch (_) {}
  }, [deepLink, onClose, onShareComplete, quoteAuthor, quoteText, shareText]);

  const platforms = useMemo(() => [
    { id: 'whatsapp', name: 'WhatsApp', icon: <WAIcon />, color: 'hover:bg-[#25D366]/10 text-[#25D366]', badgeBg: 'bg-[#25D366]/10 border-[#25D366]/30' },
    { id: 'instagram', name: 'Instagram', icon: <IGIcon />, color: 'hover:bg-[#E4405F]/10 text-[#E4405F]', badgeBg: 'bg-[#E4405F]/10 border-[#E4405F]/30' },
    { id: 'twitter', name: 'X', icon: <XIcon />, color: 'hover:bg-[var(--border-light)] text-[var(--text-primary)]', badgeBg: 'bg-[var(--bg-primary)] border-[var(--border)] text-[var(--text-primary)]' },
    { id: 'telegram', name: 'Telegram', icon: <TGIcon />, color: 'hover:bg-[#26A5E4]/10 text-[#26A5E4]', badgeBg: 'bg-[#26A5E4]/10 border-[#26A5E4]/30' },
  ], []);

  const modalVariants = {
    hidden: {
      y: '100%',
      opacity: 0,
      scale: 0.95
    },
    visible: {
      y: 0,
      opacity: 1,
      scale: 1,
      transition: {
        type: "spring",
        bounce: 0,
        duration: 0.4,
        damping: 25,
        mass: 1
      }
    },
    exit: {
      y: '100%',
      opacity: 0,
      scale: 0.95,
      transition: {
        duration: 0.3,
        ease: "easeInOut"
      }
    }
  };

  const shareContent = theatrePlacement ? (
    isOpen ? (
      <div
        data-testid="share-modal-overlay"
        data-theatre-placement={isSidePanel ? 'side-panel' : 'bottom-sheet'}
        className={`theatre-panel-backdrop ${isSidePanel ? 'theatre-panel-backdrop--side' : 'theatre-panel-backdrop--sheet'}`}
        onClick={(e) => {
          e.stopPropagation();
          onClose?.();
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
      >
        <div
          ref={modalRef}
          data-testid="share-modal-sheet"
          onClick={(e) => e.stopPropagation()}
          className={`${isSidePanel ? 'theatre-side-panel' : 'theatre-bottom-sheet-panel'}${reducedMotion ? ' theatre-panel--reduced' : ''} pb-6 pt-3 relative`}
        >
          {!isSidePanel && (
            <div
              className="w-12 h-1.5 bg-white/20 rounded-full mx-auto mb-3 mt-1 cursor-pointer"
              onClick={onClose}
              aria-label="Close modal"
              role="button"
              tabIndex={0}
            />
          )}

          <div className="px-4 pb-3 border-b border-white/10 mb-3 relative flex items-center justify-center">
            <h3 id="share-modal-title" className="text-white font-bold text-center text-base">
              Share to
            </h3>
            <button
              type="button"
              data-testid="theatre-share-panel-close-btn"
              aria-label="Close share"
              className="theatre-panel-close-btn"
              style={{ top: -2 }}
              onClick={onClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain">
            <div className="grid grid-cols-4 gap-2 px-4" role="list" aria-label="Share platforms">
              {platforms.map((p, index) => (
                <button
                  key={p.id}
                  type="button"
                  ref={index === 0 ? firstButtonRef : null}
                  onClick={() => handleShare(p.id)}
                  onKeyDown={(e) => handleKeyDown(e, () => handleShare(p.id))}
                  className={`min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-2 p-2 rounded-2xl transition-all focus:outline-none focus:ring-2 focus:ring-[#FF073A]/40 ${p.color} ${isSharing ? 'opacity-50 cursor-not-allowed' : ''}`}
                  role="listitem"
                  aria-label={`Share to ${p.name}`}
                  disabled={isSharing}
                >
                  <div className={`w-11 h-11 rounded-full border flex items-center justify-center ${p.badgeBg}`}>
                    {p.icon}
                  </div>
                  <span className="text-[11px] font-medium text-[#9CA3AF] text-center">
                    {p.name}
                  </span>
                </button>
              ))}
            </div>

            <div className="px-4 pt-3">
              <button
                type="button"
                onClick={() => handleShare('copy')}
                disabled={isSharing}
                aria-label="Copy link"
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1C1C22] border border-white/10 flex items-center gap-3 text-left"
              >
                <span className="text-[#9CA3AF] flex-shrink-0">
                  {copied ? <CheckCircleIcon /> : <LinkIcon />}
                </span>
                <span className="flex-1 text-[13px] text-[#9CA3AF] truncate">{deepLink}</span>
                <span className={`text-[13px] font-semibold flex-shrink-0 ${copied ? 'text-white' : 'text-[#FF073A]'}`}>
                  {copied ? 'Copied!' : 'Copy link'}
                </span>
              </button>
            </div>
          </div>

          <div className="px-4 pt-3 mt-3 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              onKeyDown={(e) => handleKeyDown(e, onClose)}
              className="w-full min-h-[44px] py-2.5 rounded-full bg-[#1C1C22] border border-white/10 text-white font-semibold text-[13px]"
              aria-label="Cancel share"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    ) : null
  ) : (
    <AnimatePresence>
      {isOpen && (
        <div 
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-md"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-modal-title"
        >
          <motion.div 
            ref={modalRef}
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[340px] bg-[var(--bg-elevated,var(--bg-primary))] border-t sm:border border-[var(--border)] rounded-t-[28px] sm:rounded-2xl pb-6 sm:pb-4 pt-3 sm:pt-4 overflow-hidden shadow-2xl"
          >
            {/* Mobile Drag Handle */}
            <div 
              className="w-12 h-1.5 bg-[var(--border)] rounded-full mx-auto mb-4 sm:hidden mt-2 cursor-pointer transition-colors"
              onClick={onClose}
              aria-label="Close modal"
              role="button"
              tabIndex={0}
            />
            
            {/* Header */}
            <div className="px-4 sm:px-5 pb-2 sm:pb-3 border-b border-[var(--border)] mb-3 sm:mb-4">
              <h3 
                id="share-modal-title"
                className="text-[var(--text-primary)] font-bold text-center text-base"
              >
                Share to
              </h3>
            </div>

            {quoteText && (
              <div
                className="mx-4 sm:mx-5 mb-3 p-3.5 rounded-2xl bg-[#121215] border border-white/10 text-left"
                data-testid="share-quote-card"
              >
                <span
                  aria-hidden="true"
                  className="block text-[26px] leading-none font-bold mb-1"
                  style={{ color: '#FF073A' }}
                >
                  “
                </span>
                <p className="text-[13.5px] leading-relaxed text-white line-clamp-4 m-0">
                  {quoteText}
                </p>
                {quoteAuthor && (
                  <span className="block mt-2 text-[11px] font-semibold text-[#9CA3AF]">
                    — {quoteAuthor}
                  </span>
                )}
              </div>
            )}
            
            {/* Platforms Grid */}
            <div className="grid grid-cols-4 gap-2 sm:gap-2.5 px-4 sm:px-5" role="list" aria-label="Share platforms">
              {platforms.map((p, index) => (
                <button
                  key={p.id}
                  type="button"
                  ref={index === 0 ? firstButtonRef : null}
                  onClick={() => handleShare(p.id)}
                  onKeyDown={(e) => handleKeyDown(e, () => handleShare(p.id))}
                  className={`min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-2 p-2 sm:p-2.5 rounded-2xl transition-all focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/30 ${p.color} ${isSharing ? 'opacity-50 cursor-not-allowed' : ''}`}
                  role="listitem"
                  aria-label={`Share to ${p.name}`}
                  disabled={isSharing}
                >
                  <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center ${p.badgeBg}`}>
                    {p.icon}
                  </div>
                  <span className="text-[11px] font-medium text-[var(--text-secondary)] text-center">
                    {p.name}
                  </span>
                </button>
              ))}
            </div>

            {/* Copy link + Native share */}
            <div className="px-4 sm:px-5 pt-3 space-y-2">
              {typeof navigator?.share === 'function' && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FF073A] text-white font-semibold text-[13px] flex items-center justify-center"
                >
                  Share via device
                </button>
              )}
              <button
                type="button"
                onClick={() => handleShare('copy')}
                disabled={isSharing}
                aria-label="Copy link"
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] flex items-center gap-3 text-left hover:bg-[var(--border-light)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/30"
              >
                <span className="text-[var(--text-muted)] flex-shrink-0">
                  {copied ? <CheckCircleIcon /> : <LinkIcon />}
                </span>
                <span className="flex-1 text-[13px] text-[var(--text-muted)] truncate">{deepLink}</span>
                <span className={`text-[13px] font-semibold flex-shrink-0 ${copied ? 'text-[#1D9E75]' : 'text-[var(--primary)]'}`}>
                  {copied ? 'Copied!' : 'Copy link'}
                </span>
              </button>
            </div>
            
            {/* Cancel Button */}
            <div className="px-4 sm:px-5 pt-3 mt-3 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={onClose}
                onKeyDown={(e) => handleKeyDown(e, onClose)}
                className="w-full min-h-[44px] py-2.5 sm:py-3 rounded-full bg-[var(--bg-primary)] border border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--border-light)] hover:text-[var(--text-primary)] font-semibold text-[13px] sm:text-[14px] transition-all focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/30"
                aria-label="Cancel share"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (theatrePlacement && theatrePortalTarget) {
    return createPortal(shareContent, theatrePortalTarget);
  }
  return shareContent;
};

export default ShareModal;
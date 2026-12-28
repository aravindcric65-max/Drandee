import React, { useState, useContext, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { UserContext } from '../../context/UserContext';
import { BookmarkSolidIcon, BookmarkSmIcon, ChevSmIcon } from '../reels/ReelsIcons';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import { useTheatrePanelPlacement } from '../theatre/TheatrePanelHost';

const modalVariants = {
  hidden: { y: '100%', opacity: 0 },
  visible: { y: 0, opacity: 1, transition: { type: 'spring', damping: 25, stiffness: 200 } },
  exit: { y: '100%', opacity: 0, transition: { duration: 0.2 } }
};

export const SaveModal = ({
  isOpen,
  onClose,
  postId,
  theatrePlacement = false,
  portalTarget = null,
  isRotated = false,
  reducedMotion = false,
}) => {
  const { savePost } = useContext(UserContext) || {};
  const [collectionName, setCollectionName] = useState('');
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const modalRef = useRef(null);
  const inputRef = useRef(null);
  const { targetEl: theatrePortalTarget, isSidePanel } = useTheatrePanelPlacement({
    enabled: theatrePlacement,
    isOpen,
    portalTarget,
    isRotated,
  });

  useEffect(() => {
    if (isOpen) {
      setCollectionName('');
      setSaveError('');
      setIsSaving(false);
    }
  }, [isOpen]);

  useModalFocusTrap(isOpen, modalRef, { onEscape: onClose, initialFocusRef: inputRef });

  const handleConfirmSave = async (quickName) => {
    if (!postId || isSaving) return;
    setSaveError('');
    setIsSaving(true);
    const colName = (quickName || collectionName.trim() || 'Saved').slice(0, 100);
    try {
      const result = savePost ? await savePost(postId, colName, false) : { success: true };
      if (result && result.success === false) {
        setSaveError(result.error || 'Could not save post. Please try again.');
        return;
      }
      onClose();
    } catch (err) {
      setSaveError(err?.message || 'Could not save post. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const content = (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Save post"
          className={
            theatrePlacement
              ? `theatre-panel-backdrop ${isSidePanel ? 'theatre-panel-backdrop--side' : 'theatre-panel-backdrop--sheet'}`
              : 'fixed inset-0 z-[200] flex items-end sm:items-center justify-center sm:p-4 bg-black/20'
          }
          onClick={onClose}
        >
          <motion.div 
            ref={modalRef}
            variants={theatrePlacement ? undefined : modalVariants}
            initial={theatrePlacement ? false : 'hidden'}
            animate={theatrePlacement ? undefined : 'visible'}
            exit={theatrePlacement ? undefined : 'exit'}
            onClick={(e) => e.stopPropagation()}
            className={
              theatrePlacement
                ? `${isSidePanel ? 'theatre-side-panel' : 'theatre-bottom-sheet-panel'}${reducedMotion ? ' theatre-panel--reduced' : ''} relative`
                : 'w-full sm:max-w-[420px] bg-[var(--bg-elevated,var(--bg-primary))] border-t sm:border border-[var(--border)] rounded-t-[28px] sm:rounded-2xl flex flex-col shadow-2xl overflow-hidden relative'
            }
          >
            <div className="w-full pt-4 pb-3 flex flex-col items-center border-b border-[var(--border)] relative shrink-0 bg-[var(--bg-secondary)]">
              <div className="w-10 h-1.5 bg-[var(--border)] rounded-full mb-3 sm:hidden cursor-pointer" onClick={onClose} />
              <h3 className="text-[var(--text-primary)] font-bold text-base tracking-wide">Save post</h3>
              {theatrePlacement && (
                <button
                  type="button"
                  aria-label="Close save"
                  className="theatre-panel-close-btn"
                  onClick={onClose}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </div>
            
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-6 flex flex-col gap-5">
              {saveError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FF073A]/40 bg-[#FF073A]/10 px-3 py-2.5 text-[13px] font-medium text-[var(--text-primary)]"
                >
                  {saveError}
                </div>
              )}
              <button 
                type="button" 
                disabled={isSaving}
                className="w-full min-h-[44px] flex items-center justify-between bg-[var(--bg-primary)] hover:bg-[var(--border-light)] border border-[var(--border)] p-4 rounded-[16px] transition-colors disabled:opacity-50"
                onClick={() => handleConfirmSave("Saved")}
              >
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-full bg-[var(--primary)]/20 flex items-center justify-center text-[var(--primary)]">
                    <BookmarkSolidIcon />
                  </div>
                  <div className="text-left">
                    <div className="text-[var(--text-primary)] font-bold text-[15px]">Save to general</div>
                    <div className="text-[var(--text-secondary)] text-[12px] font-medium">Added to your Saved list</div>
                  </div>
                </div>
                <div className="text-[var(--text-muted)]"><ChevSmIcon /></div>
              </button>

              <div className="flex items-center gap-3 opacity-60">
                <div className="h-[1px] flex-1 bg-[var(--border)]" />
                <span className="text-[12px] font-semibold tracking-wide uppercase text-[var(--text-muted)]">or name your collection</span>
                <div className="h-[1px] flex-1 bg-[var(--border)]" />
              </div>

              <div className="flex flex-col gap-2">
                <input 
                  ref={inputRef}
                  type="text" 
                  aria-label="Collection name"
                  placeholder="e.g. Travel inspo, Cooking ideas..." 
                  value={collectionName} 
                  onChange={(e) => setCollectionName(e.target.value)} 
                  onKeyDown={(e) => e.key === "Enter" && collectionName.trim() && handleConfirmSave()}
                  className="w-full bg-[var(--bg-primary)] border border-[var(--border)] rounded-[12px] p-4 text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--primary)] transition-colors"
                />
                {collectionName.trim() && (
                  <div className="flex items-center gap-1.5 px-1 mt-1 text-[12px] text-[var(--text-muted)] font-medium">
                    <BookmarkSmIcon />
                    <span>Will save to <b className="text-[var(--text-link,var(--primary))]">"{collectionName.trim()}"</b></span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3 mt-2">
                <button 
                  type="button" 
                  className="w-full bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white rounded-[14px] p-4 text-[15px] font-bold disabled:opacity-40 transition-colors"
                  onClick={() => handleConfirmSave()} 
                  disabled={!collectionName.trim()}
                >
                  Save to "{collectionName.trim() || "collection"}"
                </button>
                <button 
                  type="button" 
                  className="w-full bg-[var(--bg-primary)] border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--border-light)] rounded-[14px] p-4 text-[15px] font-bold transition-colors"
                  onClick={onClose}
                >
                  Cancel
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (theatrePlacement && theatrePortalTarget) {
    return createPortal(content, theatrePortalTarget);
  }
  return content;
};

export default SaveModal;

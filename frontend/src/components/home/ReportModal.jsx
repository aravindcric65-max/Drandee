import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldAlert, X } from 'lucide-react';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import { resolveActivePortalTarget } from '../theatre/TheatrePanelHost';

export const ReportModal = ({
  isOpen,
  onClose,
  onSubmitted,
  postId,
  dark = false,
  portalTarget = null,
}) => {
  const [selectedReason, setSelectedReason] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const modalRef = useRef(null);
  const firstButtonRef = useRef(null);

  const REPORT_REASONS = useMemo(() => [
    { id: 'spam', label: 'Spam or misleading', desc: 'Irrelevant, unwanted, or commercial spam.' },
    { id: 'harassment', label: 'Harassment or bullying', desc: 'Targeted abuse or severe intimidation.' },
    { id: 'hate', label: 'Hate speech', desc: 'Slurs, racism, or attacks on protected groups.' },
    { id: 'violence', label: 'Violence or danger', desc: 'Graphic harm, self-injury, or dangerous acts.' },
    { id: 'sexual', label: 'Sexual content', desc: 'Nudity or inappropriate adult material.' },
    { id: 'false', label: 'False information', desc: 'Harmful misinformation or fake news.' }
  ], []);

  // Memoize handleCancel to fix dependency warning
  const handleCancel = useCallback(() => {
    setSelectedReason(null);
    onClose();
  }, [onClose]);

  useModalFocusTrap(isOpen, modalRef, { onEscape: handleCancel, initialFocusRef: firstButtonRef });

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const handleSubmit = useCallback(async () => {
    if (!selectedReason || !postId) return;
    
    setIsSubmitting(true);
    
    try {
      await fetch(`/api/reports/post/${postId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          reason: selectedReason,
          category: selectedReason,
          description: REPORT_REASONS.find(r => r.id === selectedReason)?.label
        })
      });
      onSubmitted?.(postId);
    } catch (err) {
      console.error("Report API failed", err);
    } finally {
      setIsSubmitting(false);
      setSelectedReason(null);
      onClose();
    }
  }, [selectedReason, postId, REPORT_REASONS, onSubmitted, onClose]);

  const handleKeyDown = useCallback((e, action) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      action();
    }
  }, []);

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

  const content = (
    <AnimatePresence>
      {isOpen && (
        <div 
          data-testid="report-modal-overlay"
          className="fixed inset-0 z-[210] flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-md"
          onClick={handleCancel}
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-modal-title"
        >
          <motion.div 
            data-testid="report-modal-sheet"
            ref={modalRef}
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="relative z-[220] w-full sm:max-w-md bg-[var(--bg-elevated,var(--bg-primary))] border-t sm:border border-[var(--border)] rounded-t-[32px] sm:rounded-[28px] pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-2 sm:pt-0 overflow-hidden overscroll-contain shadow-2xl flex flex-col max-h-[90dvh]"
          >
            {/* Mobile Drag Handle */}
            <div 
              className="w-12 h-1.5 bg-[var(--border)] rounded-full mx-auto mb-4 sm:hidden mt-2 cursor-pointer transition-colors"
              onClick={handleCancel}
              aria-label="Close modal"
              role="button"
              tabIndex={0}
            />
            
            {/* Header */}
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[var(--border)] sm:mt-2">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[var(--primary)]/10 flex items-center justify-center text-[var(--primary)]">
                  <ShieldAlert size={16} strokeWidth={2} />
                </div>
                <h2 
                  id="report-modal-title"
                  className="text-[var(--text-primary)] text-base sm:text-lg font-bold tracking-tight"
                >
                  Report content
                </h2>
              </div>
              <button 
                type="button"
                onClick={handleCancel}
                className="w-11 h-11 flex items-center justify-center rounded-full bg-[var(--bg-primary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--border-light)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/60"
                aria-label="Close modal"
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>
            
            {/* Scrollable Reasons List */}
            <div 
              className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 hide-scrollbar"
              style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.2) transparent' }}
              role="radiogroup"
              aria-label="Report reasons"
            >
              <p className="text-[var(--text-muted)] text-sm mb-4 px-2 font-medium">
                Please select the reason that best applies. Your report is kept strictly anonymous.
              </p>
              
              <div className="flex flex-col gap-1.5">
                {REPORT_REASONS.map((reason, index) => {
                  const isSelected = selectedReason === reason.id;
                  
                  return (
                    <button
                      key={reason.id}
                      ref={index === 0 ? firstButtonRef : null}
                      onClick={() => setSelectedReason(reason.id)}
                      onKeyDown={(e) => handleKeyDown(e, () => setSelectedReason(reason.id))}
                      className={`w-full flex items-start gap-4 p-4 rounded-2xl border transition-all text-left group focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/30 ${
                        isSelected 
                          ? 'bg-[var(--primary)]/10 border-[var(--primary)]/40' 
                          : 'bg-[var(--bg-primary)] border-[var(--border)] hover:bg-[var(--border-light)]'
                      }`}
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={reason.label}
                    >
                      {/* Custom Radio Circle */}
                      <div className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                        isSelected ? 'border-[var(--primary)]' : 'border-[var(--border)] group-hover:border-[var(--text-muted)]'
                      }`}>
                        {isSelected && (
                          <div className="w-2.5 h-2.5 rounded-full bg-[var(--primary)]" />
                        )}
                      </div>
                      
                      <div className="flex flex-col flex-1">
                        <span className={`font-semibold text-[14px] sm:text-[15px] mb-0.5 ${
                          isSelected ? 'text-[var(--primary)]' : 'text-[var(--text-primary)]'
                        }`}>
                          {reason.label}
                        </span>
                        <span className="text-[var(--text-muted)] text-[12px] sm:text-[13px] leading-snug">
                          {reason.desc}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-5 sm:px-6 py-4 sm:py-5 border-t border-[var(--border)] bg-[var(--bg-secondary)] flex gap-3 sm:justify-end">
              <button 
                type="button"
                onClick={handleCancel}
                onKeyDown={(e) => handleKeyDown(e, handleCancel)}
                className="flex-1 sm:flex-none px-5 sm:px-6 py-2.5 sm:py-3 rounded-full bg-[var(--bg-primary)] border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--border-light)] text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/60 min-h-[44px]"
              >
                Cancel
              </button>
              <button 
                type="button"
                onClick={handleSubmit}
                onKeyDown={(e) => handleKeyDown(e, handleSubmit)}
                disabled={!selectedReason || isSubmitting}
                className={`flex-1 sm:flex-none px-6 sm:px-8 py-2.5 sm:py-3 rounded-full text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF073A]/60 min-h-[44px] ${
                  selectedReason && !isSubmitting
                    ? 'bg-[var(--primary)] text-white hover:bg-[var(--primary-dark)] active:scale-95 shadow-[var(--glow-subtle)]' 
                    : 'bg-[var(--bg-primary)] border border-[var(--border)] text-[var(--text-muted)] cursor-not-allowed'
                }`}
                aria-label="Submit report"
              >
                {isSubmitting ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Submitting...
                  </span>
                ) : (
                  'Submit Report'
                )}
              </button>
            </div>
            
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  const activeTarget = portalTarget ? resolveActivePortalTarget(portalTarget) : null;
  if (activeTarget) {
    return createPortal(content, activeTarget);
  }
  return content;
};

export default ReportModal;
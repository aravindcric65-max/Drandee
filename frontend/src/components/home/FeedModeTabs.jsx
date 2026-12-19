import React, { useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';

const FeedModeTabs = ({ mode, setMode }) => {
  const tabs = useMemo(() => [
    { id: 'for_you', label: 'For You' },
    { id: 'following', label: 'Following' },
    { id: 'local', label: 'Local' }
  ], []);

  const handleTabChange = useCallback((tabId) => {
    if (setMode) {
      setMode(tabId);
    }
  }, [setMode]);

  const handleKeyDown = useCallback((e, tabId) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleTabChange(tabId);
    }
  }, [handleTabChange]);

  return (
    <nav 
      className="px-3 sm:px-4 md:px-5" 
      aria-label="Feed navigation"
      role="navigation"
    >
      <div 
        className="grid grid-cols-3 min-h-[48px] items-stretch gap-1 border-t border-[var(--border)] pt-1"
        role="tablist"
        aria-label="Feed tabs"
      >
        {tabs.map((tab) => {
          const isSelected = mode === tab.id;
          
          return (
            <button
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, tab.id)}
              className={`relative flex min-w-0 items-center justify-center whitespace-nowrap min-h-[44px] rounded-t-lg px-2 sm:px-3 pb-2 pt-1.5 text-[12px] sm:text-[13px] md:text-[14px] tracking-[-0.01em] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-inset ${
                isSelected
                  ? 'text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-secondary)] font-medium hover:text-[var(--text-primary)]'
              }`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`feed-panel-${tab.id}`}
              id={`feed-tab-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
            >
              <span className="truncate">{tab.label}</span>
              
              {/* Active Indicator */}
              {isSelected && (
                <motion.span 
                  layoutId="activeFeedTab"
                  className="absolute bottom-0 inset-x-4 sm:inset-x-6 h-[2.5px] sm:h-[3px] rounded-t-full bg-[var(--primary-btn,var(--primary))]"
                  aria-hidden="true"
                  transition={{ type: "spring", stiffness: 400, damping: 30 }}
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default FeedModeTabs;
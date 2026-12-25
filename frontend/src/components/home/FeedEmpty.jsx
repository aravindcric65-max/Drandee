import React, { useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Compass, Users, MapPin, Sparkles } from 'lucide-react';

export const FeedEmpty = ({ mode = 'for_you', emptyReason = null, onExplore, onRequestLocation }) => {
  const navigate = useNavigate();
  const isNoLocation = mode === 'local' && emptyReason === 'no_location';
  const content = useMemo(() => ({
    for_you: {
      icon: <Compass className="w-10 h-10 sm:w-12 sm:h-12 text-[var(--primary)]" strokeWidth={1.5} />,
      title: "Your feed is quiet.",
      text: "Discover creators or share your first post to build your rank.",
      btn: "Discover Creators",
      bgGradient: "from-[var(--primary)]/20 to-[var(--primary)]/5"
    },
    following: {
      icon: <Users className="w-10 h-10 sm:w-12 sm:h-12 text-[var(--primary)]" strokeWidth={1.5} />,
      title: "You're not following anyone yet.",
      text: "Discover creators and follow the people you want to see here.",
      btn: "Discover Creators",
      bgGradient: "from-[var(--primary)]/20 to-[var(--primary)]/5"
    },
    local: isNoLocation ? {
      icon: <MapPin className="w-10 h-10 sm:w-12 sm:h-12 text-[var(--primary)]" strokeWidth={1.5} />,
      title: "Add your location first.",
      text: "Share your approximate city once to discover nearby creators. Coordinates are never saved.",
      btn: "Set location",
      bgGradient: "from-[var(--primary)]/20 to-[var(--primary)]/5"
    } : {
      icon: <MapPin className="w-10 h-10 sm:w-12 sm:h-12 text-[var(--primary)]" strokeWidth={1.5} />,
      title: "Nothing interesting nearby yet.",
      text: "We're looking for fresh content around your area.",
      btn: "Explore Global",
      bgGradient: "from-[var(--primary)]/20 to-[var(--primary)]/5"
    }
  }), [isNoLocation]);

  const { icon, title, text, btn, bgGradient } = content[mode] || content.for_you;

  const handleExplore = useCallback(() => {
    if (isNoLocation && onRequestLocation) {
      onRequestLocation();
    } else if (onExplore) {
      onExplore(mode);
    } else if (isNoLocation) {
      navigate('/settings');
    } else {
      navigate('/search');
    }
  }, [onExplore, onRequestLocation, mode, isNoLocation, navigate]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleExplore();
    }
  }, [handleExplore]);

  return (
    <div 
      className="w-full h-full flex-1 flex flex-col justify-center items-center px-6 sm:px-8 py-12 sm:py-16 text-center bg-transparent"
      role="status"
      aria-label="No content available"
    >
      {/* Icon Container */}
      <div 
        className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-gradient-to-br ${bgGradient} flex items-center justify-center mb-6 sm:mb-8 border border-[var(--border)] shadow-sm`}
        aria-hidden="true"
      >
        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[var(--primary)]/10 flex items-center justify-center">
          {icon}
        </div>
      </div>
      
      {/* Title */}
      <h2
        style={{ fontFamily: 'Georgia, Cambria, "Times New Roman", serif' }}
        className="text-[var(--text-primary)] text-[20px] sm:text-[22px] font-bold mb-2.5 sm:mb-3 tracking-tight leading-tight"
      >
        {title}
      </h2>
      
      {/* Description */}
      <p className="text-[var(--text-secondary)] mb-8 sm:mb-10 max-w-[260px] sm:max-w-[280px] text-[13px] sm:text-[14px] md:text-[15px] leading-relaxed">
        {text}
      </p>
      
      {/* Primary CTA */}
      <button 
        type="button"
        onClick={handleExplore}
        onKeyDown={handleKeyDown}
        className="group px-6 sm:px-8 py-3 sm:py-3.5 rounded-full bg-[var(--primary-btn,var(--primary))] text-white font-bold text-[13px] sm:text-[14px] hover:bg-[var(--primary-dark)] active:bg-[var(--primary-dark)] transition-all active:scale-95 shadow-[var(--glow-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/50 min-h-[44px] min-w-[120px]"
        aria-label={btn}
      >
        <span className="flex items-center gap-2">
          {btn}
          <Sparkles 
            size={14} 
            className="opacity-0 group-hover:opacity-100 transition-opacity duration-300" 
            strokeWidth={2}
          />
        </span>
      </button>

      {mode === 'for_you' && (
        <button
          type="button"
          onClick={() => navigate('/upload')}
          className="mt-2 px-4 py-2 min-h-[44px] text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 transition-colors"
        >
          Create your first post
        </button>
      )}
      
      {/* Secondary hint */}
      <p className="text-[var(--text-muted)] text-[11px] sm:text-[12px] mt-6 sm:mt-8 font-medium">
        {mode === 'for_you' && 'Tip: Follow creators you enjoy to see more content'}
        {mode === 'following' && 'Tip: Browse trending creators to get started'}
        {mode === 'local' && 'Tip: Enable location to see nearby content'}
      </p>
    </div>
  );
};

export default FeedEmpty;
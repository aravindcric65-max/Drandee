import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { EyeIcon, SearchIcon, SoundStateIcon } from './ReelsIcons';
import { MediaThumb } from '../common/MediaThumb';

const fmt = (n) => {
  if (!n) return '0';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return String(n);
};

const TABS = [
  { id: 'all', label: 'For You' },
  { id: 'friends', label: 'Friends' },
  { id: 'saved', label: 'Saved' },
];

export const TopSection = ({
  activeTab,
  onTabChange,
  onTabDoubleTap,
  onSearch,
  onViewsClick,
  muted = false,
  muteVisible = false,
  onToggleMute,
  onClose,
  hideTabs = false,
  currentPost,
  scrollCount = 0,
  user,
  onBadgeClick,
  selectedCollection,
  onCollectionChange,
  friends = [],
  selectedFriendId = null,
  onSelectFriend,
}) => {
  const lastTabTapRef = useRef({ tab: null, time: 0 });
  const tabsStripRef = useRef(null);
  const [tabsOverflow, setTabsOverflow] = useState(false);

  useEffect(() => {
    const el = tabsStripRef.current;
    if (!el) return undefined;
    const measure = () => {
      setTabsOverflow(el.scrollWidth > el.clientWidth + 1);
    };
    measure();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [hideTabs]);

  const normalizedFriends = (Array.isArray(friends) ? friends : [])
    .filter((f) => f && f.id != null && (f.username || f.name))
    .slice(0, 20);
  const collections = ['all', ...Array.from(new Set(Object.values(user?.savedCollections || {})))];
  return (
    <div
      data-testid="reels-top-bar"
      className="reels-top-bar"
      style={{ zIndex: 50 }}
    >
      {/* Tab row */}
      <div className="reels-top-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, width: '100%' }}>
        {/* Left: Close (when rendered as modal) or Views pill */}
        <div className="reels-top-side reels-top-side--left">
          {onClose ? (
            <button
              type="button"
              data-testid="search-reels-close-btn"
              aria-label="Close"
              onClick={(e) => { e.stopPropagation(); onClose(); }}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: 0,
                minHeight: 44,
                minWidth: 44,
                width: 44,
                height: 44,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                color: '#FFFFFF',
                filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6))',
              }}
            >
              <X size={24} />
            </button>
          ) : (
            <div
              role="button" tabIndex={0} aria-label="Post views" onClick={onViewsClick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onViewsClick?.(); } }}
              style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.85)', background: 'rgba(0,0,0,0.35)', padding: '5px 8px', minHeight: 34, minWidth: 44, borderRadius: 18, border: '1px solid rgba(255,255,255,0.12)', backdropFilter: 'blur(4px)', flexShrink: 0, justifyContent: 'center', cursor: 'pointer' }}>
              <EyeIcon w={13} stroke="rgba(255,255,255,0.85)" />
              <span>{fmt(currentPost?.watchCount || currentPost?.views || 0)}</span>
            </div>
          )}
        </div>

        {/* Tabs */}
        {!hideTabs && (
          <div
            ref={tabsStripRef}
            role="tablist"
            aria-label="Feed tabs"
            className="reels-tabs-strip"
            style={{ justifyContent: tabsOverflow ? 'flex-start' : 'center' }}
          >
            {TABS.map((t) => {
              const isSelected = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`reels-tab-${t.id}`}
                  role="tab"
                  tabIndex={isSelected ? 0 : -1}
                  aria-selected={isSelected}
                  onClick={() => {
                    const now = Date.now();
                    if (isSelected) {
                      if (lastTabTapRef.current.tab === t.id && now - lastTabTapRef.current.time <= 320) {
                        lastTabTapRef.current = { tab: null, time: 0 };
                        onTabDoubleTap?.(t.id);
                        return;
                      }
                      lastTabTapRef.current = { tab: t.id, time: now };
                      return;
                    }
                    lastTabTapRef.current = { tab: t.id, time: now };
                    onTabChange(t.id);
                  }}
                  onDoubleClick={() => onTabDoubleTap?.(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onTabChange(t.id);
                    }
                  }}
                  className="reels-tab-btn"
                  style={{
                    padding: '0 12px',
                    minHeight: 44,
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    position: 'relative',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    whiteSpace: 'nowrap',
                    fontSize: 13.5,
                    lineHeight: '20px',
                    textShadow: '0 1px 4px rgba(0,0,0,0.8)',
                    color: isSelected ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                    fontWeight: isSelected ? 600 : 500,
                    transition: 'color 150ms ease',
                  }}
                >
                  <span style={{ position: 'relative', display: 'inline-block', lineHeight: '20px' }}>
                    {t.label}
                    {isSelected && (
                      <span
                        data-testid="reels-tab-underline"
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          bottom: -4,
                          left: 0,
                          right: 0,
                          height: 2,
                          borderRadius: 2,
                          background: '#FF073A',
                        }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Top-right actions: Search + flat Mute/Unmute */}
        <div className="reels-top-side reels-top-side--right" style={{ gap: 2 }}>
          {!hideTabs && (
            <button type="button" aria-label="Search" onClick={onSearch} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 8, minHeight: 44, minWidth: 44, display: 'flex', alignItems: 'center', flexShrink: 0, justifyContent: 'center' }}>
              <SearchIcon />
            </button>
          )}
          {onToggleMute && (
            <button
              type="button"
              data-testid="reel-top-mute-btn"
              aria-label={muted ? 'Unmute' : 'Mute'}
              aria-pressed={!muted}
              aria-hidden={!muteVisible || undefined}
              tabIndex={muteVisible ? 0 : -1}
              onClick={(e) => { e.stopPropagation(); onToggleMute(); }}
              style={{
                background: 'transparent',
                backgroundImage: 'none',
                border: 'none',
                borderRadius: 0,
                boxShadow: 'none',
                cursor: muteVisible ? 'pointer' : 'default',
                padding: 0,
                minHeight: 44,
                minWidth: 44,
                width: 44,
                height: 44,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                color: '#FFFFFF',
                filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6))',
                opacity: muteVisible ? 1 : 0,
                pointerEvents: muteVisible ? 'auto' : 'none',
                transition: 'opacity 180ms ease',
              }}
            >
              <SoundStateIcon muted={muted} size={24} testId="reel-mute-svg" />
            </button>
          )}
        </div>
      </div>

      {/* Dynamic section */}
      {activeTab === 'saved' && collections.length > 1 && (
        <div style={{ display: 'flex', gap: 8, marginTop: 12, overflowX: 'auto', paddingBottom: 4, scrollbarWidth: 'none', pointerEvents: 'auto' }}>
          {collections.map(c => (
            <div 
              key={c}
              onClick={(e) => { e.stopPropagation(); onCollectionChange(c); }}
              style={{
                padding: '6px 12px', minHeight: 36, display: 'inline-flex', alignItems: 'center', borderRadius: 18, fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
                background: selectedCollection === c ? '#fff' : 'rgba(255,255,255,0.15)',
                color: selectedCollection === c ? '#000' : '#fff',
                border: '1px solid rgba(255,255,255,0.1)'
              }}>
              {c === 'all' ? 'All Saved' : c}
            </div>
          ))}
        </div>
      )}

      {/* Real Friends row — pointer-events auto so taps work */}
      {activeTab === 'friends' && normalizedFriends.length > 0 && (
        <div
          data-testid="reels-friends-strip"
          className="reels-friends-strip"
          style={{
            display: 'flex',
            gap: 12,
            marginTop: 8,
            overflowX: 'auto',
            paddingBottom: 4,
            scrollbarWidth: 'none',
            pointerEvents: 'auto',
          }}
        >
          {normalizedFriends.map((friend) => {
            const isSelected = selectedFriendId != null && String(selectedFriendId) === String(friend.id);
            const handleLabel = friend.username || friend.name;
            return (
              <button
                key={friend.id}
                type="button"
                data-testid={`reels-friend-chip-${friend.id}`}
                aria-pressed={isSelected}
                aria-label={`Filter reels by ${handleLabel}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectFriend?.(friend.id);
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  flexShrink: 0,
                  minWidth: 48,
                  minHeight: 44,
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    border: isSelected ? '2px solid #FF073A' : '1.5px solid rgba(255,255,255,0.28)',
                    overflow: 'hidden',
                    background: '#1C1C22',
                    transition: 'border-color 150ms ease',
                  }}
                >
                  <MediaThumb
                    kind="avatar"
                    src={friend.profilePic}
                    username={handleLabel}
                    alt={handleLabel}
                    loading="lazy"
                  />
                </div>
                <span
                  style={{
                    fontSize: 10,
                    color: isSelected ? '#FFFFFF' : 'rgba(255,255,255,0.75)',
                    fontWeight: isSelected ? 600 : 400,
                    maxWidth: 56,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  @{handleLabel}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default TopSection;

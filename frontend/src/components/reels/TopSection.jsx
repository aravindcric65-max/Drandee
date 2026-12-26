import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { EyeIcon, SearchIcon, SoundStateIcon } from './ReelsIcons';
import DefaultAvatar from '../DefaultAvatar';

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

export const TopSection = ({ activeTab, onTabChange, onTabDoubleTap, onSearch, onViewsClick, muted = false, muteVisible = false, onToggleMute, onClose, hideTabs = false, currentPost, scrollCount = 0, user, onBadgeClick, selectedCollection, onCollectionChange }) => {
  const lastTabTapRef = useRef({ tab: null, time: 0 });
  const friends = Array.isArray(user?.following) ? user.following.slice(0, 8) : [];
  const collections = ['all', ...Array.from(new Set(Object.values(user?.savedCollections || {})))];
  return (
    <div
      data-testid="reels-top-bar"
      className="reels-top-bar"
      style={{ zIndex: 50 }}
    >
      {/* Tab row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
        {/* Left: Close (when rendered as modal) or Views pill */}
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
            style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 'var(--text-caption)', fontWeight: 600, color: 'rgba(255,255,255,0.85)', background: 'rgba(0,0,0,0.35)', padding: '6px 10px', minHeight: 36, minWidth: 44, borderRadius: 18, border: '1px solid rgba(255,255,255,0.12)', backdropFilter: 'blur(4px)', flexShrink: 0, justifyContent: 'center', cursor: 'pointer' }}>
            <EyeIcon w={14} stroke="rgba(255,255,255,0.85)" />
            <span>{fmt(currentPost?.watchCount || currentPost?.views || 0)}</span>
          </div>
        )}

        {/* Tabs */}
        {!hideTabs && (
          <div role="tablist" aria-label="Feed tabs" style={{ display: 'flex', alignItems: 'center', gap: 'clamp(10px, 3vw, 24px)', minWidth: 0 }}>
            {TABS.map(t => (
              <div key={t.id} onClick={() => {
                const now = Date.now();
                if (activeTab === t.id) {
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
              }} onDoubleClick={() => onTabDoubleTap?.(t.id)} role="tab" tabIndex={activeTab === t.id ? 0 : -1} aria-selected={activeTab === t.id} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTabChange(t.id); } }} style={{ fontSize: 'var(--text-body)', cursor: 'pointer', position: 'relative', textShadow: '0 1px 4px rgba(0,0,0,0.8)', color: activeTab === t.id ? '#fff' : 'rgba(255,255,255,0.45)', fontWeight: activeTab === t.id ? 600 : 400, transition: `color var(--transition-fast)`, minHeight: 44, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                {t.label}
                {activeTab === t.id && <div style={{ position: 'absolute', bottom: -6, left: '50%', transform: 'translateX(-50%)', width: 12, height: 3, borderRadius: 2, background: '#fff' }} />}
              </div>
            ))}
          </div>
        )}

        {/* Top-right actions: Search + flat Mute/Unmute */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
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

      {/* Friends row — pointer-events auto so taps work */}
      {activeTab === 'friends' && friends.length > 0 && (
        <div style={{ display: 'flex', gap: 12, marginTop: 10, overflowX: 'auto', paddingBottom: 4 }}>
          {friends.map((friendId, i) => (
            <div key={friendId || i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0, cursor: 'pointer' }}>
              <div style={{ position: 'relative', width: 40, height: 40, borderRadius: '50%', border: '2px solid var(--primary)', overflow: 'hidden' }}>
                <DefaultAvatar
                  size={36}
                  src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${friendId}`}
                  creatorId={friendId}
                  creatorName={`user_${String(friendId).slice(-4)}`}
                />
                {i % 3 !== 0 && (
                  <div style={{ position: 'absolute', bottom: 0, right: 0, width: 10, height: 10, background: '#4CAF50', borderRadius: '50%', border: '2px solid var(--bg-primary, #121215)' }} />
                )}
              </div>
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.65)', maxWidth: 44, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                user_{String(friendId).slice(-4)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TopSection;

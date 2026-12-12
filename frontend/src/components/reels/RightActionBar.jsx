import React, { useState } from 'react';
import { RespectIcon, CommentIcon, ShareIcon, BookmarkIcon, DotsIcon, MusicNoteIcon } from './ReelsIcons';
import { SafeImage } from '../common/SafeImage';
import { resolveMediaUrl } from '../../utils/mediaUrl';

const fmt = (n) => {
  if (!n) return '0';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return String(n);
};

const ActionBtn = ({ icon, count, active, activeColor, onPress, isRespect, ariaLabel }) => {
  const [pop, setPop] = useState(false);
  const handle = () => {
    setPop(true);
    setTimeout(() => setPop(false), isRespect ? 380 : 220);
    onPress();
  };
  
  const buttonColor = active && activeColor ? activeColor : 'rgba(255, 255, 255, 0.88)';
  
  const borderClass = active 
    ? `border-2 bg-opacity-10` 
    : `border hover:border-opacity-60`;
  
  const transformStyle = pop 
    ? (isRespect ? 'scale(1.32) rotate(-6deg)' : 'scale(1.22)') 
    : 'scale(1)';

  return (
    <div 
      onClick={handle}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-pressed={active}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handle(); } }}
      style={{ 
        display: 'flex', 
        flexDirection: 'column', 
        alignItems: 'center', 
        gap: 4, 
        cursor: 'pointer',
        userSelect: 'none',
        color: buttonColor
      }}
    >
      <div 
        className={borderClass}
        style={{
          width: 48,
          height: 48,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderColor: buttonColor,
          borderWidth: active ? '2px' : '1px',
          borderStyle: 'solid',
          backgroundColor: active ? `${buttonColor}20` : 'transparent',
          transform: transformStyle,
          filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.3))',
          transition: pop 
            ? 'transform 0.14s cubic-bezier(0.34,1.56,0.64,1)' 
            : 'transform 0.3s cubic-bezier(0.34,1.56,0.64,1)',
        }}
      >
        {icon}
      </div>
      {count !== undefined && count !== null && count !== '' && (
        <span 
          style={{ 
            color: buttonColor,
            fontWeight: 600,
            fontSize: '13px',
            filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.8))' 
          }}
        >
          {count}
        </span>
      )}
    </div>
  );
};

export const RightActionBar = ({
  post, respected, saved, liveRespects, commentCount, shareCount, paused,
  onRespect, onComment, onShare, onSave, onMore, onAudioClick,
  onSpeedLongPress, onSpeedRelease,
}) => {
  if (!post) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: '0 14px 0 8px', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
      {/* Rotating audio disc + symbol */}
      <div onClick={onAudioClick} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, cursor: 'pointer', marginBottom: 4 }}>
        {(() => {
          // Bug 9: show creator avatar (original audio) or audio thumbnail (shared audio)
          // inside the spinning disc instead of the generic MusicNoteIcon.
          //
          // Priority:
          //   shared audio  → audioThumbnailUrl → creator avatar → MusicNoteIcon
          //   original audio → creator avatar → MusicNoteIcon
          //
          // No prefers-reduced-motion guard by owner decision.
          // Tradeoff: disc spins for all users including those with Reduce Motion set;
          // preserves brand feel at the cost of strict WCAG 2.3.3 compliance.
          const hasLinkedAudio = Boolean(post.audioId || post.audio_id);
          const audioThumb = resolveMediaUrl(
            post.audioThumbnailUrl ||
            post.audio_thumbnail_url ||
            post.audio?.thumbnailUrl ||
            post.audio?.thumbnail_url ||
            null
          );
          const creatorAvatar = resolveMediaUrl(
            post.creator?.avatarUrl ||
            post.creatorAvatarUrl ||
            post.profilePic ||
            null
          );
          const discImageSrc = hasLinkedAudio
            ? (audioThumb || creatorAvatar || null)
            : (creatorAvatar || null);

          return (
            <div style={{
              width: 40, height: 40, borderRadius: '50%', overflow: 'hidden',
              background: 'rgba(255, 255, 255, 0.12)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: '2px solid rgba(255, 255, 255, 0.2)',
              animation: paused ? 'none' : 'spinDisc 3s linear infinite',
            }}>
              {discImageSrc ? (
                <SafeImage
                  src={discImageSrc}
                  alt=""
                  transformWidth={80}
                  loading="lazy"
                  showSkeleton={false}
                  fallback={<MusicNoteIcon />}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <MusicNoteIcon />
              )}
            </div>
          );
        })()}
        {/* + badge */}
        <div className="audio-plus-icon"
          onPointerDown={onSpeedLongPress}
          onPointerUp={onSpeedRelease}
          onPointerLeave={onSpeedRelease}
          style={{
            width: 18, height: 18, borderRadius: '50%',
            background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '1.5px solid var(--bg-primary, #121215)', marginTop: -10, zIndex: 2,
            boxShadow: '0 1px 4px rgba(0,0,0,0.5)',
            cursor: 'pointer'
          }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--bg-primary, #121215)', lineHeight: 1 }}>+</span>
        </div>
      </div>

      {/* Respect */}
      <ActionBtn
        icon={<RespectIcon active={respected} />}
        count={fmt(liveRespects)}
        active={respected}
        activeColor="var(--primary)"
        isRespect
        onPress={onRespect}
        ariaLabel={respected ? 'Remove respect' : 'Give respect'}
      />

      {/* Comment */}
      <ActionBtn
        icon={<CommentIcon />}
        count={fmt(commentCount)}
        onPress={onComment}
        ariaLabel="Comment"
      />

      {/* Share */}
      <ActionBtn
        icon={<ShareIcon />}
        count={fmt(shareCount)}
        onPress={onShare}
        ariaLabel="Share"
      />

      {/* Save */}
      <ActionBtn
        icon={<BookmarkIcon active={saved} />}
        count={fmt(post.stats?.saves ?? post.saves ?? 0)}
        active={saved}
        activeColor="#ffffff"
        onPress={onSave}
        ariaLabel={saved ? 'Remove from saved' : 'Save'}
      />

      {/* More / Privacy */}
      <div
        onClick={onMore}
        role="button"
        tabIndex={0}
        aria-label="More options"
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onMore(); } }}
        style={{ width: 44, height: 44, borderRadius: '50%', background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', border: '1px solid rgba(255,255,255,0.08)', transition: `background var(--transition-fast)` }}>
        <DotsIcon />
      </div>
    </div>
  );
};

export default RightActionBar;

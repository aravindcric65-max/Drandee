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

  const iconColor = active && activeColor ? activeColor : '#FFFFFF';
  const iconShadow = isRespect && active
    ? 'drop-shadow(0 0 6px rgba(255, 7, 58, 0.55))'
    : 'drop-shadow(0 1px 3px rgba(0, 0, 0, 0.6))';
  const transformStyle = pop
    ? (isRespect ? 'scale(1.28) rotate(-6deg)' : 'scale(1.18)')
    : 'scale(1)';

  return (
    <button
      type="button"
      onClick={handle}
      aria-label={ariaLabel}
      aria-pressed={active}
      data-testid="reel-action-btn"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        minWidth: 48,
        minHeight: 48,
        padding: 0,
        background: 'transparent',
        border: 'none',
        cursor: 'pointer',
        userSelect: 'none',
        color: iconColor,
      }}
    >
      <div
        data-testid="reel-action-circle"
        style={{
          width: 44,
          height: 44,
          borderRadius: 9999,
          background: 'rgba(8, 8, 8, 0.35)',
          backdropFilter: 'blur(4px)',
          WebkitBackdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: iconColor,
          filter: iconShadow,
          transform: transformStyle,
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
            color: '#FFFFFF',
            fontWeight: 600,
            fontSize: '12px',
            lineHeight: 1.1,
            textShadow: '0 1px 3px rgba(0, 0, 0, 0.6)',
          }}
        >
          {count}
        </span>
      )}
    </button>
  );
};

export const RightActionBar = ({
  post, respected, saved, liveRespects, commentCount, shareCount, paused,
  onRespect, onComment, onShare, onSave, onMore, onAudioClick,
}) => {
  if (!post) return null;

  return (
    <div
      data-testid="reels-right-action-bar"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 20,
        padding: '0 max(12px, env(safe-area-inset-right, 12px)) 0 8px',
        flexShrink: 0,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Respect */}
      <ActionBtn
        icon={<RespectIcon active={respected} size={28} testId="reel-action-svg" />}
        count={fmt(liveRespects)}
        active={respected}
        activeColor="#FF073A"
        isRespect
        onPress={onRespect}
        ariaLabel={respected ? 'Remove respect' : 'Give respect'}
      />

      {/* Comment */}
      <ActionBtn
        icon={<CommentIcon size={28} testId="reel-action-svg" />}
        count={fmt(commentCount)}
        onPress={onComment}
        ariaLabel="Comment"
      />

      {/* Share */}
      <ActionBtn
        icon={<ShareIcon size={28} testId="reel-action-svg" />}
        count={fmt(shareCount)}
        onPress={onShare}
        ariaLabel="Share"
      />

      {/* Save */}
      <ActionBtn
        icon={<BookmarkIcon active={saved} size={28} testId="reel-action-svg" />}
        count={fmt(post.stats?.saves ?? post.saves ?? 0)}
        active={saved}
        activeColor="#FFFFFF"
        onPress={onSave}
        ariaLabel={saved ? 'Remove from saved' : 'Save'}
      />

      {/* More / Options */}
      <ActionBtn
        icon={<DotsIcon size={28} testId="reel-action-svg" />}
        onPress={onMore}
        ariaLabel="More options"
      />

      {/* Clean rotating audio disc (48x48 target, no extra overlay badge) */}
      <button
        type="button"
        aria-label="Audio details"
        onClick={onAudioClick}
        style={{
          width: 48,
          height: 48,
          minWidth: 48,
          minHeight: 48,
          background: 'transparent',
          border: 'none',
          padding: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.65))',
        }}
      >
        {(() => {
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
              width: 38, height: 38, borderRadius: '50%', overflow: 'hidden',
              background: 'rgba(255, 255, 255, 0.12)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: '2px solid rgba(255, 255, 255, 0.35)',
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
      </button>
    </div>
  );
};

export default RightActionBar;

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

const ActionBtn = ({ icon, count, active = false, flashOnPress = false, onPress, ariaLabel }) => {
  const [pressed, setPressed] = useState(false);
  const [justFired, setJustFired] = useState(false);

  const handle = () => {
    if (flashOnPress) {
      setJustFired(true);
      setTimeout(() => setJustFired(false), 260);
    }
    onPress();
  };

  const isEngaged = Boolean(active || justFired);
  const iconColor = isEngaged ? '#FF073A' : '#FFFFFF';
  const iconFilter = isEngaged
    ? 'drop-shadow(0 0 6px rgba(255, 7, 58, 0.55))'
    : 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6))';
  const transformStyle = pressed ? 'scale(0.94)' : 'scale(1)';

  return (
    <button
      type="button"
      onClick={handle}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      aria-label={ariaLabel}
      aria-pressed={active}
      data-testid="reel-action-btn"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        minWidth: 48,
        minHeight: 48,
        padding: 0,
        background: 'transparent',
        backgroundImage: 'none',
        border: 'none',
        borderRadius: 0,
        boxShadow: 'none',
        cursor: 'pointer',
        userSelect: 'none',
        color: '#FFFFFF',
      }}
    >
      <span
        data-testid="reel-action-circle"
        data-pressed={String(pressed)}
        data-engaged={String(isEngaged)}
        style={{
          width: 28,
          height: 28,
          background: 'transparent',
          backgroundImage: 'none',
          border: 'none',
          borderRadius: 0,
          boxShadow: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: iconColor,
          filter: iconFilter,
          transform: transformStyle,
          transition: 'transform 120ms cubic-bezier(.2,.8,.2,1)',
        }}
      >
        {icon}
      </span>
      {count !== undefined && count !== null && count !== '' && (
        <span
          style={{
            color: '#FFFFFF',
            background: 'transparent',
            fontWeight: 600,
            fontSize: '12px',
            lineHeight: 1.1,
            textShadow: '0 1px 2px rgba(0, 0, 0, 0.7)',
          }}
        >
          {count}
        </span>
      )}
    </button>
  );
};

export const RightActionBar = ({
  post, respected, saved, commentActive = false, shareActive = false,
  liveRespects, commentCount, shareCount, paused,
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
        padding: '0 max(14px, env(safe-area-inset-right, 14px)) env(safe-area-inset-bottom, 0px) 8px',
        flexShrink: 0,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Respect */}
      <ActionBtn
        icon={<RespectIcon active={respected} filled={true} size={28} testId="reel-action-svg" />}
        count={fmt(liveRespects)}
        active={respected}
        onPress={onRespect}
        ariaLabel={respected ? 'Remove respect' : 'Give respect'}
      />

      {/* Comment */}
      <ActionBtn
        icon={<CommentIcon size={28} filled={true} active={commentActive} testId="reel-action-svg" />}
        count={fmt(commentCount)}
        active={commentActive}
        onPress={onComment}
        ariaLabel="Comment"
      />

      {/* Share */}
      <ActionBtn
        icon={<ShareIcon size={28} filled={true} active={shareActive} testId="reel-action-svg" />}
        count={fmt(shareCount)}
        active={shareActive}
        flashOnPress={true}
        onPress={onShare}
        ariaLabel="Share"
      />

      {/* Save */}
      <ActionBtn
        icon={<BookmarkIcon active={saved} filled={true} size={28} testId="reel-action-svg" />}
        count={fmt(post.stats?.saves ?? post.saves ?? 0)}
        active={saved}
        onPress={onSave}
        ariaLabel={saved ? 'Remove from saved' : 'Save'}
      />

      {/* More / Options */}
      <ActionBtn
        icon={<DotsIcon size={28} testId="reel-action-svg" />}
        onPress={onMore}
        ariaLabel="More options"
      />

      {/* Clean rotating audio disc (46px disc inside 48x48 target) */}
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
          filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6))',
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

          return discImageSrc ? (
            <div
              style={{
                position: 'relative',
                width: 36,
                height: 36,
                borderRadius: 9999,
                overflow: 'hidden',
                background: 'transparent',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                animation: paused ? 'none' : 'spinDisc 3s linear infinite',
              }}
            >
              <SafeImage
                src={discImageSrc}
                alt=""
                transformWidth={80}
                loading="lazy"
                showSkeleton={false}
                fallback={<MusicNoteIcon size={28} filled={true} color="currentColor" testId="reel-audio-svg" />}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            </div>
          ) : (
            <span
              style={{
                width: 28,
                height: 28,
                background: 'transparent',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                animation: paused ? 'none' : 'spinDisc 3s linear infinite',
              }}
            >
              <MusicNoteIcon size={28} filled={true} color="currentColor" testId="reel-audio-svg" />
            </span>
          );
        })()}
      </button>
    </div>
  );
};

export default RightActionBar;

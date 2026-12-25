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

const DISC_GRADIENT =
  'radial-gradient(circle at 30% 25%, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.02) 45%, rgba(0,0,0,0.35) 100%)';

const ActionBtn = ({ icon, count, active = false, flashOnPress = false, onPress, ariaLabel }) => {
  const [pop, setPop] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [justFired, setJustFired] = useState(false);

  const handle = () => {
    setPop(true);
    setTimeout(() => setPop(false), 140);
    if (flashOnPress) {
      setJustFired(true);
      setTimeout(() => setJustFired(false), 260);
    }
    onPress();
  };

  const isEngaged = Boolean(active || justFired);
  const discColor = isEngaged ? '#FF073A' : '#FFFFFF';
  const discFilter = isEngaged
    ? 'drop-shadow(0 0 6px rgba(255, 7, 58, 0.55))'
    : 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.75))';
  const discShadow = pressed
    ? 'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 0 0 1px rgba(255,255,255,0.16), 0 1px 4px rgba(0,0,0,0.5)'
    : isEngaged
      ? 'inset 0 0 0 1.5px rgba(255, 7, 58, 0.45), 0 2px 8px rgba(0, 0, 0, 0.45)'
      : 'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 0 0 1px rgba(255,255,255,0.10), 0 2px 8px rgba(0,0,0,0.45)';
  const transformStyle = pressed
    ? 'scale(0.92)'
    : pop
      ? 'scale(1.06)'
      : 'scale(1)';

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
        border: 'none',
        cursor: 'pointer',
        userSelect: 'none',
        color: '#FFFFFF',
      }}
    >
      <div
        data-testid="reel-action-circle"
        className="reels-glass-disc"
        data-pressed={String(pressed)}
        data-engaged={String(isEngaged)}
        style={{
          width: 46,
          height: 46,
          borderRadius: 9999,
          backgroundImage: DISC_GRADIENT,
          boxShadow: discShadow,
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: discColor,
          filter: discFilter,
          transform: transformStyle,
          transition: 'transform 140ms cubic-bezier(.2,.8,.2,1), box-shadow 120ms ease',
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
            textShadow: '0 1px 2px rgba(0, 0, 0, 0.75)',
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
        icon={<RespectIcon active={respected} filled={true} size={26} testId="reel-action-svg" />}
        count={fmt(liveRespects)}
        active={respected}
        onPress={onRespect}
        ariaLabel={respected ? 'Remove respect' : 'Give respect'}
      />

      {/* Comment */}
      <ActionBtn
        icon={<CommentIcon size={26} filled={true} tailEmphasis={true} testId="reel-action-svg" />}
        count={fmt(commentCount)}
        active={commentActive}
        onPress={onComment}
        ariaLabel="Comment"
      />

      {/* Share */}
      <ActionBtn
        icon={<ShareIcon size={26} strokeWidth={2.2} testId="reel-action-svg" />}
        count={fmt(shareCount)}
        active={shareActive}
        flashOnPress={true}
        onPress={onShare}
        ariaLabel="Share"
      />

      {/* Save */}
      <ActionBtn
        icon={<BookmarkIcon active={saved} filled={true} size={26} testId="reel-action-svg" />}
        count={fmt(post.stats?.saves ?? post.saves ?? 0)}
        active={saved}
        onPress={onSave}
        ariaLabel={saved ? 'Remove from saved' : 'Save'}
      />

      {/* More / Options */}
      <ActionBtn
        icon={<DotsIcon size={26} rimHighlight={true} testId="reel-action-svg" />}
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
          filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.75))',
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
            <div
              className="reels-glass-disc"
              style={{
                position: 'relative',
                width: 46,
                height: 46,
                borderRadius: 9999,
                overflow: 'hidden',
                backgroundImage: DISC_GRADIENT,
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 0 0 1px rgba(255,255,255,0.10), 0 2px 8px rgba(0,0,0,0.45)',
                backdropFilter: 'blur(6px)',
                WebkitBackdropFilter: 'blur(6px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                animation: paused ? 'none' : 'spinDisc 3s linear infinite',
              }}
            >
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
              <span
                data-testid="reel-audio-sheen"
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: 9999,
                  backgroundImage: 'conic-gradient(from 0deg, rgba(255,255,255,0.08), transparent 45%, rgba(255,255,255,0.08) 70%, transparent 100%)',
                  pointerEvents: 'none',
                }}
              />
            </div>
          );
        })()}
      </button>
    </div>
  );
};

export default RightActionBar;

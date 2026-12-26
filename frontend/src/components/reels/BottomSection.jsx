import React from 'react';
import { MediaThumb } from '../common/MediaThumb';
import { MusicNoteIcon } from './ReelsIcons';

export const BottomSection = ({
  post, following, user, paused,
  expandedCaption, highlightedCaption = null, onToggleCaption, onFollow, onTagClick, onAudioClick, onCreatorClick,
}) => {
  if (!post) return null;

  const captionText = (post.caption || post.content?.caption || "").trim();
  const rawTags = post.tags || post.content?.tags || post.hashtags || [];
  const postTags = (Array.isArray(rawTags) && rawTags.length > 0)
    ? rawTags
    : (captionText.match(/#[\p{L}\p{N}_]+/gu) || []).map(t => t.slice(1));

  const isSelf = post.creatorId === user?.id;

  const renderCaption = (captionText, postTags) => {
    if (post?.contentType === 'text' || post?.type === 'text') return null;
    if (!captionText) return null;

    const displayCaption = expandedCaption || captionText.length <= 100 
      ? captionText 
      : captionText.substring(0, 100) + '...';

    return (
      <div 
        data-testid="reels-caption-container"
        className="caption-container"
        style={{
          background: 'transparent',
          padding: 0,
          borderRadius: 0,
          margin: '4px 0',
          maxWidth: '100%',
          cursor: 'pointer',
        }}
        onClick={(e) => {
          e.stopPropagation(); // Don't pause video
          if (!expandedCaption) onToggleCaption();
        }}
      >
        <p
          className={`caption-text ${expandedCaption ? 'expanded' : ''}`}
          style={{
            color: '#FFFFFF',
            textShadow: '0 1px 6px rgba(0,0,0,0.92), 0 0 2px rgba(0,0,0,0.85)',
            marginBottom: 4,
          }}
        >
          {highlightedCaption ? (
            highlightedCaption
          ) : (
            displayCaption.split(/(#\w+)/g).map((part, index) => 
              part.startsWith('#') ? (
                <span 
                  key={index} 
                  className="hashtag" 
                  style={{ fontWeight: 600, cursor: 'pointer' }}
                  onClick={(e) => { 
                    e.stopPropagation(); 
                    onTagClick(part.slice(1)); 
                  }}
                >
                  {part}
                </span>
              ) : (
                part
              )
            )
          )}
        </p>
        {captionText.length > 100 && (
          <button 
            type="button"
            className="more-less-btn"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCaption();
            }}
          >
            {expandedCaption ? 'less' : 'more'}
          </button>
        )}
        
        {(() => {
          // Deduplicate: only show tags that are NOT already in the caption text.
          // This fixes the double-hashtag display for posts where tags are also
          // embedded in the caption (e.g. caption "great shot #travel" + tags:["travel"]).
          const inCaption = new Set(
            (captionText.match(/#([\p{L}\p{N}_]+)/gu) || []).map(t => t.slice(1).toLowerCase())
          );
          const extraTags = postTags.filter(t => !inCaption.has(t.replace(/^#+/, '').toLowerCase()));
          if (extraTags.length === 0) return null;
          return (
            <div className="hashtags">
              {extraTags.map((tag, i) => (
                <span
                  key={i}
                  className="hashtag"
                  onClick={(e) => { e.stopPropagation(); onTagClick(tag.replace(/^#+/, '')); }}
                >
                  #{tag.replace(/^#+/, '')}
                </span>
              ))}
            </div>
          );
        })()}
      </div>
    );

  };

  const resolvedCreatorId = post.creator?.id ?? post.creatorId ?? post.user_id ?? post.creator_id ?? null;
  const resolvedCreatorUsername =
    post.creator?.username ||
    post.creatorUsername ||
    post.creator_username ||
    post.username ||
    "";
  const resolvedCreatorName =
    post.creator?.displayName ||
    post.creatorName ||
    post.creator_display_name ||
    post.creator_name ||
    resolvedCreatorUsername ||
    "Creator";
  const resolvedCreatorAvatar =
    post.creator?.avatarUrl ||
    post.creatorAvatarUrl ||
    post.creator_avatar ||
    post.profilePic ||
    null;
  const displayHandle =
    resolvedCreatorUsername ||
    (resolvedCreatorName !== "Creator"
      ? resolvedCreatorName.toLowerCase().replace(/\s+/g, "")
      : "") ||
    (resolvedCreatorId != null ? `user_${resolvedCreatorId}` : "creator");

  const hasDistinctName =
    resolvedCreatorName !== "Creator" &&
    resolvedCreatorName.trim().toLowerCase() !== displayHandle.toLowerCase();

  return (
    <div style={{ flex: 1, padding: '0 12px 0 max(16px, env(safe-area-inset-left, 16px))', minWidth: 0, position: 'relative' }}>
      <div
        data-testid="reels-bottom-scrim"
        className="reels-bottom-scrim"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: '-20px -12px calc(-16px - env(safe-area-inset-bottom, 0px)) -16px',
          backgroundImage: 'linear-gradient(0deg, rgba(8,8,8,0.72), transparent)',
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
          maskImage: 'linear-gradient(to top, rgba(0,0,0,1) 60%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,1) 60%, transparent 100%)',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />

      <div style={{ position: 'relative', zIndex: 1 }}>
        {/* Creator row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
          <div
            style={{ flexShrink: 0, cursor: 'pointer', width: 38, height: 38 }}
            onClick={(e) => { e.stopPropagation(); onCreatorClick(resolvedCreatorId, resolvedCreatorUsername); }}
          >
            <MediaThumb
              kind="avatar"
              src={resolvedCreatorAvatar}
              username={resolvedCreatorUsername || resolvedCreatorName}
              alt={`${resolvedCreatorName !== "Creator" ? resolvedCreatorName : resolvedCreatorUsername} avatar`}
              loading="lazy"
              style={{ width: 38, height: 38, border: '1.5px solid rgba(255,255,255,0.45)', boxShadow: '0 1px 4px rgba(0,0,0,0.5)' }}
            />
          </div>

          <div
            style={{ position: 'relative', paddingLeft: 10, cursor: 'pointer', minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}
            onClick={(e) => { e.stopPropagation(); onCreatorClick(resolvedCreatorId, resolvedCreatorUsername); }}
          >
            <span
              data-testid="reels-username-accent"
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: 0,
                top: '20%',
                height: '60%',
                width: 2,
                background: '#FF073A',
                borderRadius: 2,
              }}
            />
            <span
              data-testid="reels-username-primary"
              style={{
                fontSize: '15px',
                fontWeight: 600,
                color: '#FFFFFF',
                textShadow: '0 1px 4px rgba(0,0,0,0.65)',
                lineHeight: 1.25,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {hasDistinctName ? resolvedCreatorName : `@${displayHandle}`}
            </span>
            {hasDistinctName && (
              <span
                data-testid="reels-username-handle"
                style={{
                  fontSize: '13px',
                  fontWeight: 400,
                  color: '#9CA3AF',
                  textShadow: '0 1px 4px rgba(0,0,0,0.65)',
                  lineHeight: 1.2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                @{displayHandle}
              </span>
            )}
          </div>

          {/* Follow button */}
          {!isSelf && (
            <button
              type="button"
              style={{
                minHeight: 44,
                padding: '7px 0',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                outline: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
              aria-label={following ? `Unfollow creator` : `Follow creator`}
              aria-pressed={following}
              onClick={(e) => { e.stopPropagation(); onFollow(resolvedCreatorId); }}
            >
              <span
                data-testid="reels-follow-pill"
                style={{
                  height: 30,
                  padding: '0 12px',
                  borderRadius: 9999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '13px',
                  fontWeight: 600,
                  lineHeight: 1,
                  transition: 'all var(--transition-fast)',
                  background: following ? 'rgba(28,28,34,0.85)' : '#FF073A',
                  color: following ? '#9CA3AF' : '#FFFFFF',
                  border: following ? '1px solid rgba(255,255,255,0.14)' : '1px solid transparent',
                }}
              >
                {following ? 'Following' : 'Follow'}
              </span>
            </button>
          )}
        </div>

        {/* Caption */}
        {renderCaption(captionText, postTags)}

      {/* Audio row */}
      {(() => {
        const resolvedAudioName =
          post.audioName ||
          post.audio_name ||
          post.audioTitle ||
          post.audio_title ||
          post.content?.audio?.title ||
          post.content?.audio?.name ||
          post.audio?.title ||
          post.audio?.name ||
          null;
        // Only show the audio label row when a real stored audio name exists.
        // "Original audio" text must NOT appear here — it lives on the audio
        // icon in RightActionBar only.
        if (!resolvedAudioName) return null;
        const creatorHandle =
          post.creatorUsername ||
          post.creator?.username ||
          post.creatorName ||
          post.creator?.displayName ||
          null;
        const resolvedAudioArtist =
          post.audioCreator ||
          post.audio_creator ||
          post.content?.audio?.artist ||
          post.audio?.artist ||
          creatorHandle;
        return (
          <div
            onClick={(e) => { e.stopPropagation(); onAudioClick(); }}
            style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, padding: '4px 8px', background: 'rgba(255,255,255,0.06)', borderRadius: 8, maxWidth: 260, cursor: 'pointer', backdropFilter: 'blur(4px)' }}>
            <div style={{ flexShrink: 0, animation: paused ? 'none' : 'spinDisc 3s linear infinite' }}>
              <MusicNoteIcon />
            </div>
            <span style={{ fontSize: 'var(--text-caption)', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>
              {resolvedAudioName}
            </span>
            {resolvedAudioArtist && (
              <span style={{ fontSize: 'var(--text-caption)', color: 'rgba(255,255,255,0.45)', flexShrink: 0, maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                · {resolvedAudioArtist}
              </span>
            )}
          </div>
        );
      })()}
      </div>
    </div>
  );
};

export default BottomSection;

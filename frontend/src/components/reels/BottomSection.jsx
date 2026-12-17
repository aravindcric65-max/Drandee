import React from 'react';
import DefaultAvatar from '../DefaultAvatar';
import { MusicNoteIcon } from './ReelsIcons';

export const BottomSection = ({
  post, following, user, paused,
  expandedCaption, onToggleCaption, onFollow, onTagClick, onAudioClick, onCreatorClick,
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
          {displayCaption.split(/(#\w+)/g).map((part, index) => 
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

  return (
    <div style={{ flex: 1, padding: '0 12px 0 max(16px, env(safe-area-inset-left, 16px))', minWidth: 0 }}>
      {/* Creator row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <div
          style={{ flexShrink: 0, cursor: 'pointer' }}
          onClick={(e) => { e.stopPropagation(); onCreatorClick(resolvedCreatorId, resolvedCreatorUsername); }}
        >
          <DefaultAvatar
            size={38}
            src={resolvedCreatorAvatar}
            creatorId={resolvedCreatorId}
            creatorName={resolvedCreatorName !== "Creator" ? resolvedCreatorName : resolvedCreatorUsername}
            style={{ border: '1.5px solid rgba(255,255,255,0.45)', boxShadow: '0 1px 4px rgba(0,0,0,0.5)' }}
          />
        </div>

        <span
          style={{ fontSize: 'var(--text-body)', fontWeight: 700, color: '#ffffff', textShadow: '0 1px 6px rgba(0,0,0,0.9)', lineHeight: '1.3', cursor: 'pointer' }}
          onClick={(e) => { e.stopPropagation(); onCreatorClick(resolvedCreatorId, resolvedCreatorUsername); }}
        >
          @{displayHandle}
        </span>

        {/* Follow button */}
        {!isSelf && (
          <button
            type="button"
            style={{
              fontSize: '13px',
              fontWeight: 600,
              border: `1px solid ${following ? 'rgba(255,255,255,0.35)' : 'var(--primary-btn, #CC002B)'}`,
              borderRadius: 999,
              padding: '0 14px',
              minHeight: 36,
              cursor: 'pointer',
              outline: 'none',
              transition: `all var(--transition-fast)`,
              background: following ? 'rgba(255,255,255,0.14)' : 'var(--primary-btn, #CC002B)',
              color: '#FFFFFF',
              textShadow: '0 1px 3px rgba(0,0,0,0.4)',
            }}
            aria-label={following ? `Unfollow creator` : `Follow creator`}
            aria-pressed={following}
            onClick={(e) => { e.stopPropagation(); onFollow(resolvedCreatorId); }}
          >
            {following ? 'Following' : 'Follow'}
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
  );
};

export default BottomSection;

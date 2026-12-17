import React from 'react';
import DefaultAvatar from '../DefaultAvatar';
import { getRank } from '../../utils/rankSystem';
import { getBadge } from '../../utils/badgeSystem';
import { MusicNoteIcon } from './ReelsIcons';

// eslint-disable-next-line no-unused-vars
const fmt = (n) => {
  if (!n) return '0';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return String(n);
};

export const BottomSection = ({
  post, following, saved, collectionName, user, posts = [], paused,
  expandedCaption, onToggleCaption, onFollow, onTagClick, onAudioClick, onCreatorClick,
}) => {
  if (!post) return null;

  const captionText = (post.caption || post.content?.caption || "").trim();
  const rawTags = post.tags || post.content?.tags || post.hashtags || [];
  const postTags = (Array.isArray(rawTags) && rawTags.length > 0)
    ? rawTags
    : (captionText.match(/#[\p{L}\p{N}_]+/gu) || []).map(t => t.slice(1));


  const isSelf = post.creatorId === user?.id;
  const creatorRespects = isSelf
    ? (user?.respects || 0)
    : posts.filter(p => p.creatorId === post.creatorId).reduce((sum, p) => sum + (p.totalRespects || 0), 0);

  const rankObj = getRank(creatorRespects);
  const rankTitle = typeof rankObj === 'object' ? rankObj.title : rankObj;
  const rankKey = rankTitle ? String(rankTitle).toLowerCase().replace(/\s+/g, '_') : '';
  const badgeTitle = getBadge(creatorRespects);

  // Rank pill colors
  const RANK_COLORS = {
    legend: { bg: 'rgba(245,158,11,0.15)', border: 'rgba(245,158,11,0.45)', color: 'var(--accent-gold, #F59E0B)' },
    icon: { bg: 'rgba(229,228,226,0.15)', border: 'rgba(229,228,226,0.4)', color: '#E5E4E2' },
    master: { bg: 'rgba(192,192,192,0.15)', border: 'rgba(192,192,192,0.4)', color: '#C0C0C0' },
    expert: { bg: 'rgba(205,127,50,0.15)', border: 'rgba(205,127,50,0.4)', color: '#CD7F32' },
    pro: { bg: 'rgba(74,144,226,0.15)', border: 'rgba(74,144,226,0.4)', color: '#4A90E2' },
    advanced: { bg: 'rgba(123,104,238,0.15)', border: 'rgba(123,104,238,0.4)', color: '#7B68EE' },
    intermediate: { bg: 'rgba(147,112,219,0.15)', border: 'rgba(147,112,219,0.4)', color: '#9370DB' },
    beginner: { bg: 'rgba(255,107,107,0.15)', border: 'rgba(255,107,107,0.4)', color: '#FF6B6B' },
    novice: { bg: 'rgba(78,205,196,0.15)', border: 'rgba(78,205,196,0.4)', color: '#4ECDC4' },
    newcomer: { bg: 'rgba(149,165,166,0.15)', border: 'rgba(149,165,166,0.4)', color: '#95A5A6' },
  };
  const rankStyle = RANK_COLORS[rankKey] || {};

  const renderCaption = (captionText, postTags) => {
    if (post?.contentType === 'text' || post?.type === 'text') return null;
    if (!captionText) return null;

    const displayCaption = expandedCaption || captionText.length <= 100 
      ? captionText 
      : captionText.substring(0, 100) + '...';

    return (
      <div 
        className="caption-container"
        onClick={(e) => {
          e.stopPropagation(); // Don't pause video
          if (!expandedCaption) onToggleCaption();
        }}
      >
        <p className={`caption-text ${expandedCaption ? 'expanded' : ''}`}>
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
    <div style={{ flex: 1, padding: '0 8px 0 16px', minWidth: 0 }}>
      {/* Creator row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <div
          style={{ flexShrink: 0, cursor: 'pointer' }}
          onClick={(e) => { e.stopPropagation(); onCreatorClick(resolvedCreatorId, resolvedCreatorUsername); }}
        >
          <DefaultAvatar
            size={36}
            src={resolvedCreatorAvatar}
            creatorId={resolvedCreatorId}
            creatorName={resolvedCreatorName !== "Creator" ? resolvedCreatorName : resolvedCreatorUsername}
            style={{ border: '1px solid rgba(255,255,255,0.28)' }}
          />
        </div>

        <span
          style={{ fontSize: 'var(--text-body)', fontWeight: 600, color: '#ffffff', textShadow: '0 1px 4px rgba(0,0,0,0.6)', lineHeight: '1.3', cursor: 'pointer' }}
          onClick={(e) => { e.stopPropagation(); onCreatorClick(resolvedCreatorId, resolvedCreatorUsername); }}
        >
          @{displayHandle}
        </span>

        {/* Rank pill */}
        {rankTitle && (
          <span style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', padding: '2px 6px', borderRadius: 4, letterSpacing: 0.5, background: rankStyle.bg, border: `1px solid ${rankStyle.border}`, color: rankStyle.color }}>
            {rankTitle}
          </span>
        )}

        {/* Badge pill */}
        {badgeTitle && (
          <span style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', padding: '2px 6px', borderRadius: 4, letterSpacing: 0.5, background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', color: 'rgba(255,255,255,0.85)' }}>
            {badgeTitle}
          </span>
        )}

        {/* Follow button */}
        {!isSelf && (
          <button
            type="button"
            style={{ fontSize: 'var(--text-caption)', fontWeight: 600, border: `1px solid ${following ? 'var(--border, rgba(255,255,255,0.15))' : 'var(--primary-btn, var(--primary))'}`, borderRadius: 14, padding: '5px 12px', minHeight: 32, cursor: 'pointer', outline: 'none', transition: `all var(--transition-fast)`, background: following ? 'rgba(255,255,255,0.08)' : 'var(--primary-btn, var(--primary))', color: following ? 'rgba(255,255,255,0.85)' : '#fff' }}
            aria-label={following ? `Unfollow creator` : `Follow creator`}
            aria-pressed={following}
            onClick={(e) => { e.stopPropagation(); onFollow(post.creatorId); }}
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

import React from 'react';
import { MediaThumb } from '../common/MediaThumb';
import { RespectIcon } from '../reels/ReelsIcons';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import './UpNextRail.css';

function formatCompactCount(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

function formatDurationLabel(item) {
  const rawMs = item?.durationMs ?? item?.duration_ms;
  if (rawMs != null && Number.isFinite(Number(rawMs)) && Number(rawMs) > 0) {
    const totalSec = Math.floor(Number(rawMs) / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }
  const raw = item?.duration ?? item?.content?.duration;
  if (typeof raw === 'string' && raw.includes(':')) return raw;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  const totalSec = Math.floor(num);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const UpNextRail = ({
  items = [],
  visible = false,
  onSelect,
  onCreatorClick,
  onMoreVideos,
  reducedMotion = false,
}) => {
  if (!visible) {
    return null;
  }

  const list = Array.isArray(items) ? items : [];

  return (
    <section
      data-testid="up-next-rail"
      aria-label="Up next"
      className={`up-next-rail${reducedMotion ? ' up-next-rail--reduced' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="up-next-header-row">
        <span className="up-next-header">Up next</span>
        {typeof onMoreVideos === 'function' && (
          <button
            type="button"
            data-testid="up-next-more-videos-btn"
            className="up-next-more-btn"
            onClick={() => onMoreVideos()}
          >
            More videos
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <div className="up-next-empty-row">
          {typeof onMoreVideos === 'function' ? (
            <button
              type="button"
              data-testid="up-next-empty-trigger"
              className="up-next-empty-trigger"
              onClick={() => onMoreVideos()}
            >
              Browse More videos
            </button>
          ) : (
            <span className="up-next-empty-text">No suggestions right now</span>
          )}
        </div>
      ) : (
      <div className="up-next-scroller" role="list">
        {list.map((item, idx) => {
          const thumbSrc = resolveMediaUrl(
            item.content?.thumbnailUrl ||
              item.thumbnailUrl ||
              item.thumbnail ||
              item.content?.imageUrl ||
              item.imageUrl ||
              null
          );
          const videoSrc = resolveMediaUrl(item.content?.videoUrl || item.videoUrl || null);
          const fallbackSrc = resolveMediaUrl(
            item.creator?.avatarUrl || item.creatorAvatarUrl || item.profilePic || null
          );
          const title = item.caption || item.content?.caption || item.content?.text || 'Untitled post';
          const creatorId = item.creator?.id ?? item.creatorId ?? item.user_id ?? null;
          const creatorUsername = item.creator?.username || item.creatorUsername || null;
          const rawHandle =
            creatorUsername || item.creator?.displayName || 'creator';
          const handle = `@${String(rawHandle).replace(/^@+/, '')}`;
          const respects = item.stats?.respects ?? item.totalRespects ?? item.respects ?? 0;
          const durationLabel = formatDurationLabel(item);

          return (
            <div
              key={String(item.id)}
              role="listitem"
              data-testid={`up-next-card-${item.id}`}
              className="up-next-card"
              style={reducedMotion ? undefined : { animationDelay: `${idx * 30}ms` }}
              onClick={() => onSelect?.(item, idx)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect?.(item, idx);
                }
              }}
              tabIndex={0}
              aria-label={`Play ${title}`}
            >
              <div className="up-next-thumb">
                <MediaThumb
                  kind="post"
                  src={thumbSrc}
                  fallbackSrc={fallbackSrc}
                  videoSrc={videoSrc}
                  alt={title}
                  loading="lazy"
                />
                {durationLabel && (
                  <span className="up-next-duration" data-testid={`up-next-duration-${item.id}`}>
                    {durationLabel}
                  </span>
                )}
              </div>
              <div className="up-next-meta">
                <span className="up-next-title">{title}</span>
                <div className="up-next-sub">
                  {typeof onCreatorClick === 'function' && (creatorId || creatorUsername) ? (
                    <button
                      type="button"
                      data-testid={`up-next-creator-link-${item.id}`}
                      className="up-next-creator up-next-creator-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreatorClick({ id: creatorId, username: creatorUsername });
                      }}
                    >
                      {handle}
                    </button>
                  ) : (
                    <span className="up-next-creator">{handle}</span>
                  )}
                  <span className="up-next-respects">
                    <RespectIcon active={false} filled={true} size={11} />
                    <span>{formatCompactCount(respects)}</span>
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      )}
    </section>
  );
};

export default UpNextRail;

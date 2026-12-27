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
  reducedMotion = false,
}) => {
  if (!visible || !Array.isArray(items) || items.length === 0) {
    return null;
  }

  return (
    <section
      data-testid="up-next-rail"
      aria-label="Up next"
      className={`up-next-rail${reducedMotion ? ' up-next-rail--reduced' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="up-next-header">Up next</div>
      <div className="up-next-scroller" role="list">
        {items.map((item, idx) => {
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
          const rawHandle =
            item.creator?.username || item.creatorUsername || item.creator?.displayName || 'creator';
          const handle = `@${String(rawHandle).replace(/^@+/, '')}`;
          const respects = item.stats?.respects ?? item.totalRespects ?? item.respects ?? 0;
          const durationLabel = formatDurationLabel(item);

          return (
            <button
              key={String(item.id)}
              type="button"
              role="listitem"
              data-testid={`up-next-card-${item.id}`}
              className="up-next-card"
              style={reducedMotion ? undefined : { animationDelay: `${idx * 30}ms` }}
              onClick={() => onSelect?.(item, idx)}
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
                  <span className="up-next-creator">{handle}</span>
                  <span className="up-next-respects">
                    <RespectIcon active={false} filled={true} size={11} />
                    <span>{formatCompactCount(respects)}</span>
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default UpNextRail;

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { MediaThumb } from '../common/MediaThumb';
import { RespectIcon } from '../reels/ReelsIcons';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { resolveFeedMediaAspectRatio } from '../../utils/feedMediaRatio';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import './SuggestSheet.css';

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
  if (!Number.isFinite(num) || num <= 0) return '0:00';
  const totalSec = Math.floor(num);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const SuggestSheet = ({
  open = false,
  items = [],
  loading = false,
  onSelect,
  onCreatorClick,
  onClose,
  portalTarget = null,
  reducedMotion = false,
}) => {
  const sheetRef = useRef(null);
  const swipeStartRef = useRef(null);
  const [livePortalTarget, setLivePortalTarget] = useState(() => {
    if (typeof document === 'undefined') return null;
    return document.fullscreenElement || document.webkitFullscreenElement || portalTarget || document.body || null;
  });

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const sync = () => {
      setLivePortalTarget(
        document.fullscreenElement || document.webkitFullscreenElement || portalTarget || document.body || null
      );
    };
    sync();
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, [portalTarget, open]);

  const handleEscapeClose = useCallback(
    (e) => {
      e?.stopPropagation?.();
      onClose?.();
    },
    [onClose]
  );

  useModalFocusTrap(Boolean(open), sheetRef, { onEscape: handleEscapeClose });

  const handlePointerDown = useCallback((e) => {
    e.stopPropagation();
    swipeStartRef.current = e.clientY ?? e.touches?.[0]?.clientY ?? null;
  }, []);

  const handlePointerUp = useCallback(
    (e) => {
      e.stopPropagation();
      const startY = swipeStartRef.current;
      swipeStartRef.current = null;
      if (startY == null) return;
      const endY = e.clientY ?? e.changedTouches?.[0]?.clientY ?? startY;
      if (endY - startY >= 48) {
        onClose?.();
      }
    },
    [onClose]
  );

  if (!open) return null;

  const list = Array.isArray(items) ? items.slice(0, 10) : [];

  const content = (
    <div
      className="suggest-backdrop"
      data-testid="suggest-sheet-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        onClose?.();
      }}
    >
      <section
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="suggest-sheet-title"
        data-testid="suggest-sheet"
        className={`suggest-sheet${reducedMotion ? ' suggest-sheet--reduced' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onTouchStart={handlePointerDown}
        onTouchEnd={handlePointerUp}
      >
        <button
          type="button"
          className="suggest-handle-btn"
          data-testid="suggest-sheet-handle"
          aria-label="Close suggestions"
          onClick={() => onClose?.()}
        >
          <span className="suggest-handle" aria-hidden="true" />
        </button>

        <div className="suggest-header">
          <h2 id="suggest-sheet-title" className="suggest-title">
            Suggested for you
          </h2>
          <button
            type="button"
            className="suggest-close-btn"
            data-testid="suggest-sheet-close"
            aria-label="Close suggestions"
            onClick={() => onClose?.()}
          >
            <X size={18} strokeWidth={2} />
          </button>
        </div>

        <div className="suggest-list" role="list">
          {loading ? (
            <div data-testid="suggest-sheet-skeleton" className="suggest-skeleton-wrap" aria-busy="true">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="suggest-skeleton-row" data-testid="suggest-skeleton-row">
                  <div className="suggest-skeleton-thumb" />
                  <div className="suggest-skeleton-lines">
                    <div className="suggest-skeleton-line suggest-skeleton-line--long" />
                    <div className="suggest-skeleton-line suggest-skeleton-line--short" />
                  </div>
                </div>
              ))}
            </div>
          ) : list.length === 0 ? (
            <div className="suggest-empty" data-testid="suggest-sheet-empty">
              No suggestions right now
            </div>
          ) : (
            list.map((item, idx) => {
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
              const rawHandle = creatorUsername || item.creator?.displayName || 'creator';
              const handle = `@${String(rawHandle).replace(/^@+/, '')}`;
              const respects = item.stats?.respects ?? item.totalRespects ?? item.respects ?? 0;
              const durationLabel = formatDurationLabel(item);
              const { ratio } = resolveFeedMediaAspectRatio(item);
              const isTheatre = ratio >= 1.5;

              return (
                <div
                  key={String(item.id)}
                  role="listitem"
                  tabIndex={0}
                  data-testid={`suggest-row-${item.id}`}
                  className="suggest-row"
                  onClick={() => {
                    onSelect?.(item, idx);
                    onClose?.();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect?.(item, idx);
                      onClose?.();
                    }
                  }}
                >
                  <div className="suggest-thumb">
                    <MediaThumb
                      kind="post"
                      src={thumbSrc}
                      fallbackSrc={fallbackSrc}
                      videoSrc={videoSrc}
                      alt={title}
                      loading="lazy"
                    />
                    <span className="suggest-duration">{durationLabel}</span>
                  </div>

                  <div className="suggest-meta">
                    <div className="suggest-row-top">
                      <span className="suggest-row-title">{title}</span>
                      {isTheatre && (
                        <span className="suggest-theatre-badge" data-testid={`suggest-theatre-badge-${item.id}`}>
                          Theatre
                        </span>
                      )}
                    </div>
                    <div className="suggest-row-sub">
                      {typeof onCreatorClick === 'function' && (creatorId || creatorUsername) ? (
                        <button
                          type="button"
                          data-testid={`suggest-creator-link-${item.id}`}
                          className="suggest-creator-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCreatorClick({ id: creatorId, username: creatorUsername });
                          }}
                        >
                          {handle}
                        </button>
                      ) : (
                        <span className="suggest-creator">{handle}</span>
                      )}
                      <span className="suggest-respects">
                        <RespectIcon active={false} filled={true} size={12} />
                        <span>{formatCompactCount(respects)}</span>
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );

  const target = livePortalTarget || (typeof document !== 'undefined' ? document.body : null);
  return target ? createPortal(content, target) : content;
};

export default SuggestSheet;

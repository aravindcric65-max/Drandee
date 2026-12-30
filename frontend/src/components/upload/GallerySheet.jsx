import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Film, Image as ImageIcon, Plus, X } from 'lucide-react';
import { MAX_VIDEO_BYTES } from '../../utils/uploadClient';
import { lockScroll, unlockScroll } from '../../utils/scrollLock';
import './GallerySheet.css';

const TABS = [
  { id: 'videos', label: 'Videos' },
  { id: 'photos', label: 'Photos' },
  { id: 'all', label: 'All' },
];

const MAX_PHOTOS_MULTI = 4;

export function formatDurationBadge(durationSec) {
  const secs = Math.max(0, Math.round(Number(durationSec || 0)));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatFileSizeBadge(sizeBytes) {
  const bytes = Number(sizeBytes || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function inferMediaKind(item) {
  if (!item) return 'unknown';
  if (item.kind === 'video' || item.kind === 'photo') return item.kind;
  const mime = String(item.mimeType || item.type || item.file?.type || '').toLowerCase();
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('image/')) return 'photo';
  const name = String(item.name || item.file?.name || '').toLowerCase();
  if (/\.(mp4|mov|webm|m4v)$/.test(name)) return 'video';
  if (/\.(jpg|jpeg|png|webp|gif)$/.test(name)) return 'photo';
  return 'video';
}

export function filterGalleryItems(items, activeTab) {
  const list = Array.isArray(items) ? items : [];
  if (activeTab === 'videos') {
    return list.filter((item) => inferMediaKind(item) === 'video');
  }
  if (activeTab === 'photos') {
    return list.filter((item) => inferMediaKind(item) === 'photo');
  }
  return list;
}

export default function GallerySheet({
  isOpen,
  items = [],
  defaultTab = 'videos',
  onClose,
  onSelectItem,
  onFilesPicked,
}) {
  const [activeTab, setActiveTab] = useState(defaultTab || 'videos');
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const [selectedPhotoIds, setSelectedPhotoIds] = useState([]);

  const fileInputRef = useRef(null);
  const dragStartYRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      setInlineError('');
      setSelectedPhotoIds([]);
      unlockScroll('gallery-sheet');
      return undefined;
    }
    setActiveTab(defaultTab || 'videos');
    lockScroll('gallery-sheet');
    let cancelled = false;
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      Promise.resolve()
        .then(() => navigator.permissions.query({ name: 'camera' }))
        .then((status) => {
          if (!cancelled && status?.state === 'denied') {
            setPermissionDenied(true);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      unlockScroll('gallery-sheet');
    };
  }, [isOpen, defaultTab]);

  const visibleItems = useMemo(() => filterGalleryItems(items, activeTab), [items, activeTab]);

  if (!isOpen) return null;

  const emptyMessage =
    activeTab === 'videos'
      ? 'Select a video from your device'
      : activeTab === 'photos'
      ? 'Select up to 4 photos from your device'
      : 'Select videos or photos from your device';

  const handleOpenDevicePicker = async () => {
    setInlineError('');
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'camera' });
        if (perm?.state === 'denied') {
          setPermissionDenied(true);
        }
      } catch {
        // unsupported permission descriptor — continue with OS file picker
      }
    }
    fileInputRef.current?.click();
  };

  const handleInputChange = (e) => {
    const picked = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (picked.length === 0) return;

    const accepted = [];
    const errors = [];
    let photoCount = 0;

    for (const f of picked) {
      const mime = String(f?.type || '').toLowerCase();
      const name = String(f?.name || '').toLowerCase();
      const isVid = mime.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/.test(name);
      const isImg = mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/.test(name);

      if (!isVid && !isImg) {
        errors.push(`${f.name || 'File'}: unsupported file type`);
        continue;
      }
      if (Number(f.size || 0) > MAX_VIDEO_BYTES) {
        errors.push(isVid ? 'Video too large (max 50MB)' : 'Photo too large (max 50MB)');
        continue;
      }
      if (isImg) {
        photoCount += 1;
        if (photoCount > MAX_PHOTOS_MULTI) {
          errors.push(`Select up to ${MAX_PHOTOS_MULTI} photos at once`);
          continue;
        }
      }
      accepted.push(f);
    }

    if (errors.length > 0) {
      setInlineError(errors[0]);
    } else {
      setInlineError('');
    }

    if (accepted.length > 0) {
      onFilesPicked?.(accepted);
    }
  };

  const handleToggleMultiPhoto = (item, e) => {
    e.stopPropagation();
    setInlineError('');
    const id = item.id;
    setSelectedPhotoIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_PHOTOS_MULTI) {
        setInlineError(`Select up to ${MAX_PHOTOS_MULTI} photos`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleUseSelectedPhotos = () => {
    const pickedItems = items.filter((it) => selectedPhotoIds.includes(it.id) && it.file);
    if (pickedItems.length === 0) return;
    onFilesPicked?.(pickedItems.map((it) => it.file));
  };

  const handleDragStart = (e) => {
    dragStartYRef.current = e.clientY;
  };

  const handleDragMove = (e) => {
    if (dragStartYRef.current === null) return;
    const delta = Math.max(0, e.clientY - dragStartYRef.current);
    setDragOffsetY(delta);
  };

  const handleDragEnd = () => {
    if (dragOffsetY > 90) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
      onClose?.();
      return;
    }
    setDragOffsetY(0);
    dragStartYRef.current = null;
  };

  return (
    <div
      className="gallery-sheet-backdrop"
      role="presentation"
      onClick={onClose}
      data-testid="gallery-sheet-backdrop"
    >
      <section
        className="gallery-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Media gallery"
        data-testid="gallery-sheet"
        style={{ transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="gallery-sheet__drag-area"
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
        >
          <div className="gallery-sheet__handle" aria-hidden="true" />
          <div className="gallery-sheet__header">
            <h2 className="gallery-sheet__title">Gallery</h2>
            <button
              type="button"
              className="gallery-sheet__close"
              onClick={onClose}
              aria-label="Close gallery"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,image/*"
          onChange={handleInputChange}
          className="sr-only"
          aria-label="Browse device videos and photos"
          data-testid="gallery-file-input"
        />

        <div className="gallery-sheet__toolbar">
          <button
            type="button"
            className="gallery-sheet__pick-btn"
            onClick={handleOpenDevicePicker}
          >
            <Plus size={16} />
            <span>Select from device</span>
          </button>
        </div>

        {permissionDenied && (
          <div className="gallery-sheet__banner" role="alert" data-testid="gallery-permission-banner">
            Allow photo access in your browser settings to pick files.
          </div>
        )}

        {inlineError && (
          <div className="gallery-sheet__error" role="alert" data-testid="gallery-inline-error">
            {inlineError}
          </div>
        )}

        <div className="gallery-sheet__tabs" role="tablist" aria-label="Gallery media filter">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`gallery-sheet__tab${active ? ' gallery-sheet__tab--active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="gallery-sheet__body">
          {visibleItems.length === 0 ? (
            <div className="gallery-sheet__empty" data-testid="gallery-empty-state">
              <p style={{ margin: 0 }}>{emptyMessage}</p>
            </div>
          ) : (
            <div className="gallery-sheet__grid" data-testid="gallery-grid">
              {visibleItems.map((item) => {
                const kind = inferMediaKind(item);
                const sizeLabel = formatFileSizeBadge(item.sizeBytes ?? item.file?.size);
                const isSelected = selectedPhotoIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className={`gallery-sheet__tile${isSelected ? ' gallery-sheet__tile--selected' : ''}`}
                  >
                    <button
                      type="button"
                      className="gallery-sheet__tile-trigger"
                      onClick={() => onSelectItem?.(item)}
                      aria-label={item.name || `${kind} item`}
                      data-testid={`gallery-item-${item.id}`}
                      data-media-kind={kind}
                    >
                      {item.thumbUrl ? (
                        <img
                          src={item.thumbUrl}
                          alt={item.name || 'Media preview'}
                          className="gallery-sheet__tile-media"
                        />
                      ) : (
                        <div className="gallery-sheet__tile-fallback">
                          {kind === 'photo' ? <ImageIcon size={22} /> : <Film size={22} />}
                          <span>{item.name || kind}</span>
                        </div>
                      )}
                      {sizeLabel && (
                        <span className="gallery-sheet__size">{sizeLabel}</span>
                      )}
                      {kind === 'video' && (
                        <span className="gallery-sheet__duration">
                          {formatDurationBadge(item.durationSec)}
                        </span>
                      )}
                    </button>
                    {kind === 'photo' && (
                      <button
                        type="button"
                        className={`gallery-sheet__select-check${isSelected ? ' gallery-sheet__select-check--active' : ''}`}
                        onClick={(e) => handleToggleMultiPhoto(item, e)}
                        aria-label={`Select ${item.name || 'photo'} for multi-photo`}
                        aria-pressed={isSelected}
                      >
                        {isSelected && <Check size={14} />}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {selectedPhotoIds.length > 0 && (
          <div className="gallery-sheet__multi-bar">
            <button
              type="button"
              className="gallery-sheet__multi-btn"
              onClick={handleUseSelectedPhotos}
            >
              Use {selectedPhotoIds.length} photo{selectedPhotoIds.length === 1 ? '' : 's'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

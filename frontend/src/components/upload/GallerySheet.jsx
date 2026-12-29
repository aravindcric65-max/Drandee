import React, { useMemo, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Plus, X } from 'lucide-react';
import './GallerySheet.css';

const TABS = [
  { id: 'videos', label: 'Videos' },
  { id: 'photos', label: 'Photos' },
  { id: 'all', label: 'All' },
];

export function formatDurationBadge(durationSec) {
  const secs = Math.max(0, Math.round(Number(durationSec || 0)));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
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
  onClose,
  onSelectItem,
  onFilesPicked,
}) {
  const [activeTab, setActiveTab] = useState('videos');
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [galleryBlocked, setGalleryBlocked] = useState(false);

  const fileInputRef = useRef(null);
  const dragStartYRef = useRef(null);

  const visibleItems = useMemo(() => filterGalleryItems(items, activeTab), [items, activeTab]);

  if (!isOpen) return null;

  const emptyMessage =
    activeTab === 'videos'
      ? 'No videos yet'
      : activeTab === 'photos'
      ? 'No photos yet'
      : 'No media yet';

  const handleOpenDevicePicker = async () => {
    if (typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function') {
      try {
        const handles = await window.showOpenFilePicker({
          multiple: true,
          types: [
            {
              description: 'Videos and Photos',
              accept: {
                'video/*': ['.mp4', '.mov', '.webm'],
                'image/*': ['.jpg', '.jpeg', '.png', '.webp'],
              },
            },
          ],
        });
        const files = await Promise.all(handles.map((h) => h.getFile()));
        if (files.length > 0) {
          onFilesPicked?.(files);
        }
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setGalleryBlocked(true);
      }
    } else {
      setGalleryBlocked(true);
    }
    fileInputRef.current?.click();
  };

  const handleInputChange = (e) => {
    const picked = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (picked.length > 0) {
      onFilesPicked?.(picked);
    }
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
          <span className="gallery-sheet__hint">
            {galleryBlocked ? 'Using file picker' : 'Videos & photos'}
          </span>
        </div>

        <div className="gallery-sheet__body">
          {visibleItems.length === 0 ? (
            <div className="gallery-sheet__empty" data-testid="gallery-empty-state">
              <p style={{ margin: 0 }}>{emptyMessage}</p>
              <button
                type="button"
                className="gallery-sheet__tile gallery-sheet__tile--picker"
                style={{ width: 120, height: 120 }}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Pick media files from device"
              >
                <div className="gallery-sheet__tile-fallback">
                  <Plus size={24} color="#ffffff" />
                  <span>Browse files</span>
                </div>
              </button>
            </div>
          ) : (
            <div className="gallery-sheet__grid" data-testid="gallery-grid">
              {visibleItems.map((item) => {
                const kind = inferMediaKind(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="gallery-sheet__tile"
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
                    {kind === 'video' && (
                      <span className="gallery-sheet__duration">
                        {formatDurationBadge(item.durationSec)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

import React, { useRef, useState } from 'react';
import { Bookmark, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';

export function SavedSearches({
  items = [],
  onSelect,
  onRename,
  onDelete,
}) {
  const [menuOpenId, setMenuOpenId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [draftLabel, setDraftLabel] = useState('');
  const pressTimerRef = useRef(null);

  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }

  const startLongPress = (id) => {
    if (pressTimerRef.current) clearTimeout(pressTimerRef.current);
    pressTimerRef.current = setTimeout(() => {
      setMenuOpenId(id);
    }, 550);
  };

  const cancelLongPress = () => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const commitRename = (id) => {
    const clean = draftLabel.trim();
    if (clean) {
      onRename?.(id, clean);
    }
    setEditingId(null);
    setDraftLabel('');
    setMenuOpenId(null);
  };

  return (
    <section
      aria-label="Saved searches"
      data-testid="saved-searches-section"
      className="mb-6"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Saved
        </h2>
        <span className="text-[11px] text-[var(--text-muted)]">{items.length}/25</span>
      </div>

      <div className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)]">
        {items.map((entry) => {
          const qObj = entry?.query || {};
          const displayLabel = entry.label || qObj.q || '';
          const metaParts = [
            qObj.tab && qObj.tab !== 'all' ? qObj.tab : null,
            qObj.sort && qObj.sort !== 'relevance' ? qObj.sort : null,
            qObj.date && qObj.date !== 'any' ? qObj.date : null,
            qObj.duration && qObj.duration !== 'any' ? qObj.duration : null,
          ].filter(Boolean);

          return (
            <div
              key={entry.id}
              data-testid={`saved-search-row-${entry.id}`}
              className="flex flex-col px-3 py-1"
              onPointerDown={() => startLongPress(entry.id)}
              onPointerUp={cancelLongPress}
              onPointerLeave={cancelLongPress}
              onPointerCancel={cancelLongPress}
            >
              <div className="flex min-h-[48px] items-center justify-between gap-2">
                {editingId === entry.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitRename(entry.id);
                    }}
                    className="flex flex-1 items-center gap-2 py-1"
                  >
                    <input
                      type="text"
                      value={draftLabel}
                      onChange={(e) => setDraftLabel(e.target.value)}
                      aria-label="Rename saved search"
                      data-testid={`rename-saved-input-${entry.id}`}
                      autoFocus
                      className="min-h-[40px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg-primary)] px-2.5 text-[14px] text-[var(--text-primary)] outline-none"
                    />
                    <button
                      type="submit"
                      data-testid={`save-rename-btn-${entry.id}`}
                      className="min-h-[40px] rounded-lg bg-[#FF073A] px-3 text-[12px] font-semibold text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-[40px] px-2 text-[12px] text-[var(--text-muted)]"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelect?.(entry)}
                      data-testid={`saved-search-trigger-${entry.id}`}
                      className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <Bookmark size={16} className="shrink-0 text-[#FF073A]" fill="#FF073A" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                          {displayLabel}
                        </div>
                        {metaParts.length > 0 && (
                          <div className="truncate text-[11px] text-[var(--text-muted)]">
                            {metaParts.join(' · ')}
                          </div>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      aria-label={`Options for ${displayLabel}`}
                      data-testid={`saved-search-menu-btn-${entry.id}`}
                      onClick={() => setMenuOpenId((prev) => (prev === entry.id ? null : entry.id))}
                      className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <MoreHorizontal size={18} />
                    </button>
                  </>
                )}
              </div>

              {menuOpenId === entry.id && editingId !== entry.id && (
                <div
                  className="mb-2 flex items-center gap-2 border-t border-[var(--border)] pt-2"
                  data-testid={`saved-search-actions-${entry.id}`}
                >
                  <button
                    type="button"
                    data-testid={`saved-rename-btn-${entry.id}`}
                    onClick={() => {
                      setEditingId(entry.id);
                      setDraftLabel(displayLabel);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-primary)] px-3 text-[12px] font-medium text-[var(--text-primary)]"
                  >
                    <Pencil size={13} />
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`saved-delete-btn-${entry.id}`}
                    onClick={() => {
                      setMenuOpenId(null);
                      onDelete?.(entry.id);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-primary)] px-3 text-[12px] font-medium text-[#FF073A]"
                  >
                    <Trash2 size={13} />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default SavedSearches;

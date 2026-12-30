import React from 'react';
import { Clock, X } from 'lucide-react';

export function RecentSearches({ items = [], onSelect, onRemove, onClearAll }) {
  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Recent searches"
      data-testid="recent-searches-section"
      className="mb-6"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Recent
        </h2>
        <button
          type="button"
          onClick={onClearAll}
          data-testid="recent-clear-all-btn"
          className="min-h-[44px] px-2 text-[13px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          Clear all
        </button>
      </div>

      <div className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)]">
        {items.map((entry) => {
          const text = typeof entry === 'string' ? entry : entry.q;
          if (!text) return null;
          return (
            <div
              key={text}
              className="flex min-h-[44px] items-center justify-between gap-2 px-3 py-1"
            >
              <button
                type="button"
                onClick={() => onSelect?.(text)}
                className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left"
              >
                <Clock size={16} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <span className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                  {text}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onRemove?.(text)}
                aria-label={`Remove ${text}`}
                data-testid={`remove-recent-${text}`}
                className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default RecentSearches;

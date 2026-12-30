import React from 'react';
import { TrendingUp } from 'lucide-react';

export function TrendingSearches({ items = [], loading = false, onSelect }) {
  if (loading && (!items || items.length === 0)) {
    return (
      <section aria-label="Trending searches" className="mb-6">
        <div className="mb-3 h-4 w-28 animate-pulse rounded bg-[var(--bg-secondary)]" />
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-11 w-28 animate-pulse rounded-full bg-[var(--bg-secondary)]"
            />
          ))}
        </div>
      </section>
    );
  }

  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Trending searches"
      data-testid="trending-searches-section"
      className="mb-6"
    >
      <div className="mb-3 flex items-center gap-2">
        <TrendingUp size={15} className="text-[var(--text-muted)]" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Trending
        </h2>
      </div>

      <div className="flex flex-wrap gap-2">
        {items.map((item) => {
          const term = typeof item === 'string' ? item : item.q;
          const count = typeof item === 'object' ? Number(item.count || 0) : 0;
          if (!term) return null;
          return (
            <button
              key={term}
              type="button"
              onClick={() => onSelect?.(term)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-2 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--text-muted)]"
            >
              <span>{term}</span>
              {count > 0 && (
                <span className="text-[11px] text-[var(--text-muted)]">{count}</span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export default TrendingSearches;

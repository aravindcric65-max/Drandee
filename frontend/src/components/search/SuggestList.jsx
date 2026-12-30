import React from 'react';
import { CheckCircle2, Hash, Search, User } from 'lucide-react';
import { SafeImage } from '../common/SafeImage';
import { HighlightText } from '../../utils/highlightText';

export function flattenSuggestions(suggestions) {
  const flat = [];
  const people = Array.isArray(suggestions?.people) ? suggestions.people : [];
  const tags = Array.isArray(suggestions?.tags) ? suggestions.tags : [];
  const queries = Array.isArray(suggestions?.queries) ? suggestions.queries : [];

  for (const person of people) {
    flat.push({ kind: 'person', item: person, id: `person-${person.id ?? person.username}` });
  }
  for (const tag of tags) {
    const tagName = typeof tag === 'string' ? tag : tag.name;
    flat.push({ kind: 'tag', item: { name: tagName, count: tag.count ?? 0 }, id: `tag-${tagName}` });
  }
  for (const qItem of queries) {
    const text = typeof qItem === 'string' ? qItem : qItem.q;
    flat.push({ kind: 'query', item: { q: text }, id: `query-${text}` });
  }
  return flat;
}

export function SuggestList({
  query,
  suggestions,
  loading = false,
  activeIndex = -1,
  onSelectPerson,
  onSelectTag,
  onSelectQuery,
  listboxId = 'search-suggest-listbox',
}) {
  const people = Array.isArray(suggestions?.people) ? suggestions.people : [];
  const tags = Array.isArray(suggestions?.tags) ? suggestions.tags : [];
  const queries = Array.isArray(suggestions?.queries) ? suggestions.queries : [];
  const hasAny = people.length > 0 || tags.length > 0 || queries.length > 0;

  if (!hasAny && !loading) {
    return null;
  }

  let runningIndex = -1;

  return (
    <div
      id={listboxId}
      role="listbox"
      aria-label="Search suggestions"
      data-testid="search-suggest-list"
      className="mx-auto w-full max-w-[820px] rounded-b-2xl border-x border-b border-[var(--border)] bg-[var(--bg-primary)] shadow-lg"
    >
      {loading && !hasAny && (
        <div className="px-4 py-3 text-[13px] text-[var(--text-muted)]">
          Searching suggestions…
        </div>
      )}

      {people.length > 0 && (
        <section aria-label="People suggestions" className="py-1.5">
          <div className="px-4 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            People
          </div>
          {people.map((person) => {
            runningIndex += 1;
            const optionIdx = runningIndex;
            const isActive = optionIdx === activeIndex;
            const optionId = `search-suggest-opt-${optionIdx}`;
            return (
              <button
                key={`person-${person.id ?? person.username}`}
                id={optionId}
                type="button"
                role="option"
                aria-selected={isActive}
                data-testid={`suggest-person-${person.username}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSelectPerson?.(person)}
                className={`flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left transition-colors ${
                  isActive ? 'bg-[var(--bg-secondary)]' : 'hover:bg-[var(--bg-secondary)]'
                }`}
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] flex items-center justify-center">
                  {person.profile_pic ? (
                    <SafeImage
                      src={person.profile_pic}
                      alt={person.username}
                      className="h-full w-full object-cover"
                      fallback="tile"
                    />
                  ) : (
                    <User size={16} className="text-[var(--text-muted)]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                      <HighlightText text={person.name || person.username} query={query} />
                    </span>
                    {person.is_verified && (
                      <CheckCircle2 size={14} className="shrink-0 text-[var(--text-primary)]" aria-label="Verified" />
                    )}
                  </div>
                  <div className="truncate text-[12px] text-[var(--text-muted)]">
                    @<HighlightText text={person.username} query={query} />
                  </div>
                </div>
              </button>
            );
          })}
        </section>
      )}

      {tags.length > 0 && (
        <section aria-label="Tag suggestions" className="border-t border-[var(--border)] py-1.5">
          <div className="px-4 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Tags
          </div>
          {tags.map((rawTag) => {
            runningIndex += 1;
            const optionIdx = runningIndex;
            const isActive = optionIdx === activeIndex;
            const optionId = `search-suggest-opt-${optionIdx}`;
            const tagName = typeof rawTag === 'string' ? rawTag : rawTag.name;
            const count = typeof rawTag === 'object' ? Number(rawTag.count || 0) : 0;
            return (
              <button
                key={`tag-${tagName}`}
                id={optionId}
                type="button"
                role="option"
                aria-selected={isActive}
                data-testid={`suggest-tag-${tagName}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSelectTag?.({ name: tagName, count })}
                className={`flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left transition-colors ${
                  isActive ? 'bg-[var(--bg-secondary)]' : 'hover:bg-[var(--bg-secondary)]'
                }`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text-primary)]">
                  <Hash size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                    #<HighlightText text={tagName} query={query} />
                  </div>
                  {count > 0 && (
                    <div className="text-[12px] text-[var(--text-muted)]">
                      {count} {count === 1 ? 'post' : 'posts'}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </section>
      )}

      {queries.length > 0 && (
        <section aria-label="Query suggestions" className="border-t border-[var(--border)] py-1.5">
          <div className="px-4 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Queries
          </div>
          {queries.map((rawQ) => {
            runningIndex += 1;
            const optionIdx = runningIndex;
            const isActive = optionIdx === activeIndex;
            const optionId = `search-suggest-opt-${optionIdx}`;
            const qText = typeof rawQ === 'string' ? rawQ : rawQ.q;
            return (
              <button
                key={`query-${qText}`}
                id={optionId}
                type="button"
                role="option"
                aria-selected={isActive}
                data-testid={`suggest-query-${qText}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSelectQuery?.(qText)}
                className={`flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left transition-colors ${
                  isActive ? 'bg-[var(--bg-secondary)]' : 'hover:bg-[var(--bg-secondary)]'
                }`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text-muted)]">
                  <Search size={15} />
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-[var(--text-primary)]">
                  <HighlightText text={qText} query={query} />
                </span>
              </button>
            );
          })}
        </section>
      )}
    </div>
  );
}

export default SuggestList;

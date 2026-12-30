import React, { useRef, useEffect } from 'react';
import { ArrowLeft, Search, X } from 'lucide-react';

export function SearchBar({
  value,
  onChange,
  onSubmit,
  onClear,
  onFocus,
  onKeyDown,
  onBack,
  showBackButton = true,
  autoFocus = true,
  suggestionsOpen = false,
  activeDescendantId,
  listboxId = 'search-suggest-listbox',
  inputRef: externalInputRef,
  placeholder = 'Search creators, reels, tags…',
}) {
  const internalRef = useRef(null);
  const resolvedRef = externalInputRef || internalRef;
  const isComposingRef = useRef(false);

  useEffect(() => {
    if (!autoFocus) return;
    const node = resolvedRef.current;
    if (node && document.activeElement !== node) {
      node.focus({ preventScroll: true });
    }
  }, [autoFocus, resolvedRef]);

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (isComposingRef.current) return;
    onSubmit?.(value);
  };

  const handleInputKeyDown = (e) => {
    if (e.nativeEvent?.isComposing || isComposingRef.current || e.keyCode === 229) {
      return;
    }
    onKeyDown?.(e);
  };

  return (
    <div
      className="search-sticky-bar sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg-primary)] px-3 py-2 sm:px-4"
      data-testid="search-bar-container"
    >
      <form
        onSubmit={handleFormSubmit}
        role="search"
        aria-label="Search Drandee"
        className="mx-auto flex w-full max-w-[820px] items-center gap-2"
      >
        {showBackButton && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            data-testid="search-back-btn"
            className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text-primary)] transition-colors hover:border-[var(--text-muted)]"
          >
            <ArrowLeft size={20} strokeWidth={2} />
          </button>
        )}

        <div className="relative flex min-h-[44px] flex-1 items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 focus-within:border-[var(--text-primary)]">
          <Search
            size={18}
            className="mr-2 shrink-0 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            ref={resolvedRef}
            type="search"
            role="combobox"
            aria-label="Search"
            aria-autocomplete="list"
            aria-expanded={Boolean(suggestionsOpen)}
            aria-controls={listboxId}
            aria-activedescendant={activeDescendantId || undefined}
            data-testid="search-input"
            value={value}
            onChange={(e) => {
              // Preserve raw Unicode input without any .toLowerCase() mutation
              onChange?.(e.target.value, { isComposing: isComposingRef.current });
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              onChange?.(e.target.value, { isComposing: false, compositionEnded: true });
            }}
            onFocus={onFocus}
            onKeyDown={handleInputKeyDown}
            placeholder={placeholder}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            enterKeyHint="search"
            className="min-h-[40px] w-full flex-1 border-0 bg-transparent text-[15px] text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none"
          />

          {value && (
            <button
              type="button"
              onClick={() => {
                onClear?.();
                resolvedRef.current?.focus();
              }}
              aria-label="Clear search"
              data-testid="search-clear-btn"
              className="grid min-h-[44px] min-w-[44px] -mr-2 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X size={18} strokeWidth={2} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

export default SearchBar;

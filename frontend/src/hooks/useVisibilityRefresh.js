import { useEffect, useRef } from 'react';

const DEFAULT_STALE_MS = 30 * 1000;

/**
 * Refreshes active data when the user returns to the tab/app after `staleMs`
 * (via visibilitychange or window focus) or whenever the page is restored from
 * the browser back/forward cache (`pageshow` with `event.persisted === true`).
 *
 * Uses refs internally so callers never re-bind listeners unnecessarily.
 */
export function useVisibilityRefresh(
  onRefresh,
  { enabled = true, staleMs = DEFAULT_STALE_MS, lastUpdatedAt = 0 } = {}
) {
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const lastActivityRef = useRef(
    Number(lastUpdatedAt) > 0 ? Number(lastUpdatedAt) : Date.now()
  );

  useEffect(() => {
    if (Number(lastUpdatedAt) > 0 && Number(lastUpdatedAt) > lastActivityRef.current) {
      lastActivityRef.current = Number(lastUpdatedAt);
    }
  }, [lastUpdatedAt]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    const triggerIfStale = (reason, force = false) => {
      const now = Date.now();
      const elapsed = now - lastActivityRef.current;
      if (!force && elapsed < staleMs) {
        return;
      }
      lastActivityRef.current = now;
      if (typeof onRefreshRef.current === 'function') {
        onRefreshRef.current({ reason, elapsed, persisted: Boolean(force) });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerIfStale('visibilitychange', false);
      }
    };

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        triggerIfStale('focus', false);
      }
    };

    const handlePageShow = (event) => {
      if (event && event.persisted) {
        triggerIfStale('pageshow', true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [enabled, staleMs]);
}

export default useVisibilityRefresh;

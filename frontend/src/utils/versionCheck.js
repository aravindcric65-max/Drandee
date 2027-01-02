const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const MAIN_BUNDLE_REGEX = /\/(?:static\/js|assets)\/((?:main|index)[.-][^"'?#\s]+\.js)/;
const RELOAD_GUARD_KEY = 'drandee_version_reloaded_to';

let reloadTriggered = false;

/** Extract main entry bundle filename from `/assets/index-<hash>.js` or legacy `/static/js/main.<hash>.js`. */
export function extractMainBundleFilename(source) {
  if (!source) return null;
  const match = String(source).match(MAIN_BUNDLE_REGEX);
  return match ? match[1] : null;
}

const INITIAL_SCRIPT_BUNDLE =
  typeof document !== 'undefined' && document.currentScript
    ? extractMainBundleFilename(document.currentScript.src)
    : null;

/** Reset module guard (for unit tests). */
export function _resetVersionCheckGuard() {
  reloadTriggered = false;
}

/** Return the currently executing main bundle filename from Performance API or DOM script tags. */
export function getRunningBundleFilename() {
  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      const resources = performance.getEntriesByType('resource') || [];
      for (let i = 0; i < resources.length; i += 1) {
        const found = extractMainBundleFilename(resources[i]?.name);
        if (found) return found;
      }
    }
    if (INITIAL_SCRIPT_BUNDLE) return INITIAL_SCRIPT_BUNDLE;
    if (typeof document === 'undefined') return null;
    const direct =
      document.querySelector('script[type="module"][src*="/assets/index-"]') ||
      document.querySelector('script[src*="/static/js/main."]');
    if (direct) {
      const parsed = extractMainBundleFilename(direct.getAttribute('src') || direct.src);
      if (parsed) return parsed;
    }
    const scripts = document.scripts || [];
    for (let i = 0; i < scripts.length; i += 1) {
      const parsed = extractMainBundleFilename(scripts[i]?.getAttribute?.('src') || scripts[i]?.src);
      if (parsed) return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/** Reload once when tab is visible and this target version has not already triggered a reload. */
function reloadOnce(targetBundle, onReload) {
  if (reloadTriggered) return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    return false;
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === targetBundle) {
        return false;
      }
      window.sessionStorage.setItem(RELOAD_GUARD_KEY, targetBundle);
    }
  } catch {
    // Ignore storage restrictions
  }

  reloadTriggered = true;
  if (typeof onReload === 'function') {
    onReload();
  } else if (typeof window !== 'undefined' && window.location && typeof window.location.reload === 'function') {
    window.location.reload();
  }
  return true;
}

/** Check `/` HTML with no-store and reload once if a newer main bundle is live. */
export async function checkForUpdatedBundle({ onReload } = {}) {
  try {
    if (reloadTriggered) return false;
    if (typeof window === 'undefined' || typeof window.fetch !== 'function') return false;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;

    const currentBundle = getRunningBundleFilename();
    if (!currentBundle) return false;

    const res = await window.fetch('/', { cache: 'no-store' });
    if (!res || !res.ok) return false;

    const html = await res.text();
    const latestBundle = extractMainBundleFilename(html);
    if (!latestBundle || latestBundle === currentBundle) return false;

    return reloadOnce(latestBundle, onReload);
  } catch {
    return false;
  }
}

/**
 * Start silent background version checking every 15 minutes and on window focus.
 * Returns a cleanup function that stops the timer and removes listeners.
 */
export function startVersionCheck({ intervalMs = CHECK_INTERVAL_MS, onReload } = {}) {
  if (typeof window === 'undefined') return () => {};

  const runCheck = () => {
    checkForUpdatedBundle({ onReload });
  };

  const onVisibilityChange = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      runCheck();
    }
  };

  const timerId = window.setInterval(runCheck, intervalMs);
  window.addEventListener('focus', runCheck);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return () => {
    window.clearInterval(timerId);
    window.removeEventListener('focus', runCheck);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}

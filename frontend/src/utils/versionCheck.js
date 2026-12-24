const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const MAIN_BUNDLE_REGEX = /\/static\/js\/(main\.[^"'?#\s]+\.js)/;
const RELOAD_GUARD_KEY = 'drandee_version_reloaded_to';

let reloadTriggered = false;

/** Reset module guard (for unit tests). */
export function _resetVersionCheckGuard() {
  reloadTriggered = false;
}

/** Extract `/static/js/main.<hash>.js` filename (returns `main.<hash>.js` or null). */
export function extractMainBundleFilename(source) {
  if (!source) return null;
  const match = String(source).match(MAIN_BUNDLE_REGEX);
  return match ? match[1] : null;
}

/** Return the currently executing main bundle filename from the DOM script tag. */
export function getRunningBundleFilename() {
  if (typeof document === 'undefined') return null;
  const script = document.querySelector('script[src*="/static/js/main."]');
  if (!script) return null;
  return extractMainBundleFilename(script.getAttribute('src') || script.src);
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

  const timerId = window.setInterval(runCheck, intervalMs);
  window.addEventListener('focus', runCheck);

  return () => {
    window.clearInterval(timerId);
    window.removeEventListener('focus', runCheck);
  };
}

export const THEME_STORAGE_KEY = 'drandee-theme';
export const THEME_CHANGE_EVENT = 'drandee-theme-change';

const THEME_META_COLOR = {
  dark: '#121215',
  light: '#FFFFFF',
};

/** Normalize any input theme value to 'light' or 'dark' (defaults to 'dark'). */
export function normalizeTheme(value) {
  return value === 'light' ? 'light' : 'dark';
}

/** Read system theme preference ('light' or 'dark', defaults to 'dark' when matchMedia is unavailable). */
export function getSystemTheme() {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

/** Read persisted theme preference from localStorage (falling back to system preference when unset). */
export function getTheme() {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      return stored;
    }
  } catch {
    // Ignore storage access errors (e.g. private browsing restrictions)
  }
  return getSystemTheme();
}

/** Apply data-theme attribute and theme-color meta tag without modifying storage. */
export function applyTheme(theme) {
  const next = normalizeTheme(theme);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_META_COLOR[next]);
    }
  }
  return next;
}

/** Apply and persist theme preference to localStorage['drandee-theme']. */
export function setTheme(theme) {
  const next = applyTheme(theme);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage write errors
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme: next } }));
  }
  return next;
}

/** Toggle between 'dark' and 'light' themes and persist the result. */
export function toggleTheme() {
  return setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

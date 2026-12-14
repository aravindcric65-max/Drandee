/**
 * analytics.js — Drandee GA4 integration (consent-disabled by default)
 *
 * Rules enforced here
 * ───────────────────
 * • gtag.js is NEVER injected until setAnalyticsConsent(true) is called.
 * • No user IDs, emails, usernames, post IDs, search terms or tokens sent.
 * • Respects navigator.globalPrivacyControl and navigator.doNotTrack.
 * • Only fires on window.location.hostname === 'drandee.in'.
 * • Reads measurement ID from REACT_APP_GA_MEASUREMENT_ID; absent = no-op.
 * • consent/default is set before the config call (GA4 consent mode v2).
 */

const DEFAULT_PROD_MEASUREMENT_ID = 'G-7S2NKJGRNH';

let _envMeasurementId;
let _envNodeEnv;
try {
  _envMeasurementId = process.env.REACT_APP_GA_MEASUREMENT_ID;
  _envNodeEnv = process.env.NODE_ENV;
} catch (_) {}

const MEASUREMENT_ID = _envMeasurementId !== undefined
  ? _envMeasurementId
  : (_envNodeEnv === 'production' ? DEFAULT_PROD_MEASUREMENT_ID : '');

export const CONSENT_STORAGE_KEY = 'drandee_analytics_consent';
export const CONSENT_CHANGED_EVENT = 'drandee_analytics_consent_changed';

const isProdHost = () =>
  typeof window !== 'undefined' &&
  window.location.hostname === 'drandee.in';

const isOptedOut = () => {
  if (typeof navigator === 'undefined') return true;
  if (navigator.globalPrivacyControl === true) return true;
  if (navigator.doNotTrack === '1') return true;
  return false;
};

// ─── Consent state ────────────────────────────────────────────────────────────

let _consentGranted = false;
let _scriptInjected = false;

// ─── Route sanitizer ─────────────────────────────────────────────────────────

/**
 * ROUTE_MAP: each entry is [regex, sanitizedPath, pageTitle].
 * Query strings, hashes and dynamic segments are NEVER sent.
 */
const ROUTE_MAP = [
  [/^\/feed$/, '/feed', 'Feed'],
  [/^\/reels$/, '/reels', 'Reels'],
  [/^\/search$/, '/search', 'Search'],
  [/^\/profile$/, '/profile', 'Profile'],
  [/^\/profile\/\d+$/, '/profile/:id', 'Profile'],
  [/^\/u\/[^/]+$/, '/u/:username', 'Profile'],
  [/^\/creator\/\d+$/, '/u/:username', 'Profile'],
  [/^\/upload$/, '/upload', 'Upload'],
  [/^\/spotlight$/, '/spotlight', 'Spotlight'],
  [/^\/notifications$/, '/notifications', 'Notifications'],
  [/^\/settings(\/.*)?$/, '/settings', 'Settings'],
  [/^\/login$/, '/login', 'Login'],
  [/^\/tag\/[^/]+$/, '/tag/:tag', 'Hashtag'],
  [/^\/audio\/post\/\d+$/, '/audio/post/:id', 'Audio'],
  [/^\/audio\/\d+$/, '/audio/:id', 'Audio'],
  [/^\/v\/[^/]+$/, '/v/:id', 'Post'],
  [/^\/about$/, '/about', 'About'],
  [/^\/how-it-works$/, '/how-it-works', 'How It Works'],
  [/^\/creator-guidelines$/, '/creator-guidelines', 'Creator Guidelines'],
  [/^\/faq$/, '/faq', 'FAQ'],
  [/^\/terms$/, '/terms', 'Terms'],
  [/^\/privacy$/, '/privacy', 'Privacy'],
  [/^\/grievance$/, '/grievance', 'Grievance'],
  [/^\/support$/, '/support', 'Support'],
  [/^\/creator\/dashboard$/, '/creator/dashboard', 'Creator Dashboard'],
  [/^\/creator\/analytics$/, '/creator/analytics', 'Creator Analytics'],
  [/^\/creator\/top-posts$/, '/creator/top-posts', 'Creator Top Posts'],
  [/^\/creator\/audience$/, '/creator/audience', 'Creator Audience'],
  [/^\/$/, '/', 'Landing'],
];

export function sanitizePath(rawPath) {
  const clean = (rawPath || '/').split('?')[0].split('#')[0] || '/';
  for (const [pattern, path, title] of ROUTE_MAP) {
    if (pattern.test(clean)) return [path, title];
  }
  return ['/other', 'Other'];
}

// ─── Allowlists ───────────────────────────────────────────────────────────────

const ALLOWED_EVENT_NAMES = new Set([
  'page_view',
  'login',
  'sign_up',
  'post_published',
  'respect_post',
  'save_post',
  'comment_post',
  'follow_creator',
  'search_submitted',
  'video_view',
  'share',
  'onboarding_step_view',
  'onboarding_skip',
  'onboarding_complete',
]);

const ALLOWED_PARAM_KEYS = new Set([
  'page_location',
  'page_title',
  'page_referrer',
  'method',
  'content_type',
  'surface',
  'result',
  'results_bucket',
  'step',
]);

const PII_PATTERNS = [
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  /^\+?[\d\s\-().]{7,15}$/,
  /^https?:\/\//i,
  /^[a-zA-Z0-9+/]{20,}={0,2}$/,
  /\d{5,}/,
];

function sanitizeParamValue(v) {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase().slice(0, 40);
  for (const p of PII_PATTERNS) {
    if (p.test(s)) return null;
  }
  return s;
}

function sanitizeParams(params) {
  const out = {};
  for (const [k, v] of Object.entries(params || {})) {
    if (!ALLOWED_PARAM_KEYS.has(k)) continue;
    const sv = sanitizeParamValue(v);
    if (sv != null) out[k] = sv;
  }
  return out;
}

// ─── Script injection ─────────────────────────────────────────────────────────

function injectScript() {
  try {
    if (_scriptInjected) return;
    if (!MEASUREMENT_ID || !isProdHost()) return;
    _scriptInjected = true;

    window.dataLayer = window.dataLayer || [];
    // Only assign our stub if gtag is not already a function (e.g. a jest mock in tests)
    // eslint-disable-next-line prefer-rest-params
    if (typeof window.gtag !== 'function') {
      window.gtag = function gtag() { window.dataLayer.push(arguments); };
    }

    // Consent defaults BEFORE config (GA4 consent mode v2 requirement)
    window.gtag('consent', 'default', {
      ad_storage: 'denied',
      analytics_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      wait_for_update: 500,
    });

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
    document.head.appendChild(script);

    window.gtag('js', new Date());
    window.gtag('config', MEASUREMENT_ID, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
  } catch (_) {}
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function isBrowserOptedOut() {
  return isOptedOut();
}

function readStoredConsent() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (raw === 'granted' || raw === 'denied') return raw;
    return null;
  } catch (_) {
    return null;
  }
}

function writeStoredConsent(state) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (state === 'granted' || state === 'denied') {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, state);
    }
  } catch (_) {}
}

function emitConsentChanged() {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event(CONSENT_CHANGED_EVENT));
    }
  } catch (_) {}
}

export function getAnalyticsConsent() {
  if (isOptedOut()) return 'denied';
  return readStoredConsent();
}

export function hasAnalyticsConsent() {
  return getAnalyticsConsent() === 'granted';
}

export function initAnalyticsConsent() {
  try {
    if (isOptedOut()) {
      _consentGranted = false;
      return 'denied';
    }
    const stored = readStoredConsent();
    if (stored === 'granted') {
      setAnalyticsConsent(true, { persist: false });
      return 'granted';
    }
    _consentGranted = false;
    return stored;
  } catch (_) {
    return null;
  }
}

/**
 * setAnalyticsConsent(granted: boolean, options?: { persist?: boolean })
 *
 * Call with true when the user accepts; false to reject or withdraw.
 */
export function setAnalyticsConsent(granted, options = {}) {
  try {
    const { persist = true } = options;
    if (isOptedOut()) {
      _consentGranted = false;
      emitConsentChanged();
      return;
    }
    const wasGranted = _consentGranted;
    _consentGranted = Boolean(granted);
    if (persist) {
      writeStoredConsent(_consentGranted ? 'granted' : 'denied');
    }
    if (!MEASUREMENT_ID || !isProdHost()) {
      emitConsentChanged();
      return;
    }
    if (_consentGranted) {
      injectScript();
      if (typeof window.gtag === 'function') {
        window.gtag('consent', 'update', { analytics_storage: 'granted' });
      }
      if (!wasGranted) {
        const currentPath =
          typeof window !== 'undefined' && window.location && window.location.pathname
            ? window.location.pathname
            : '/';
        trackPageView(currentPath, null);
      }
    } else {
      if (typeof window.gtag === 'function') {
        window.gtag('consent', 'update', {
          ad_storage: 'denied',
          analytics_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
        });
      }
    }
    emitConsentChanged();
  } catch (_) {}
}

export function isTrackingActive() {
  return (
    Boolean(MEASUREMENT_ID) &&
    isProdHost() &&
    !isOptedOut() &&
    _consentGranted &&
    typeof window !== 'undefined' &&
    typeof window.gtag === 'function'
  );
}

export function trackPageView(pathname, prevPathname) {
  try {
    if (!isTrackingActive()) return;
    const [pageLoc, pageTitle] = sanitizePath(pathname);
    const params = { page_location: pageLoc, page_title: pageTitle };
    if (prevPathname) {
      const [prevLoc] = sanitizePath(prevPathname);
      params.page_referrer = prevLoc;
    }
    window.gtag('event', 'page_view', params);
  } catch (_) {}
}

export function trackEvent(name, params) {
  try {
    if (!isTrackingActive()) return;
    if (!ALLOWED_EVENT_NAMES.has(name)) return;
    const safe = sanitizeParams(params);
    window.gtag('event', name, safe);
  } catch (_) {}
}

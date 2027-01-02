/**
 * analytics.test.js — Unit tests for GA4 analytics helper
 *
 * Run: pushd C:\dev\Drandee\frontend && npx jest src/utils/analytics.test.js --env=jsdom
 * Or:  node --experimental-vm-modules node_modules/.bin/jest src/utils/analytics.test.js
 *
 * Tests:
 *  - sanitizePath: every route pattern
 *  - sanitizePath: query strings / hashes stripped
 *  - sanitizePath: unknown routes → /other
 *  - param allowlist: unknown keys dropped
 *  - PII rejection: email, phone, URL, token, long number
 *  - consent denied → no script injection, no dataLayer push
 *  - consent granted → exactly one config and one page_view per navigation
 *  - withdrawal → stops events
 *  - follow failure → no event (structural: trackEvent is a no-op when not active)
 */

// ── Reset module state between tests ──────────────────────────────────────────
// analytics.js uses module-level mutable state (_consentGranted, _scriptInjected).
// We use jest.resetModules() to get a fresh copy per test.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useNavigate } from 'react-router-dom';

jest.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    privacy: { isPrivate: false, showActivityStatus: true, allowDms: true, allowMentions: true },
    privacyLoaded: true,
    refreshSlice: jest.fn(() => Promise.resolve()),
    updatePrivacy: jest.fn(() => Promise.resolve({ success: true })),
  }),
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'test-uid' },
    loading: false,
    backendSyncStatus: 'ready',
    backendUser: { id: 1, onboardingCompleted: true },
    backendSyncError: null,
    retryBackendSync: jest.fn(),
  }),
}));
jest.mock('../utils/lazyWithRetry', () => ({
  lazyWithRetry: () => () => null,
  lazyNamedWithRetry: () => () => null,
}));
jest.mock('../components/ErrorBoundary', () => ({ children }) => children);
jest.mock('../components/BrandLoader', () => () => null);

function loadAnalytics() {
  jest.resetModules();
  return require('./analytics');
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function setTestLocation(loc) {
  if (typeof globalThis.__drandeeTestSetLocation === 'function') {
    globalThis.__drandeeTestSetLocation(loc);
    return;
  }
  delete window.location;
  window.location = loc;
}

function setupProdHost() {
  setTestLocation({ hostname: 'drandee.in' });
}

function setupLocalhostHost() {
  setTestLocation({ hostname: 'localhost' });
}

function setupEnv(id = 'G-TESTID') {
  process.env.VITE_GA_MEASUREMENT_ID = id;
}

function clearEnv() {
  delete process.env.VITE_GA_MEASUREMENT_ID;
}

// ── AppRoutes page_view deduplication & StrictMode ───────────────────────────
// Placed before loadAnalytics() describe blocks so AppRoutes shares the single React instance.

describe('AppRoutes page_view deduplication', () => {
  let prevActEnv;
  let container;
  let root;
  let AppRoutes;
  let setInitialAnalyticsConsent;

  beforeAll(() => {
    setupEnv();
    setInitialAnalyticsConsent = require('./analytics').setAnalyticsConsent;
    AppRoutes = require('../routes/AppRoutes').default;
  });

  afterAll(() => {
    clearEnv();
  });

  beforeEach(() => {
    prevActEnv = global.IS_REACT_ACT_ENVIRONMENT;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    setTestLocation({ hostname: 'drandee.in', pathname: '/about' });
    setupEnv();
    window.dataLayer = [];
    window.gtag = jest.fn((...args) => { window.dataLayer.push(args); });
    setInitialAnalyticsConsent(false);
    setInitialAnalyticsConsent(true);
    window.gtag.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    global.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    clearEnv();
  });

  test('StrictMode double effect emits only one page_view on mount', () => {
    const mountElement = (el) => root.render(el);
    act(() => {
      mountElement(
        <React.StrictMode>
          <MemoryRouter initialEntries={['/about']}>
            <AppRoutes />
          </MemoryRouter>
        </React.StrictMode>
      );
    });

    const pageViews = window.gtag.mock.calls.filter(c => c[1] === 'page_view');
    expect(pageViews.length).toBe(1);
    expect(pageViews[0][2]).toEqual({ page_location: '/about', page_title: 'About' });
  });

  test('profile-to-profile (/u/alice -> /u/bob) emits two events with sanitized /u/:username', () => {
    const mountElement = (el) => root.render(el);
    let navFn = null;
    const NavSpy = () => {
      navFn = useNavigate();
      return null;
    };

    act(() => {
      mountElement(
        <MemoryRouter initialEntries={['/u/alice']}>
          <NavSpy />
          <AppRoutes />
        </MemoryRouter>
      );
    });

    expect(window.gtag.mock.calls.filter(c => c[1] === 'page_view').length).toBe(1);

    // /u/alice -> /u/bob changes raw pathname, so a second event fires with sanitized /u/:username
    act(() => {
      navFn('/u/bob');
    });
    const pageViews = window.gtag.mock.calls.filter(c => c[1] === 'page_view');
    expect(pageViews.length).toBe(2);
    expect(pageViews[0][2].page_location).toBe('/u/:username');
    expect(pageViews[1][2].page_location).toBe('/u/:username');
    expect(pageViews[1][2].page_referrer).toBe('/u/:username');
    expect(JSON.stringify(pageViews)).not.toContain('alice');
    expect(JSON.stringify(pageViews)).not.toContain('bob');
  });

  test('query-only and hash-only changes (/search?q=a -> /search?q=b) emit no extra page_view', () => {
    const mountElement = (el) => root.render(el);
    let navFn = null;
    const NavSpy = () => {
      navFn = useNavigate();
      return null;
    };

    act(() => {
      mountElement(
        <MemoryRouter initialEntries={['/search?q=a']}>
          <NavSpy />
          <AppRoutes />
        </MemoryRouter>
      );
    });

    expect(window.gtag.mock.calls.filter(c => c[1] === 'page_view').length).toBe(1);

    act(() => {
      navFn('/search?q=b');
    });
    act(() => {
      navFn('/search?q=b#results');
    });

    const pageViews = window.gtag.mock.calls.filter(c => c[1] === 'page_view');
    expect(pageViews.length).toBe(1);
    expect(pageViews[0][2].page_location).toBe('/search');
  });
});

// ── Phase 3: Consent Banner, Settings Toggle, Persistence, Reload & GPC/DNT ──

describe('AnalyticsConsentBanner & PrivacyControls UI', () => {
  let prevActEnv;
  let container;
  let root;
  let AnalyticsConsentBanner;
  let PrivacyControls;
  let analyticsMod;
  let AppRoutes;
  let origDnt;
  let origGpc;

  beforeAll(() => {
    setupEnv();
    analyticsMod = require('./analytics');
    AnalyticsConsentBanner = require('../components/AnalyticsConsentBanner').default;
    PrivacyControls = require('../components/settings/SubPages/PrivacyControls').default;
    AppRoutes = require('../routes/AppRoutes').default;
  });

  afterAll(() => {
    clearEnv();
  });

  beforeEach(() => {
    prevActEnv = global.IS_REACT_ACT_ENVIRONMENT;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    origDnt = navigator.doNotTrack;
    origGpc = navigator.globalPrivacyControl;
    Object.defineProperty(navigator, 'doNotTrack', { value: 'unspecified', configurable: true });
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: false, configurable: true });
    window.localStorage.clear();
    setTestLocation({ hostname: 'drandee.in', pathname: '/feed' });
    window.dataLayer = [];
    window.gtag = jest.fn((...args) => { window.dataLayer.push(args); });
    document.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove());
    analyticsMod.setAnalyticsConsent(false, { persist: false });
    window.gtag.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    Object.defineProperty(navigator, 'doNotTrack', { value: origDnt, configurable: true });
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: origGpc, configurable: true });
    window.localStorage.clear();
    global.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
  });

  test('first visit shows banner, defaults analytics disabled, and rejects cleanly', () => {
    const mountElement = (el) => root.render(el);
    act(() => {
      mountElement(
        <MemoryRouter initialEntries={['/feed']}>
          <AnalyticsConsentBanner />
        </MemoryRouter>
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const rejectBtn = buttons.find((b) => b.textContent.includes('Reject Analytics'));
    const acceptBtn = buttons.find((b) => b.textContent.includes('Accept Analytics'));
    expect(rejectBtn).toBeTruthy();
    expect(acceptBtn).toBeTruthy();
    expect(analyticsMod.isTrackingActive()).toBe(false);
    expect(window.gtag.mock.calls.length).toBe(0);

    act(() => {
      rejectBtn.click();
    });

    expect(window.localStorage.getItem(analyticsMod.CONSENT_STORAGE_KEY)).toBe('denied');
    expect(analyticsMod.getAnalyticsConsent()).toBe('denied');
    expect(analyticsMod.isTrackingActive()).toBe(false);
    expect(window.gtag.mock.calls.filter((c) => c[0] === 'event').length).toBe(0);
    expect(container.querySelectorAll('button').length).toBe(0);
  });

  test('accepting enables tracking, emits single page_view, and survives reload + navigation without duplicates', () => {
    const mountElement = (el) => root.render(el);
    let navFn = null;
    const NavSpy = () => {
      navFn = useNavigate();
      return null;
    };

    act(() => {
      mountElement(
        <MemoryRouter initialEntries={['/feed']}>
          <NavSpy />
          <AppRoutes />
          <AnalyticsConsentBanner />
        </MemoryRouter>
      );
    });

    // Denied by default on first visit
    expect(window.gtag.mock.calls.filter((c) => c[1] === 'page_view').length).toBe(0);

    const acceptBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent.includes('Accept Analytics'));
    act(() => {
      acceptBtn.click();
    });

    expect(window.localStorage.getItem(analyticsMod.CONSENT_STORAGE_KEY)).toBe('granted');
    expect(window.gtag.mock.calls.filter((c) => c[1] === 'page_view').length).toBe(1);
    expect(container.querySelector('[data-testid="analytics-consent-banner"]')).toBeNull();

    // Subsequent route navigation emits exactly 1 more page_view
    act(() => {
      navFn('/reels');
    });
    const pageViews = window.gtag.mock.calls.filter((c) => c[1] === 'page_view');
    expect(pageViews.length).toBe(2);
    expect(pageViews[1][2].page_location).toBe('/reels');

    // Simulate reload: reset runtime state to denied, mount AppRoutes first then call initAnalyticsConsent()
    // (mirrors App parent useEffect running after child AppRoutes useEffect)
    analyticsMod.setAnalyticsConsent(false, { persist: false });
    window.gtag.mockClear();

    act(() => {
      mountElement(
        <MemoryRouter initialEntries={['/reels']}>
          <AppRoutes key="reload" />
        </MemoryRouter>
      );
    });
    act(() => {
      analyticsMod.initAnalyticsConsent();
    });

    const reloadPageViews = window.gtag.mock.calls.filter((c) => c[1] === 'page_view');
    expect(reloadPageViews.length).toBe(1);
    expect(reloadPageViews[0][2].page_location).toBe('/feed');
  });

  test('PrivacyControls Settings toggle changes stored preference and stops events when turned off', () => {
    const mountElement = (el) => root.render(el);
    window.localStorage.setItem(analyticsMod.CONSENT_STORAGE_KEY, 'denied');

    act(() => {
      mountElement(
        <MemoryRouter initialEntries={['/settings']}>
          <PrivacyControls />
        </MemoryRouter>
      );
    });

    const getUsageSwitch = () =>
      Array.from(container.querySelectorAll('button[role="switch"]'))[0];

    expect(getUsageSwitch().getAttribute('aria-checked')).toBe('false');

    // Toggle ON in Settings
    act(() => {
      getUsageSwitch().click();
    });
    expect(window.localStorage.getItem(analyticsMod.CONSENT_STORAGE_KEY)).toBe('granted');
    expect(getUsageSwitch().getAttribute('aria-checked')).toBe('true');

    window.gtag.mockClear();
    analyticsMod.trackEvent('login', { method: 'email' });
    expect(window.gtag.mock.calls.filter((c) => c[1] === 'login').length).toBe(1);

    // Toggle OFF in Settings
    act(() => {
      getUsageSwitch().click();
    });
    expect(window.localStorage.getItem(analyticsMod.CONSENT_STORAGE_KEY)).toBe('denied');
    expect(getUsageSwitch().getAttribute('aria-checked')).toBe('false');

    window.gtag.mockClear();
    analyticsMod.trackEvent('login', { method: 'email' });
    expect(window.gtag.mock.calls.filter((c) => c[1] === 'login').length).toBe(0);
  });

  test('GPC / Do Not Track hides banner, disables Settings toggle, and blocks tracking even if stored granted', () => {
    const mountElement = (el) => root.render(el);
    window.localStorage.setItem(analyticsMod.CONSENT_STORAGE_KEY, 'granted');
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });

    expect(analyticsMod.initAnalyticsConsent()).toBe('denied');
    expect(analyticsMod.getAnalyticsConsent()).toBe('denied');
    expect(analyticsMod.isTrackingActive()).toBe(false);

    act(() => {
      mountElement(
        <MemoryRouter initialEntries={['/settings']}>
          <AnalyticsConsentBanner />
          <PrivacyControls />
        </MemoryRouter>
      );
    });

    expect(container.querySelector('[data-testid="analytics-consent-banner"]')).toBeNull();
    const usageSwitch = Array.from(container.querySelectorAll('button[role="switch"]'))[0];
    expect(usageSwitch.disabled).toBe(true);
    expect(usageSwitch.getAttribute('aria-checked')).toBe('false');
  });
});

// ── sanitizePath ──────────────────────────────────────────────────────────────

describe('sanitizePath', () => {
  let sanitizePath;
  beforeEach(() => {
    ({ sanitizePath } = loadAnalytics());
  });

  const cases = [
    ['/feed',                 '/feed',               'Feed'],
    ['/reels',                '/reels',              'Reels'],
    ['/search',               '/search',             'Search'],
    ['/profile',              '/profile',            'Profile'],
    ['/profile/42',           '/profile/:id',        'Profile'],
    ['/u/alice',              '/u/:username',        'Profile'],
    ['/u/alice-123',          '/u/:username',        'Profile'],
    ['/creator/7',            '/u/:username',        'Profile'],
    ['/upload',               '/upload',             'Upload'],
    ['/spotlight',            '/spotlight',          'Spotlight'],
    ['/notifications',        '/notifications',      'Notifications'],
    ['/settings',             '/settings',           'Settings'],
    ['/settings/privacy',     '/settings',           'Settings'],
    ['/login',                '/login',              'Login'],
    ['/tag/dance',            '/tag/:tag',           'Hashtag'],
    ['/audio/post/34',        '/audio/post/:id',     'Audio'],
    ['/audio/99',             '/audio/:id',          'Audio'],
    ['/v/someId',             '/v/:id',              'Post'],
    ['/about',                '/about',              'About'],
    ['/how-it-works',         '/how-it-works',       'How It Works'],
    ['/terms',                '/terms',              'Terms'],
    ['/privacy',              '/privacy',            'Privacy'],
    ['/creator/dashboard',    '/creator/dashboard',  'Creator Dashboard'],
    ['/creator/analytics',    '/creator/analytics',  'Creator Analytics'],
    ['/',                     '/',                   'Landing'],
  ];

  test.each(cases)('sanitizePath(%s) → %s / %s', (input, expectedPath, expectedTitle) => {
    const [path, title] = sanitizePath(input);
    expect(path).toBe(expectedPath);
    expect(title).toBe(expectedTitle);
  });

  test('strips query string before matching', () => {
    const [path] = sanitizePath('/feed?tab=following');
    expect(path).toBe('/feed');
  });

  test('strips hash before matching', () => {
    const [path] = sanitizePath('/profile#stats');
    expect(path).toBe('/profile');
  });

  test('strips both query and hash', () => {
    const [path] = sanitizePath('/search?q=test#results');
    expect(path).toBe('/search');
  });

  test('unknown route → /other', () => {
    const [path, title] = sanitizePath('/some/random/path');
    expect(path).toBe('/other');
    expect(title).toBe('Other');
  });

  test('null/undefined → /', () => {
    const [path] = sanitizePath(null);
    expect(path).toBe('/');
  });
});

// ── param allowlist ───────────────────────────────────────────────────────────

describe('trackEvent param allowlist', () => {
  let trackEvent, setAnalyticsConsent;
  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.dataLayer = [];
    window.gtag = jest.fn((...args) => { window.dataLayer.push(args); });
    ({ trackEvent, setAnalyticsConsent } = loadAnalytics());
    setAnalyticsConsent(true);
  });
  afterEach(() => { clearEnv(); });

  test('unknown param keys are silently dropped', () => {
    trackEvent('login', { method: 'email', unknownKey: 'value', userId: 123 });
    const call = window.gtag.mock.calls.find(c => c[1] === 'login');
    expect(call).toBeTruthy();
    const params = call[2];
    expect(params).not.toHaveProperty('unknownKey');
    expect(params).not.toHaveProperty('userId');
    expect(params).toHaveProperty('method', 'email');
  });

  test('unknown event name is dropped', () => {
    const before = window.gtag.mock.calls.length;
    trackEvent('like_post', { surface: 'feed' }); // 'like' not in allowlist
    expect(window.gtag.mock.calls.length).toBe(before);
  });

  test('string values are lowercased and truncated to 40 chars', () => {
    // Use a string with hyphens so it does not match the base64 PII pattern
    const longSurface = 'Feed-And-Reels-And-Search-And-Trending-And-More';
    trackEvent('video_view', { surface: longSurface });
    const call = window.gtag.mock.calls.find(c => c[0] === 'event' && c[1] === 'video_view');
    expect(call).toBeTruthy();
    expect(call[2].surface.length).toBeLessThanOrEqual(40);
    expect(call[2].surface).toBe(call[2].surface.toLowerCase());
  });
});

// ── PII rejection ─────────────────────────────────────────────────────────────

describe('PII rejection', () => {
  let trackEvent, setAnalyticsConsent;
  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.gtag = jest.fn();
    ({ trackEvent, setAnalyticsConsent } = loadAnalytics());
    setAnalyticsConsent(true);
  });
  afterEach(() => { clearEnv(); });

  const piiCases = [
    ['email', 'user@example.com'],
    ['phone', '+1 800 555 1234'],
    ['url', 'https://drandee.in/profile'],
    ['long number', '12345678'],          // ≥5 digits
    ['base64 token', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9abc='],
  ];

  test.each(piiCases)('drops %s from param value', (_label, piiValue) => {
    trackEvent('login', { method: piiValue });
    const call = window.gtag.mock.calls.find(c => c[1] === 'login');
    // The 'method' key may be in the call but its value must not be the PII
    expect(call).toBeDefined();
    expect(call[2].method).toBeUndefined();
  });
});

// ── Consent denied → no script, no events ────────────────────────────────────

describe('consent denied (default)', () => {
  let trackEvent, trackPageView;
  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.dataLayer = [];
    window.gtag = jest.fn();
    ({ trackEvent, trackPageView } = loadAnalytics());
    // Note: setAnalyticsConsent is NOT called — stays denied
  });
  afterEach(() => { clearEnv(); });

  test('trackEvent is a no-op when consent is denied', () => {
    const before = window.gtag.mock.calls.length;
    trackEvent('login', { method: 'email' });
    expect(window.gtag.mock.calls.length).toBe(before);
  });

  test('trackPageView is a no-op when consent is denied', () => {
    const before = window.gtag.mock.calls.length;
    trackPageView('/feed', null);
    expect(window.gtag.mock.calls.length).toBe(before);
  });

  test('no script tag injected when consent is denied', () => {
    const scriptsBefore = document.querySelectorAll('script[src*="googletagmanager"]').length;
    // Even calling load function should not inject
    trackPageView('/feed');
    const scriptsAfter = document.querySelectorAll('script[src*="googletagmanager"]').length;
    expect(scriptsAfter).toBe(scriptsBefore);
  });
});

// ── Consent granted → config + page_view ─────────────────────────────────────

describe('consent granted', () => {
  let trackPageView, setAnalyticsConsent;
  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.dataLayer = [];
    window.gtag = jest.fn((...args) => { window.dataLayer.push(args); });
    ({ trackPageView, setAnalyticsConsent } = loadAnalytics());
    setAnalyticsConsent(true);
  });
  afterEach(() => { clearEnv(); });

  test('config call is made after consent granted', () => {
    const configCalls = window.gtag.mock.calls.filter(c => c[0] === 'config');
    expect(configCalls.length).toBeGreaterThanOrEqual(1);
    const configCall = configCalls[0];
    expect(configCall[1]).toBe('G-TESTID');
    expect(configCall[2].send_page_view).toBe(false);
    expect(configCall[2].allow_google_signals).toBe(false);
    expect(configCall[2].allow_ad_personalization_signals).toBe(false);
    expect(configCall[2]).not.toHaveProperty('restricted_data_processing');
  });

  test('exactly one page_view per navigation', () => {
    window.gtag.mockClear();
    trackPageView('/feed', null);
    const pageViewCalls = window.gtag.mock.calls.filter(c => c[1] === 'page_view');
    expect(pageViewCalls.length).toBe(1);
    expect(pageViewCalls[0][2].page_location).toBe('/feed');
    expect(pageViewCalls[0][2].page_title).toBe('Feed');
  });

  test('page_view sends sanitized page_referrer from previous path', () => {
    window.gtag.mockClear();
    trackPageView('/reels', '/feed');
    const call = window.gtag.mock.calls.find(c => c[1] === 'page_view');
    expect(call[2].page_referrer).toBe('/feed');
  });

  test('page_view does NOT send raw URL with query string', () => {
    window.gtag.mockClear();
    trackPageView('/search?q=secret', null);
    const call = window.gtag.mock.calls.find(c => c[1] === 'page_view');
    expect(call[2].page_location).toBe('/search'); // sanitized
    expect(JSON.stringify(call[2])).not.toContain('secret');
  });

  test('no document.title or document.referrer in page_view params', () => {
    window.gtag.mockClear();
    document.title = 'Secret Page Title';
    trackPageView('/feed', null);
    const call = window.gtag.mock.calls.find(c => c[1] === 'page_view');
    expect(JSON.stringify(call[2])).not.toContain('Secret Page Title');
    expect(call[2]).not.toHaveProperty('dr'); // GA4 referrer param
  });
});

// ── Localhost → no-op ─────────────────────────────────────────────────────────

describe('non-production host', () => {
  let trackEvent, setAnalyticsConsent;
  beforeEach(() => {
    setupLocalhostHost();
    setupEnv();
    window.gtag = jest.fn();
    ({ trackEvent, setAnalyticsConsent } = loadAnalytics());
    setAnalyticsConsent(true); // consent granted but host is wrong
  });
  afterEach(() => { clearEnv(); });

  test('no events on localhost even with consent', () => {
    trackEvent('login', { method: 'email' });
    // gtag may not even be properly set up on wrong host
    // but even if it is, trackEvent must be a no-op
    expect(window.gtag.mock.calls.filter(c => c[1] === 'login').length).toBe(0);
  });
});

// ── Consent withdrawal stops events ──────────────────────────────────────────

describe('consent withdrawal', () => {
  let trackEvent, setAnalyticsConsent;
  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.gtag = jest.fn();
    ({ trackEvent, setAnalyticsConsent } = loadAnalytics());
    setAnalyticsConsent(true);
  });
  afterEach(() => { clearEnv(); });

  test('after withdrawal, no further events are fired', () => {
    setAnalyticsConsent(false);
    const before = window.gtag.mock.calls.filter(c => c[1] === 'login').length;
    trackEvent('login', { method: 'email' });
    expect(window.gtag.mock.calls.filter(c => c[1] === 'login').length).toBe(before);
  });

  test('withdrawal calls gtag consent update with denied', () => {
    setAnalyticsConsent(false);
    const updateCalls = window.gtag.mock.calls.filter(c => c[0] === 'consent' && c[1] === 'update');
    const lastUpdate = updateCalls[updateCalls.length - 1];
    expect(lastUpdate).toBeTruthy();
    expect(lastUpdate[2].analytics_storage).toBe('denied');
  });
});

// ── Missing env var → no-op ───────────────────────────────────────────────────

describe('missing VITE_GA_MEASUREMENT_ID', () => {
  let trackEvent, setAnalyticsConsent;
  beforeEach(() => {
    setupProdHost();
    clearEnv(); // no measurement ID
    window.localStorage.clear();
    window.gtag = jest.fn();
    ({ trackEvent, setAnalyticsConsent } = loadAnalytics());
    setAnalyticsConsent(true);
  });

  test('no events when measurement ID is absent', () => {
    const before = window.gtag.mock.calls.length;
    trackEvent('login', { method: 'email' });
    expect(window.gtag.mock.calls.length).toBe(before);
  });

  test('defaults to G-7S2NKJGRNH in production when env var is omitted', () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const { setAnalyticsConsent: setProdConsent } = loadAnalytics();
      setProdConsent(true);
      const configCall = window.gtag.mock.calls.find((c) => c[0] === 'config');
      expect(configCall).toBeTruthy();
      expect(configCall[1]).toBe('G-7S2NKJGRNH');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});

// ── follow_creator: only on success ──────────────────────────────────────────

describe('follow_creator event (structural)', () => {
  // This tests the structural contract: trackEvent is a no-op before consent.
  // The full follow-success path is tested via UserContext integration tests.
  let trackEvent;
  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.gtag = jest.fn();
    ({ trackEvent } = loadAnalytics());
    // Intentionally NOT calling setAnalyticsConsent(true) for the "denied" case
  });
  afterEach(() => { clearEnv(); });

  test('trackEvent(follow_creator) is no-op when consent is denied', () => {
    const before = window.gtag.mock.calls.length;
    trackEvent('follow_creator', { surface: 'profile' });
    expect(window.gtag.mock.calls.length).toBe(before);
  });
});

// ── Late consent fires single sanitized page_view for current location ───────

describe('consent granted late', () => {
  let setAnalyticsConsent;
  beforeEach(() => {
    setTestLocation({ hostname: 'drandee.in', pathname: '/search', search: '?q=secret' });
    setupEnv();
    window.dataLayer = [];
    window.gtag = jest.fn((...args) => { window.dataLayer.push(args); });
    ({ setAnalyticsConsent } = loadAnalytics());
  });
  afterEach(() => { clearEnv(); });

  test('emits exactly one sanitized page_view for current location when consent granted late', () => {
    expect(window.gtag.mock.calls.filter(c => c[1] === 'page_view').length).toBe(0);

    setAnalyticsConsent(true);
    const pageViewsAfterFirst = window.gtag.mock.calls.filter(c => c[1] === 'page_view');
    expect(pageViewsAfterFirst.length).toBe(1);
    expect(pageViewsAfterFirst[0][2]).toEqual({
      page_location: '/search',
      page_title: 'Search',
    });

    // Repeated call while already granted does not duplicate initial page_view
    setAnalyticsConsent(true);
    expect(window.gtag.mock.calls.filter(c => c[1] === 'page_view').length).toBe(1);
  });
});

// ── try/catch safety: throwing window.gtag never propagates ──────────────────

describe('try/catch safety', () => {
  let setAnalyticsConsent, trackPageView, trackEvent;
  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.dataLayer = [];
    window.gtag = jest.fn(() => {
      throw new Error('gtag failure');
    });
    ({ setAnalyticsConsent, trackPageView, trackEvent } = loadAnalytics());
  });
  afterEach(() => { clearEnv(); });

  test('throwing window.gtag does not propagate from consent, page_view, or trackEvent', () => {
    expect(() => setAnalyticsConsent(true)).not.toThrow();
    expect(() => trackPageView('/feed', '/')).not.toThrow();
    expect(() => trackEvent('login', { method: 'email' })).not.toThrow();
    expect(() => setAnalyticsConsent(false)).not.toThrow();
  });
});

// ── onboarding events: consent gate, allowlist & PII stripping ────────────────

describe('onboarding GA4 events & sanitized step param', () => {
  let setAnalyticsConsent, trackEvent;

  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.dataLayer = [];
    window.gtag = jest.fn((...args) => { window.dataLayer.push(args); });
    ({ setAnalyticsConsent, trackEvent } = loadAnalytics());
  });

  afterEach(() => { clearEnv(); });

  test('onboarding events are blocked before consent and emitted with sanitized step only after consent', () => {
    trackEvent('onboarding_step_view', { step: 'username' });
    trackEvent('onboarding_skip', { step: 'profile' });
    trackEvent('onboarding_complete', { step: 'creators' });
    expect(window.gtag.mock.calls.filter((c) => c[0] === 'event').length).toBe(0);

    setAnalyticsConsent(true);
    window.gtag.mockClear();

    trackEvent('onboarding_step_view', {
      step: 'USERNAME',
      username: 'should_strip',
      bio: 'secret bio',
      userId: 99,
    });
    trackEvent('onboarding_skip', { step: 'profile' });
    trackEvent('onboarding_complete', { step: 'creators' });
    // PII inside step param must be rejected
    trackEvent('onboarding_step_view', { step: 'user@example.com' });

    const eventCalls = window.gtag.mock.calls.filter((c) => c[0] === 'event');
    expect(eventCalls).toEqual([
      ['event', 'onboarding_step_view', { step: 'username' }],
      ['event', 'onboarding_skip', { step: 'profile' }],
      ['event', 'onboarding_complete', { step: 'creators' }],
      ['event', 'onboarding_step_view', {}],
    ]);
  });
});

// ── post_published & search_submitted allowlist + PII stripping ──────────────

describe('post_published and search_submitted allowlists', () => {
  let setAnalyticsConsent, trackEvent;

  beforeEach(() => {
    setupProdHost();
    setupEnv();
    window.dataLayer = [];
    window.gtag = jest.fn((...args) => { window.dataLayer.push(args); });
    ({ setAnalyticsConsent, trackEvent } = loadAnalytics());
  });

  afterEach(() => { clearEnv(); });

  test('post_published and search_submitted are blocked before consent and allow only sanitized content_type / results_bucket after consent', () => {
    trackEvent('post_published', { content_type: 'video' });
    trackEvent('search_submitted', { results_bucket: '1-9' });
    expect(window.gtag.mock.calls.filter((c) => c[0] === 'event').length).toBe(0);

    setAnalyticsConsent(true);
    window.gtag.mockClear();

    trackEvent('post_published', { content_type: 'image', postId: 42, caption: 'private' });
    trackEvent('post_published', { content_type: 'text' });
    trackEvent('search_submitted', {
      results_bucket: '10+',
      q: 'secret search query',
      query: 'another secret',
      term: 'username_lookup',
    });

    const eventCalls = window.gtag.mock.calls.filter((c) => c[0] === 'event');
    expect(eventCalls).toEqual([
      ['event', 'post_published', { content_type: 'image' }],
      ['event', 'post_published', { content_type: 'text' }],
      ['event', 'search_submitted', { results_bucket: '10+' }],
    ]);
  });
});

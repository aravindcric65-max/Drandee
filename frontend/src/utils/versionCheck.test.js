import {
  checkForUpdatedBundle,
  startVersionCheck,
  _resetVersionCheckGuard,
  extractMainBundleFilename,
} from './versionCheck';

describe('versionCheck silent auto-update', () => {
  let scriptEl;
  let origFetch;
  let visibilityState;

  beforeEach(() => {
    _resetVersionCheckGuard();
    window.sessionStorage.clear();
    origFetch = window.fetch;
    visibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    });
    scriptEl = document.createElement('script');
    scriptEl.setAttribute('src', '/static/js/main.aaa11111.js');
    document.head.appendChild(scriptEl);
  });

  afterEach(() => {
    scriptEl?.remove();
    window.fetch = origFetch;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('extractMainBundleFilename parses relative and absolute paths', () => {
    expect(extractMainBundleFilename('/static/js/main.1a2b3c4d.js')).toBe('main.1a2b3c4d.js');
    expect(extractMainBundleFilename('https://drandee.in/static/js/main.99ff0011.js')).toBe('main.99ff0011.js');
    expect(extractMainBundleFilename('<script defer="defer" src="/static/js/main.deadbeef.js"></script>')).toBe('main.deadbeef.js');
  });

  test('does not reload when remote bundle matches running bundle', async () => {
    const reloadSpy = jest.fn();
    window.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '<script src="/static/js/main.aaa11111.js"></script>',
    });

    const reloaded = await checkForUpdatedBundle({ onReload: reloadSpy });
    expect(window.fetch).toHaveBeenCalledWith('/', { cache: 'no-store' });
    expect(reloaded).toBe(false);
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  test('reloads once when remote bundle differs and document is visible, then blocks repeat reloads even across guard reset', async () => {
    const reloadSpy = jest.fn();
    window.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '<script src="/static/js/main.bbb22222.js"></script>',
    });

    const first = await checkForUpdatedBundle({ onReload: reloadSpy });
    const second = await checkForUpdatedBundle({ onReload: reloadSpy });

    // Even if module state were recreated after reload with the same target hash persisted in sessionStorage
    _resetVersionCheckGuard();
    const third = await checkForUpdatedBundle({ onReload: reloadSpy });

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(third).toBe(false);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  test('detects running bundle from Performance resource entries when DOM script tag is absent', async () => {
    scriptEl.remove();
    const origGetEntriesByType = performance.getEntriesByType;
    performance.getEntriesByType = jest.fn(() => [
      { name: 'https://drandee.in/static/js/main.perf1234.js' },
    ]);
    const reloadSpy = jest.fn();
    window.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '<script src="/static/js/main.next5678.js"></script>',
    });

    try {
      const reloaded = await checkForUpdatedBundle({ onReload: reloadSpy });
      expect(reloaded).toBe(true);
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    } finally {
      performance.getEntriesByType = origGetEntriesByType;
    }
  });

  test('skips reload when tab is hidden', async () => {
    visibilityState = 'hidden';
    const reloadSpy = jest.fn();
    window.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '<script src="/static/js/main.ccc33333.js"></script>',
    });

    const reloaded = await checkForUpdatedBundle({ onReload: reloadSpy });
    expect(reloaded).toBe(false);
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  test('triggers on 15m interval and window focus, and cleans up on unmount', async () => {
    jest.useFakeTimers();
    const reloadSpy = jest.fn();
    window.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '<script src="/static/js/main.aaa11111.js"></script>',
    });

    const stop = startVersionCheck({ onReload: reloadSpy });

    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();
    expect(window.fetch).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(15 * 60 * 1000);
    await Promise.resolve();
    expect(window.fetch).toHaveBeenCalledTimes(2);

    stop();
    window.dispatchEvent(new Event('focus'));
    jest.advanceTimersByTime(15 * 60 * 1000);
    expect(window.fetch).toHaveBeenCalledTimes(2);
  });

  test('is silent and returns false on network errors or missing script tag', async () => {
    scriptEl.remove();
    window.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    await expect(checkForUpdatedBundle({ onReload: jest.fn() })).resolves.toBe(false);
  });
});

import { renderHook } from '@testing-library/react';
import { useVisibilityRefresh } from './useVisibilityRefresh';

describe('useVisibilityRefresh', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('skips refresh before stale window and triggers after >= 30s', () => {
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const onRefresh = jest.fn();

    renderHook(() => useVisibilityRefresh(onRefresh, { enabled: true, staleMs: 30_000 }));

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    // Return within 5s -> skip
    now += 5_000;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onRefresh).not.toHaveBeenCalled();

    // Return at +35s -> refresh
    now += 30_000;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: 'visibilitychange' })
    );

    // Rapid focus right after refresh -> debounced by lastActivityRef
    window.dispatchEvent(new Event('focus'));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // Wait >= 30s and focus -> refresh
    now += 31_000;
    window.dispatchEvent(new Event('focus'));
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(onRefresh).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: 'focus' })
    );
  });

  test('always refreshes immediately on bfcache pageshow when persisted is true', () => {
    let now = 2_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const onRefresh = jest.fn();

    renderHook(() => useVisibilityRefresh(onRefresh, { enabled: true, staleMs: 30_000 }));

    now += 500;
    const evt = new Event('pageshow');
    Object.defineProperty(evt, 'persisted', { value: true });
    window.dispatchEvent(evt);

    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: 'pageshow', persisted: true })
    );
  });
});

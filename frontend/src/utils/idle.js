/**
 * Schedule non-critical background work during browser idle periods.
 * Returns a cancellation callback cleanly on both idleCallback and timeout fallbacks.
 */
export function scheduleIdleTask(callback, timeoutMs = 1500) {
  if (typeof window === 'undefined') return () => {};
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(() => callback(), { timeout: timeoutMs });
    return () => {
      if (typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(id);
      }
    };
  }
  const timerId = window.setTimeout(() => callback(), Math.min(timeoutMs, 250));
  return () => window.clearTimeout(timerId);
}

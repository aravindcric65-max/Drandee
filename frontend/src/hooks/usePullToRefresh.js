import { useEffect, useRef, useState } from 'react';

/**
 * Attaches hold/release swipe-down pull-to-refresh touch logic to a scrollable container ref.
 * Tracks container mount transitions (e.g., when transitioning from a loading skeleton)
 * and triggers `onRefresh` either when pulled past `THRESHOLD` and held for `HOLD_MS`,
 * or when pulled past `THRESHOLD` and released.
 *
 * @param {React.RefObject} containerRef - ref of the scrollable container
 * @param {() => void} onRefresh - callback when pull threshold is held or released
 * @param {boolean} [enabled=true] - enable/disable listener (e.g., active tab only)
 * @param {{ canPull?: () => boolean }} [options]
 */
export function usePullToRefresh(containerRef, onRefresh, enabled = true, options = {}) {
  const startYRef = useRef(0);
  const startXRef = useRef(0);
  const isPullingRef = useRef(false);
  const triggeredHoldRef = useRef(false);
  const holdTimerRef = useRef(null);
  const indicatorRef = useRef(null);
  const canPullRef = useRef(options.canPull);
  const onRefreshRef = useRef(onRefresh);
  const [targetEl, setTargetEl] = useState(null);

  canPullRef.current = options.canPull;
  onRefreshRef.current = onRefresh;

  // Keep targetEl synchronized when container mounts/unmounts (e.g. after FeedSkeleton)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const cur = containerRef?.current || null;
    if (cur !== targetEl) setTargetEl(cur);
  });

  useEffect(() => {
    if (!enabled) return;
    const el = targetEl || containerRef?.current;
    if (!el) return;

    const THRESHOLD = 68;
    const MAX_VISUAL = 84;
    const HOLD_MS = 450;

    const resetIndicator = () => {
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (indicatorRef.current) {
        indicatorRef.current.style.transform = 'translateY(0px)';
        indicatorRef.current.style.opacity = '0';
        indicatorRef.current.dataset.pullState = 'idle';
      }
    };

    const onTouchStart = (e) => {
      const canPullNow = canPullRef.current ? canPullRef.current() : el.scrollTop <= 2;
      if (!canPullNow || !e.touches?.[0]) return;
      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      isPullingRef.current = true;
      triggeredHoldRef.current = false;
    };

    const onTouchMove = (e) => {
      if (!isPullingRef.current || !e.touches?.[0]) return;
      const dy = e.touches[0].clientY - startYRef.current;
      const dx = e.touches[0].clientX - startXRef.current;

      // Cancel if upward scroll or predominantly horizontal gesture (e.g. carousel swipe)
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) * 1.15) {
        isPullingRef.current = false;
        resetIndicator();
        return;
      }

      const visual = Math.min(dy * 0.5, MAX_VISUAL);
      if (indicatorRef.current) {
        indicatorRef.current.style.transform = `translateY(${visual}px)`;
        indicatorRef.current.style.opacity = String(Math.min(1, dy / THRESHOLD));
        indicatorRef.current.dataset.pullState = dy >= THRESHOLD ? 'ready' : 'pulling';
      }

      // Hold swipe-down past threshold triggers refresh cleanly even before finger lifts
      if (dy >= THRESHOLD && !triggeredHoldRef.current && !holdTimerRef.current) {
        holdTimerRef.current = setTimeout(() => {
          holdTimerRef.current = null;
          if (!isPullingRef.current) return;
          triggeredHoldRef.current = true;
          isPullingRef.current = false;
          if (indicatorRef.current) {
            indicatorRef.current.dataset.pullState = 'refreshing';
          }
          resetIndicator();
          onRefreshRef.current?.();
        }, HOLD_MS);
      } else if (dy < THRESHOLD && holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    };

    const onTouchEnd = (e) => {
      if (!isPullingRef.current) return;
      const dy = (e.changedTouches?.[0]?.clientY ?? startYRef.current) - startYRef.current;
      const alreadyTriggered = triggeredHoldRef.current;
      isPullingRef.current = false;
      triggeredHoldRef.current = false;
      resetIndicator();
      if (!alreadyTriggered && dy >= THRESHOLD) {
        onRefreshRef.current?.();
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', resetIndicator, { passive: true });

    return () => {
      resetIndicator();
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', resetIndicator);
    };
  }, [targetEl, containerRef, enabled]);

  return indicatorRef;
}

import { useEffect, useRef } from 'react';

/**
 * Attaches pull-to-refresh touch logic to a scrollable container ref.
 * Returns a ref to attach to the visual indicator element.
 *
 * @param {React.RefObject} containerRef - ref of the scrollable div
 * @param {() => void} onRefresh - called when pull distance >= THRESHOLD and finger lifts
 * @param {boolean} [enabled=true] - set false to disable (e.g. on Reels)
 */
export function usePullToRefresh(containerRef, onRefresh, enabled = true) {
  const startYRef = useRef(0);
  const isPullingRef = useRef(false);
  const indicatorRef = useRef(null);

  useEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;

    const THRESHOLD = 60;
    const MAX_VISUAL = 80;

    const onTouchStart = (e) => {
      if (el.scrollTop !== 0) return;
      const touch = e.touches[0];
      if (touch.clientY > 300) return; // only near top of viewport
      startYRef.current = touch.clientY;
      isPullingRef.current = true;
    };

    const onTouchMove = (e) => {
      if (!isPullingRef.current) return;
      const delta = e.touches[0].clientY - startYRef.current;
      if (delta <= 0) { isPullingRef.current = false; return; }
      const visual = Math.min(delta * 0.5, MAX_VISUAL);
      if (indicatorRef.current) {
        indicatorRef.current.style.transform = `translateY(${visual}px)`;
        indicatorRef.current.style.opacity = String(Math.min(1, delta / THRESHOLD));
      }
    };

    const onTouchEnd = (e) => {
      if (!isPullingRef.current) return;
      const delta = e.changedTouches[0].clientY - startYRef.current;
      isPullingRef.current = false;
      if (indicatorRef.current) {
        indicatorRef.current.style.transform = 'translateY(0px)';
        indicatorRef.current.style.opacity = '0';
      }
      if (delta >= THRESHOLD) onRefresh();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, [containerRef, onRefresh, enabled]);

  return indicatorRef;
}

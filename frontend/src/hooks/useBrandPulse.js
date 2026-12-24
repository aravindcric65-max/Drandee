import { useState, useEffect } from 'react';

/**
 * useBrandPulse — drives the gentle loader pulse class (scale 0.96-1.0, opacity)
 * in one place while respecting prefers-reduced-motion.
 */
export function useBrandPulse(enabled = true) {
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReducedMotion(Boolean(e.matches));
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(onChange);
      return () => mq.removeListener(onChange);
    }
    return undefined;
  }, []);

  const isPulsing = Boolean(enabled && !reducedMotion);
  return {
    isPulsing,
    pulseClassName: isPulsing ? 'brand-loader-mark' : '',
  };
}

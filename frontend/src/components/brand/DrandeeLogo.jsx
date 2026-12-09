import React, { useId, useRef, useState, useEffect, useLayoutEffect } from 'react';

const PLAY_TRIANGLE_RED = '#FF073A';

function readDarkThemeState() {
  if (typeof document === 'undefined') return true;
  const root = document.documentElement;
  const attr = root.getAttribute('data-theme');
  if (attr === 'light') return false;
  if (attr === 'dark') return true;
  return root.classList.contains('dark');
}

function parsePixelSize(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const m = val.trim().match(/^(\d+(?:\.\d+)?)px$/i);
    if (m) return parseFloat(m[1]);
  }
  return null;
}

/**
 * DrandeeLogo — official D mark.
 * uid: useId() with colons stripped - collision-safe across multiple instances.
 * currentColor: adapts to parent color (data-theme dark/light via CSS vars).
 * Gradient accent stroke is always brand cyan violet (#00F0FF -> #8A2BE2).
 * Play triangle is hardcoded #FF073A with SVG neon glow only in dark mode (or glow={true}) at >= 40px rendered size.
 */
const DrandeeLogo = ({ className = "w-8 h-8 text-zinc-900 dark:text-white", style = {}, glow }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `drandeeGrad-${uid}`;
  const filterId = `drandeePlayGlow-${uid}`;
  const svgRef = useRef(null);

  const [isDarkTheme, setIsDarkTheme] = useState(readDarkThemeState);
  const [renderedLargeEnough, setRenderedLargeEnough] = useState(() => {
    const w = parsePixelSize(style?.width);
    const h = parsePixelSize(style?.height);
    if (w !== null && h !== null) return w >= 40 && h >= 40;
    return false;
  });

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const updateTheme = () => setIsDarkTheme(readDarkThemeState());
    updateTheme();
    const observer = new MutationObserver(updateTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setRenderedLargeEnough(rect.width >= 40 && rect.height >= 40);
      } else {
        const w = parsePixelSize(style?.width);
        const h = parsePixelSize(style?.height);
        setRenderedLargeEnough(w !== null && h !== null ? (w >= 40 && h >= 40) : false);
      }
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [className, style?.width, style?.height]);

  const shouldGlow = renderedLargeEnough && (glow === true || (glow !== false && isDarkTheme));

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 100 100"
      className={className}
      style={style}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="23" y1="28" x2="23" y2="72">
          <stop offset="0%" stopColor="#00F0FF" />
          <stop offset="100%" stopColor="#8A2BE2" />
        </linearGradient>
        {shouldGlow && (
          <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="blurInner" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blurOuter" />
            <feMerge>
              <feMergeNode in="blurOuter" />
              <feMergeNode in="blurInner" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        )}
      </defs>

      {/* Thin outer echo */}
      <path
        d="M 32 10 L 48 10 C 72 10 90 27 90 50 C 90 73 72 90 48 90 L 32 90"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeOpacity="0.85"
        strokeLinecap="round"
        fill="none"
      />

      {/* D frame - left spine at x=13 */}
      <path
        d="M 32 18 L 50 18 C 70 18 82 32 82 50 C 82 68 70 82 50 82 L 32 82 C 20 82 13 74 13 62 L 13 38 C 13 26 20 18 32 18 Z M 36 34 L 48 34 C 58 34 64 41 64 50 C 64 59 58 66 48 66 L 36 66 C 32 66 30 64 30 60 L 30 40 C 30 36 32 34 36 34 Z"
        fill="currentColor"
        fillRule="evenodd"
      />

      {/* Brand gradient accent stroke */}
      <path
        d="M 23 28 L 23 72"
        stroke={`url(#${gradId})`}
        strokeWidth="7"
        strokeLinecap="round"
        fill="none"
      />

      {/* Play triangle */}
      <path
        d="M 41 39 L 56 50 L 41 61 Z"
        fill={PLAY_TRIANGLE_RED}
        stroke={PLAY_TRIANGLE_RED}
        strokeWidth="1.5"
        strokeLinejoin="round"
        filter={shouldGlow ? `url(#${filterId})` : undefined}
      />
    </svg>
  );
};

export default DrandeeLogo;

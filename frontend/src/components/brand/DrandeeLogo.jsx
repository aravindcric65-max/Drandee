import React, { useId } from 'react';

/**
 * DrandeeLogo — official D mark.
 * gradId: useId() with colons stripped - collision-safe across multiple instances.
 * currentColor: adapts to parent color (data-theme dark/light via CSS vars).
 * Gradient accent stroke is always brand cyan violet.
 */
const DrandeeLogo = ({ className = "w-8 h-8 text-zinc-900 dark:text-white", style = {} }) => {
  const gradId = useId().replace(/:/g, '');

  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      style={style}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#00F0FF" />
          <stop offset="100%" stopColor="#8A2BE2" />
        </linearGradient>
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
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export default DrandeeLogo;

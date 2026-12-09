import React, { useId } from 'react';

/**
 * DrandeeLogo — the "D" mark.
 *
 * Uses useId() so each instance gets a unique gradient id — safe
 * when multiple logos appear on the same page (Navbar + splash).
 *
 * Color: uses currentColor for the D letterform and outer echo
 * so the logo adapts automatically to `color: var(--text-primary)`
 * set on a parent element (works with both data-theme="dark" and light).
 * The gradient inner curve is always the brand cyan→violet.
 */
const DrandeeLogo = ({ className = "w-8 h-8", style = {} }) => {
  const uid = useId();
  const gradId = `dg-${uid}`.replace(/:/g, '');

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

      {/* Thin outer echo — uses currentColor */}
      <path
        d="M 30 6 L 48 6 C 75 6 94 25 94 50 C 94 75 75 94 48 94 L 30 94"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />

      {/* Thick D letterform — uses currentColor */}
      <path
        d="M 32 12 L 50 12 C 72 12 86 28 86 50 C 86 72 72 88 50 88 L 32 88 C 18 88 10 78 10 64 L 10 36 C 10 22 18 12 32 12 Z M 36 34 L 46 34 C 56 34 62 40 62 50 C 62 60 56 66 46 66 L 36 66 C 32 66 30 64 30 60 L 30 40 C 30 36 32 34 36 34 Z"
        fill="currentColor"
        fillRule="evenodd"
      />

      {/* Brand gradient inner curve — always cyan→violet */}
      <path
        d="M 40 20 C 28 20 24 30 24 42 L 24 58 C 24 70 28 80 40 80"
        stroke={`url(#${gradId})`}
        strokeWidth="8"
        strokeLinecap="round"
      />

      {/* Play triangle — uses currentColor */}
      <path d="M 42 38 L 58 50 L 42 62 Z" fill="currentColor" />
    </svg>
  );
};

export default DrandeeLogo;

import React, { useId } from 'react';

const svgI = (path, w = 24, stroke = 'rgba(255,255,255,0.88)') => (
  <svg width={w} height={w} viewBox="0 0 24 24" fill="none">
    <path d={path} stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export { svgI };

export const EyeIcon = ({ w = 14, stroke = 'currentColor' }) => (
  <svg width={w} height={w} viewBox="0 0 24 24" fill="none">
    <path d="M21.257 10.962c.47.62.47 1.457 0 2.076C19.725 15.075 16.096 18 12 18s-7.725-2.925-9.257-4.962a1.65 1.65 0 010-2.076C4.275 8.925 7.904 6 12 6s7.725 2.925 9.257 4.962z" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12 15a3 3 0 100-6 3 3 0 000 6z" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const SearchIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <circle cx="11" cy="11" r="7" stroke="rgba(255,255,255,0.9)" strokeWidth="1.8" />
    <path d="M16.5 16.5L21 21" stroke="rgba(255,255,255,0.9)" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const CommentIcon = ({ size = 24, filled = false, strokeWidth = 2.6, testId }) => (
  <svg
    width={size}
    height={size}
    data-testid={testId}
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    aria-hidden="true"
  >
    {filled ? (
      <path
        d="M12 3C6.48 3 2 6.92 2 11.75c0 2.04.86 3.92 2.31 5.38-.23 1.38-.82 2.71-1.74 3.74a.5.5 0 0 0 .37.83c2.2 0 4.2-.75 5.76-1.88 1.03.32 2.14.48 3.3.48 5.52 0 10-3.82 10-8.55S17.52 3 12 3z"
        stroke="none"
      />
    ) : (
      <path
        d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )}
  </svg>
);

export const ShareIcon = ({ size = 24, filled = false, strokeWidth = 2.6, testId }) => {
  if (filled) {
    return (
      <svg
        width={size}
        height={size}
        data-testid={testId}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <path
          d="M14 4.5L22 10.5L14 16.5V13C8.5 13 5 14.8 2.5 19.5C3.6 12.8 7.5 8 14 8V4.5Z"
          stroke="none"
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} data-testid={testId} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="18" cy="5" r="3" stroke="currentColor" strokeWidth={strokeWidth} />
      <circle cx="6" cy="12" r="3" stroke="currentColor" strokeWidth={strokeWidth} />
      <circle cx="18" cy="19" r="3" stroke="currentColor" strokeWidth={strokeWidth} />
      <line x1="8.6" y1="13.5" x2="15.4" y2="17.5" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" />
      <line x1="15.4" y1="6.5" x2="8.6" y2="10.5" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" />
    </svg>
  );
};

export const BookmarkIcon = ({ active, filled = false, size = 24, testId }) => {
  const isFilled = Boolean(filled || active);
  return (
    <svg width={size} height={size} data-testid={testId} viewBox="0 0 24 24" fill={active ? '#FF073A' : (isFilled ? 'currentColor' : 'none')} aria-hidden="true">
      <path
        d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"
        stroke={isFilled ? 'none' : 'currentColor'}
        strokeWidth={isFilled ? '0' : '2.6'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const BookmarkSolidIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="var(--primary)">
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

export const BookmarkSmIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="var(--text-link, #FF6B8B)">
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

export const DotsIcon = ({ size = 24, testId }) => (
  <svg width={size} height={size} data-testid={testId} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="5" r="2.2" />
    <circle cx="12" cy="12" r="2.2" />
    <circle cx="12" cy="19" r="2.2" />
  </svg>
);

export const SoundStateIcon = ({ muted = true, size = 28, testId }) => {
  if (muted) {
    return (
      <svg
        width={size}
        height={size}
        data-testid={testId}
        data-state="muted"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M11 4.7a.8.8 0 0 0-1.32-.61L5.2 8H2.8A1.8 1.8 0 0 0 1 9.8v4.4A1.8 1.8 0 0 0 2.8 16h2.4l4.48 3.91A.8.8 0 0 0 11 19.3V4.7z" />
        <path d="M21.7 9.3a1 1 0 0 0-1.4 0L18.5 11.1l-1.8-1.8a1 1 0 1 0-1.4 1.4l1.8 1.8-1.8 1.8a1 1 0 1 0 1.4 1.4l1.8-1.8 1.8 1.8a1 1 0 0 0 1.4-1.4l-1.8-1.8 1.8-1.8a1 1 0 0 0 0-1.4z" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      data-testid={testId}
      data-state="unmuted"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M11 4.7a.8.8 0 0 0-1.32-.61L5.2 8H2.8A1.8 1.8 0 0 0 1 9.8v4.4A1.8 1.8 0 0 0 2.8 16h2.4l4.48 3.91A.8.8 0 0 0 11 19.3V4.7z" />
      <path d="M15.1 7.9a1 1 0 0 0-1.3 1.52 3.8 3.8 0 0 1 0 5.16 1 1 0 1 0 1.3 1.52 5.8 5.8 0 0 0 0-8.2z" />
      <path d="M18.3 5.1a1 1 0 0 0-1.32 1.5 7.4 7.4 0 0 1 0 10.8 1 1 0 1 0 1.32 1.5 9.4 9.4 0 0 0 0-13.8z" />
    </svg>
  );
};

export const PauseIcon = () => (
  <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
    <rect x="6" y="4" width="3.5" height="16" rx="1" fill="rgba(255,255,255,0.85)" />
    <rect x="14.5" y="4" width="3.5" height="16" rx="1" fill="rgba(255,255,255,0.85)" />
  </svg>
);

export const CheckCircleIcon = () => (
  <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="11" fill="rgba(29,158,117,0.18)" />
    <path d="M7 12l4 4 6-6" stroke="#1D9E75" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const EmojiIcon = ({ active }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="10" stroke={active ? 'var(--primary)' : 'rgba(255,255,255,0.55)'} strokeWidth="1.5" />
    <path d="M8 13s1.5 2 4 2 4-2 4-2" stroke={active ? 'var(--primary)' : 'rgba(255,255,255,0.55)'} strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="9" cy="9" r="1" fill={active ? 'var(--primary)' : 'rgba(255,255,255,0.55)'} />
    <circle cx="15" cy="9" r="1" fill={active ? 'var(--primary)' : 'rgba(255,255,255,0.55)'} />
  </svg>
);

export const RespectIcon = ({ active, filled = false, size = 24, testId }) => {
  const isFilled = Boolean(filled || active);
  return (
    <svg width={size} height={size} data-testid={testId} viewBox="0 0 24 24" fill={active ? '#FF073A' : (isFilled ? 'currentColor' : 'none')} aria-hidden="true">
      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
        data-testid={testId ? `${testId}-path` : undefined}
        stroke={isFilled ? 'none' : 'currentColor'} strokeWidth={isFilled ? '0' : '2.2'} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const DoubleTapIcon = ({ color }) => (
  <svg width="80" height="80" viewBox="0 0 24 24" fill={color}>
    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
  </svg>
);

export const SendIcon = () => svgI('M22 2L11 13M22 2L15 22L11 13M11 13L2 9L22 2', 16, '#fff');
export const LinkIcon = ({ color = 'currentColor' }) => svgI('M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71', 16, color);
export const LoopIcon = () => svgI('M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3', 16, 'var(--primary)');
export const ChevSmIcon = () => svgI('M9 18L15 12L9 6', 16, 'rgba(255,255,255,0.35)');
export const PlaySmIcon = () => svgI('M6 4L20 12L6 20V4Z', 20, 'rgba(255,255,255,0.2)');
export const SlashIcon = () => svgI('M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636', 20, 'rgba(255,255,255,0.6)');
export const MuteIcon = () => svgI('M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6', 20, 'rgba(255,255,255,0.6)');
export const FlagIcon = () => svgI('M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7', 20, 'var(--primary)');
export const DownloadIcon = () => svgI('M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3', 20, 'rgba(255,255,255,0.8)');
export const ShieldIcon = () => svgI('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', 20, 'rgba(255,255,255,0.8)');
// Nav icons — 24px, 1.75px stroke, outline (inactive) and filled (active) variants
const navStroke = 'rgba(255,255,255,0.55)';
const navStrokeActive = 'currentColor';

export const HomeNavIcon = ({ active, inactiveStroke }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10" stroke={active ? navStrokeActive : (inactiveStroke || navStroke)} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" fill={active ? navStrokeActive : 'none'} fillOpacity={active ? 0.15 : 0} />
  </svg>
);

export const ReelNavIcon = ({ active, inactiveStroke }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <rect x="3" y="6" width="14" height="12" rx="2" stroke={active ? navStrokeActive : (inactiveStroke || navStroke)} strokeWidth="1.75" fill={active ? navStrokeActive : 'none'} fillOpacity={active ? 0.15 : 0} />
    <path d="M15 10l6-3v10l-6-3z" stroke={active ? navStrokeActive : (inactiveStroke || navStroke)} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" fill={active ? navStrokeActive : 'none'} fillOpacity={active ? 0.15 : 0} />
  </svg>
);

export const SpotlightNavIcon = ({ active, inactiveStroke }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" stroke={active ? navStrokeActive : (inactiveStroke || navStroke)} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" fill={active ? navStrokeActive : 'none'} fillOpacity={active ? 0.15 : 0} />
  </svg>
);

export const UserNavIcon = ({ active, inactiveStroke }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" stroke={active ? navStrokeActive : (inactiveStroke || navStroke)} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" fill={active ? navStrokeActive : 'none'} fillOpacity={active ? 0.15 : 0} />
  </svg>
);

export const PlusIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M12 5v14M5 12h14" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

// Official brand marks (inline SVG geometry compatible with Simple Icons CC0 1.0 Public Domain)
export const WAIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="#25D366" aria-hidden="true" data-testid="brand-icon-whatsapp">
    <path d="M12.04 2C6.51 2 2.02 6.49 2.02 12.02c0 1.77.46 3.5 1.34 5.02L2 22l5.09-1.33c1.47.8 3.12 1.22 4.95 1.22h.01c5.53 0 10.02-4.49 10.02-10.02S17.57 2 12.04 2zm5.82 14.23c-.25.7-1.45 1.34-2.01 1.42-.51.08-1.17.11-1.88-.12-.44-.14-1-.32-1.72-.63-3.03-1.31-5.01-4.38-5.16-4.58-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.05-2.52.27-.3.6-.38.8-.38.2 0 .4 0 .58.01.19.01.44-.07.69.53.25.6.86 2.1.94 2.25.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.54-.15.15-.3.32-.13.62.18.3.78 1.28 1.67 2.07 1.15 1.02 2.11 1.34 2.41 1.49.3.15.48.13.66-.08.18-.2.75-.88.95-1.18.2-.3.4-.25.67-.15.27.1 1.75.83 2.05.98.3.15.5.22.58.35.07.12.07.72-.18 1.42z" />
  </svg>
);

export const IGIcon = ({ size = 22 }) => {
  const gradId = `ig-brand-${useId().replace(/:/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" data-testid="brand-icon-instagram">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#F58529" />
          <stop offset="50%" stopColor="#DD2A7B" />
          <stop offset="100%" stopColor="#8134AF" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${gradId})`}
        d="M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2m-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6m9.65 1.5a1.25 1.25 0 0 1 1.25 1.25A1.25 1.25 0 0 1 17.25 8 1.25 1.25 0 0 1 16 6.75a1.25 1.25 0 0 1 1.25-1.25M12 7a5 5 0 0 1 5 5 5 5 0 0 1-5 5 5 5 0 0 1-5-5 5 5 0 0 1 5-5m0 2a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3z"
      />
    </svg>
  );
};

export const TGIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="#26A5E4" aria-hidden="true" data-testid="brand-icon-telegram">
    <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
  </svg>
);

export const XIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" data-testid="brand-icon-x">
    <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
  </svg>
);

export const TWIcon = XIcon;

export const MoreIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
    <circle cx="5" cy="12" r="1.5" fill="currentColor" />
    <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    <circle cx="19" cy="12" r="1.5" fill="currentColor" />
  </svg>
);

export const MusicNoteIcon = ({ filled = false, size = 20, color = '#fff', testId } = {}) => {
  if (filled) {
    return (
      <svg width={size} height={size} data-testid={testId} viewBox="0 0 24 24" fill={color} aria-hidden="true">
        <circle cx="7" cy="18" r="3" />
        <circle cx="17" cy="16" r="3" />
        <path d="M7.9 18V6.2a1.5 1.5 0 0 1 1.18-1.47l9.2-2A1.4 1.4 0 0 1 20 4.1V16h-2.1V6.45L10 8.15V18H7.9z" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} data-testid={testId} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M9 18V5l12-2v13" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="6" cy="18" r="3" stroke={color} strokeWidth="1.6" />
      <circle cx="18" cy="16" r="3" stroke={color} strokeWidth="1.6" />
    </svg>
  );
};

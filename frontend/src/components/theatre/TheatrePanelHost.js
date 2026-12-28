import { useEffect, useState } from 'react';
import './TheatrePanelHost.css';

export function resolveActivePortalTarget(portalTarget = null) {
  if (typeof document === 'undefined') return null;
  return (
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    portalTarget ||
    document.body ||
    null
  );
}

/**
 * Shared portal + placement state for Theatre overlays (Comment, Share, Save, Report).
 * Desktop/landscape/rotated (>= 768px or rotated) -> 380px full-height right-side panel.
 * Portrait mobile (< 768px and !rotated) -> 55dvh bottom sheet.
 */
export function useTheatrePanelPlacement({
  enabled = false,
  isOpen = false,
  portalTarget = null,
  isRotated = false,
} = {}) {
  const [targetEl, setTargetEl] = useState(() => resolveActivePortalTarget(portalTarget));
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return undefined;
    const syncTarget = () => setTargetEl(resolveActivePortalTarget(portalTarget));
    syncTarget();
    document.addEventListener('fullscreenchange', syncTarget);
    document.addEventListener('webkitfullscreenchange', syncTarget);
    return () => {
      document.removeEventListener('fullscreenchange', syncTarget);
      document.removeEventListener('webkitfullscreenchange', syncTarget);
    };
  }, [enabled, isOpen, portalTarget]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const syncW = () => setViewportWidth(window.innerWidth);
    syncW();
    window.addEventListener('resize', syncW);
    return () => window.removeEventListener('resize', syncW);
  }, [enabled]);

  const isSidePanel = Boolean(enabled && (isRotated || viewportWidth >= 768));

  return {
    targetEl: targetEl || (typeof document !== 'undefined' ? document.body : null),
    isSidePanel,
  };
}

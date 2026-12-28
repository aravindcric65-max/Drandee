import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import './TheatreMode.css';

export const TheatreContext = createContext(null);

export function useTheatreContext() {
  return useContext(TheatreContext);
}

/**
 * Pure platform detector used once on open to select Android fullscreen+lock,
 * iOS CSS rotation fallback, or desktop fullscreen.
 */
export function detectTheatrePlatform(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) {
    return { isIOS: false, isAndroid: false, isDesktop: true };
  }
  const ua = String(nav.userAgent || '');
  const platform = String(nav.platform || '');
  const maxTouchPoints = Number(nav.maxTouchPoints || 0);
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (platform === 'MacIntel' && maxTouchPoints > 1);
  const isAndroid = !isIOS && /Android/i.test(ua);
  const isDesktop = !isIOS && !isAndroid;
  return { isIOS, isAndroid, isDesktop };
}

export const TheatreMode = ({
  open,
  exiting = false,
  originRect = null,
  onClose,
  onSwipeUp,
  onOverlayStateChange,
  children,
}) => {
  const overlayRef = useRef(null);
  const [overlayEl, setOverlayEl] = useState(null);
  const [rotated, setRotated] = useState(false);
  const [hasChildExit, setHasChildExit] = useState(false);
  const menuCloseHandlerRef = useRef(null);
  const orientationLockedRef = useRef(false);
  const swipeStartRef = useRef(null);

  const stageOriginStyle = useMemo(() => {
    if (!originRect || typeof window === 'undefined') return undefined;
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    const rectW = Number(originRect.width) || 0;
    const rectH = Number(originRect.height) || 0;
    if (vw <= 0 || vh <= 0 || rectW <= 0 || rectH <= 0) return undefined;
    const rectCenterX = Number(originRect.left || 0) + rectW / 2;
    const rectCenterY = Number(originRect.top || 0) + rectH / 2;
    const dx = Math.round(rectCenterX - vw / 2);
    const dy = Math.round(rectCenterY - vh / 2);
    const scale = Math.max(0.35, Math.min(0.96, rectW / vw));
    return {
      '--theatre-origin-x': `${dx}px`,
      '--theatre-origin-y': `${dy}px`,
      '--theatre-origin-scale': scale.toFixed(3),
    };
  }, [originRect]);

  const setOverlayNode = useCallback((node) => {
    overlayRef.current = node;
    setOverlayEl(node);
  }, []);

  useEffect(() => {
    onOverlayStateChange?.({ overlayEl: open ? overlayEl : null, rotated: Boolean(open && rotated) });
  }, [open, overlayEl, rotated, onOverlayStateChange]);

  const registerMenuCloseHandler = useCallback((fn) => {
    menuCloseHandlerRef.current = fn;
    return () => {
      if (menuCloseHandlerRef.current === fn) {
        menuCloseHandlerRef.current = null;
      }
    };
  }, []);

  const registerChildExit = useCallback(() => {
    setHasChildExit(true);
    return () => setHasChildExit(false);
  }, []);

  const handleEscape = useCallback(() => {
    if (menuCloseHandlerRef.current && menuCloseHandlerRef.current()) {
      return;
    }
    onClose?.('escape');
  }, [onClose]);

  useModalFocusTrap(Boolean(open), overlayRef, { onEscape: handleEscape });

  useEffect(() => {
    if (!open || typeof document === 'undefined') {
      setRotated(false);
      return undefined;
    }

    const docEl = document.documentElement;
    const bodyEl = document.body;
    const prevDocOverflow = docEl.style.overflow;
    const prevBodyOverflow = bodyEl.style.overflow;
    docEl.style.overflow = 'hidden';
    bodyEl.style.overflow = 'hidden';

    const { isIOS, isAndroid } = detectTheatrePlatform();
    const el = overlayRef.current;
    let active = true;

    const enterFullscreenAndLock = async () => {
      if (isIOS) {
        if (active) setRotated(true);
        return;
      }

      if (el) {
        try {
          const reqFs =
            el.requestFullscreen ||
            el.webkitRequestFullscreen ||
            el.mozRequestFullScreen ||
            el.msRequestFullscreen;
          if (typeof reqFs === 'function') {
            await Promise.resolve(reqFs.call(el)).catch(() => {});
          }
        } catch {
          // Ignore fullscreen rejection in unsupported browsers / headless runs
        }
      }

      if (isAndroid && typeof window !== 'undefined') {
        try {
          const orient = window.screen?.orientation;
          if (orient && typeof orient.lock === 'function') {
            orientationLockedRef.current = true;
            await Promise.resolve(orient.lock('landscape')).catch(() => {
              orientationLockedRef.current = false;
            });
          }
        } catch {
          orientationLockedRef.current = false;
        }
      }
    };

    enterFullscreenAndLock();

    return () => {
      active = false;
      setRotated(false);
      docEl.style.overflow = prevDocOverflow;
      bodyEl.style.overflow = prevBodyOverflow;

      if (orientationLockedRef.current && typeof window !== 'undefined') {
        try {
          window.screen?.orientation?.unlock?.();
        } catch {
          // Ignore unlock failure
        }
        orientationLockedRef.current = false;
      }

      try {
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          Promise.resolve(document.exitFullscreen()).catch(() => {});
        }
      } catch {
        // Ignore fullscreen exit failure
      }
    };
  }, [open]);

  const handlePointerDown = useCallback((e) => {
    const blockedTarget = e.target?.closest?.(
      'button, a, input, textarea, [role="slider"], [role="menu"], .up-next-rail, .suggest-sheet, .theatre-side-panel, .wellbeing-sheet'
    );
    swipeStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      blockedForSwipeUp: Boolean(blockedTarget),
      viewW: typeof window !== 'undefined' ? window.innerWidth || 0 : 0,
      viewH: typeof window !== 'undefined' ? window.innerHeight || 0 : 0,
    };
  }, []);

  const handlePointerUp = useCallback(
    (e) => {
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      if (!start) return;

      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const startedLower30 = start.viewH > 0 && start.y >= start.viewH * 0.7;

      // Standard vertical swipe-down starting in the lower 30% of the screen
      if (startedLower30 && dy >= 64 && Math.abs(dy) >= Math.abs(dx)) {
        onClose?.('swipe');
        return;
      }

      // On iOS 90deg CSS rotation, visual bottom 30% sits on the screen's left edge
      // and visual downward swipes move toward negative screen X.
      if (
        rotated &&
        start.viewW > 0 &&
        start.x <= start.viewW * 0.3 &&
        dx <= -64 &&
        Math.abs(dx) > Math.abs(dy)
      ) {
        onClose?.('swipe');
        return;
      }

      // Fix 3: Upward swipe anywhere on non-control theatre surface -> open SuggestSheet
      if (!start.blockedForSwipeUp && typeof onSwipeUp === 'function') {
        if (rotated) {
          // Rotated 90deg CW: visual upward is +X (or vertical -Y in synthetic tests)
          const visualUpRotated =
            (dx >= 70 && Math.abs(dx) >= Math.abs(dy)) ||
            (dy <= -70 && Math.abs(dy) >= Math.abs(dx));
          if (visualUpRotated) {
            onSwipeUp();
            return;
          }
        } else if (dy <= -70 && Math.abs(dy) >= Math.abs(dx)) {
          onSwipeUp();
        }
      }
    },
    [onClose, onSwipeUp, rotated]
  );

  const handlePointerCancel = useCallback(() => {
    swipeStartRef.current = null;
  }, []);

  const ctxValue = useMemo(
    () => ({
      rotated,
      overlayEl,
      registerMenuCloseHandler,
      registerChildExit,
      closeTheatre: () => onClose?.(),
    }),
    [rotated, overlayEl, registerMenuCloseHandler, registerChildExit, onClose]
  );

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <TheatreContext.Provider value={ctxValue}>
      <div
        ref={setOverlayNode}
        data-testid="theatre-mode-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Theatre mode"
        className={`theatre-overlay${rotated ? ' theatre-rotated' : ''}${exiting ? ' theatre-overlay--exiting' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <div className="theatre-vignette" aria-hidden="true" />
        <div className="theatre-stage" style={stageOriginStyle}>
          {!hasChildExit && (
            <button
              type="button"
              data-testid="theatre-shell-exit-btn"
              aria-label="Exit theatre mode"
              className="theatre-shell-exit-btn"
              onClick={() => onClose?.()}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M18 6L6 18M6 6l12 12"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
          {children}
        </div>
      </div>
    </TheatreContext.Provider>,
    document.body
  );
};

export default TheatreMode;

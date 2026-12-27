import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, MoonStar, PauseCircle } from 'lucide-react';
import './WellbeingCard.css';

const getPortalTarget = () => {
  if (typeof document === 'undefined') return null;
  return document.fullscreenElement || document.webkitFullscreenElement || document.body || null;
};

const COPY_BY_TYPE = {
  '20m': {
    title: "You've watched 20 minutes",
    subtitle: 'Taking a short breather can help reset your focus.',
    primaryLabel: 'Take a break',
    secondaryLabel: 'Keep watching',
    strong: false,
    Icon: Clock,
  },
  '45m': {
    title: 'Maybe a good time to pause',
    subtitle: "You've been watching for 45 minutes. Stepping away is always okay.",
    primaryLabel: 'Take a break',
    secondaryLabel: 'Keep watching',
    strong: true,
    Icon: PauseCircle,
  },
  late_night: {
    title: 'See you tomorrow?',
    subtitle: "It's getting late — rest comes first.",
    primaryLabel: 'Close app',
    secondaryLabel: 'Continue',
    strong: true,
    Icon: MoonStar,
  },
};

export const WellbeingCard = ({
  open = false,
  type = '20m',
  onKeepWatching,
  onTakeBreak,
  onDismiss,
  reducedMotion = false,
}) => {
  const swipeStartYRef = useRef(null);
  const [portalTarget, setPortalTarget] = useState(getPortalTarget);
  const copy = COPY_BY_TYPE[type] || COPY_BY_TYPE['20m'];
  const { Icon } = copy;

  useEffect(() => {
    setPortalTarget(getPortalTarget());
    if (typeof document === 'undefined') return undefined;
    const syncTarget = () => setPortalTarget(getPortalTarget());
    document.addEventListener('fullscreenchange', syncTarget);
    document.addEventListener('webkitfullscreenchange', syncTarget);
    return () => {
      document.removeEventListener('fullscreenchange', syncTarget);
      document.removeEventListener('webkitfullscreenchange', syncTarget);
    };
  }, [open]);

  const handlePointerDown = useCallback((e) => {
    e.stopPropagation?.();
    swipeStartYRef.current = e.clientY ?? e.touches?.[0]?.clientY ?? null;
  }, []);

  const handlePointerUp = useCallback(
    (e) => {
      e.stopPropagation?.();
      const startY = swipeStartYRef.current;
      swipeStartYRef.current = null;
      if (startY == null) return;
      const endY = e.clientY ?? e.changedTouches?.[0]?.clientY ?? startY;
      if (endY - startY >= 48) {
        onDismiss?.();
      }
    },
    [onDismiss]
  );

  if (!open) return null;

  const content = (
    <div
      className="wellbeing-dock"
      data-testid="wellbeing-dock"
      aria-live="polite"
    >
      <section
        role="dialog"
        aria-modal="false"
        aria-labelledby="wellbeing-card-title"
        data-testid="wellbeing-card"
        data-wellbeing-type={type}
        className={`wellbeing-sheet${copy.strong ? ' wellbeing-sheet--strong' : ''}${reducedMotion ? ' wellbeing-sheet--reduced' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onTouchStart={handlePointerDown}
        onTouchEnd={handlePointerUp}
      >
        <button
          type="button"
          className="wellbeing-handle-btn"
          aria-label="Swipe or tap to dismiss reminder"
          onClick={() => onDismiss?.()}
        >
          <span className="wellbeing-handle" aria-hidden="true" />
        </button>

        <div className="wellbeing-body">
          <div className={`wellbeing-icon-pill${copy.strong ? ' wellbeing-icon-pill--strong' : ''}`}>
            <Icon size={22} strokeWidth={2} aria-hidden="true" />
          </div>

          <h2 id="wellbeing-card-title" className="wellbeing-title">
            {copy.title}
          </h2>
          <p className="wellbeing-subtitle">{copy.subtitle}</p>
        </div>

        <div className="wellbeing-actions">
          <button
            type="button"
            data-testid="wellbeing-secondary-btn"
            className="wellbeing-btn wellbeing-btn--secondary"
            onClick={() => onKeepWatching?.()}
          >
            {copy.secondaryLabel}
          </button>
          <button
            type="button"
            data-testid="wellbeing-primary-btn"
            className={`wellbeing-btn ${copy.strong ? 'wellbeing-btn--accent' : 'wellbeing-btn--primary'}`}
            onClick={() => onTakeBreak?.()}
          >
            {copy.primaryLabel}
          </button>
        </div>
      </section>
    </div>
  );

  const target = portalTarget || (typeof document !== 'undefined' ? document.body : null);
  if (target) {
    return createPortal(content, target);
  }
  return content;
};

export default WellbeingCard;

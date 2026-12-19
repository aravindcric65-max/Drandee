// Named constants for one-gesture-one-reel swipe, press-hold pause, and wheel control

export const REEL_SWIPE_DISTANCE_RATIO = 0.2; // 20% of viewport height
export const REEL_SWIPE_VELOCITY_THRESHOLD = 0.45; // px/ms fast flick threshold
export const REEL_PRESS_HOLD_PAUSE_MS = 220; // ms to trigger press-and-hold pause
export const REEL_WHEEL_COOLDOWN_MS = 450; // ms lock between wheel steps
export const REEL_GESTURE_LOCK_MS = 380; // ms lock so one gesture moves max 1 reel
export const REEL_WHEEL_DELTA_THRESHOLD = 28; // min deltaY to ignore micro-jitter

/**
 * Determine reel step delta from a vertical drag/flick gesture.
 * @param {object} params
 * @param {number} params.deltaY - endY - startY (negative = dragged up -> next reel +1)
 * @param {number} params.durationMs - gesture duration in ms
 * @param {number} params.viewportHeight - viewport height in px
 * @returns {-1 | 0 | 1} step delta (-1 prev, 0 snap back, +1 next)
 */
export function resolveVerticalSwipeDelta({ deltaY, durationMs, viewportHeight }) {
  const dy = Number(deltaY) || 0;
  const vh = Number(viewportHeight) > 0 ? Number(viewportHeight) : 800;
  const absDy = Math.abs(dy);
  const dt = Math.max(1, Number(durationMs) || 1);
  const velocity = absDy / dt;
  const distanceThreshold = Math.max(60, vh * REEL_SWIPE_DISTANCE_RATIO);

  const passedDistance = absDy >= distanceThreshold;
  const passedFlick = absDy >= 18 && velocity >= REEL_SWIPE_VELOCITY_THRESHOLD;

  if (!passedDistance && !passedFlick) {
    return 0;
  }
  return dy < 0 ? 1 : -1;
}

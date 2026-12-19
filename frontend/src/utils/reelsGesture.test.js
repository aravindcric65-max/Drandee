import {
  REEL_SWIPE_DISTANCE_RATIO,
  REEL_SWIPE_VELOCITY_THRESHOLD,
  REEL_PRESS_HOLD_PAUSE_MS,
  REEL_WHEEL_COOLDOWN_MS,
  REEL_GESTURE_LOCK_MS,
  resolveVerticalSwipeDelta,
} from './reelsGesture';

describe('Item 5: Reels swipe constants and one-gesture-one-reel resolver', () => {
  test('exposes named constants for thresholds and timings', () => {
    expect(REEL_SWIPE_DISTANCE_RATIO).toBe(0.2);
    expect(REEL_SWIPE_VELOCITY_THRESHOLD).toBeGreaterThan(0);
    expect(REEL_PRESS_HOLD_PAUSE_MS).toBeGreaterThan(0);
    expect(REEL_WHEEL_COOLDOWN_MS).toBeGreaterThan(0);
    expect(REEL_GESTURE_LOCK_MS).toBeGreaterThan(0);
  });

  test('slow drag below 20% of viewport height snaps back (delta = 0)', () => {
    // 800px viewport -> 160px threshold; slow 100px drag in 500ms (0.2 px/ms)
    expect(resolveVerticalSwipeDelta({ deltaY: -100, durationMs: 500, viewportHeight: 800 })).toBe(0);
    expect(resolveVerticalSwipeDelta({ deltaY: 110, durationMs: 500, viewportHeight: 800 })).toBe(0);
  });

  test('deliberate drag past 20% viewport height moves exactly +1 or -1', () => {
    expect(resolveVerticalSwipeDelta({ deltaY: -170, durationMs: 500, viewportHeight: 800 })).toBe(1);
    expect(resolveVerticalSwipeDelta({ deltaY: 170, durationMs: 500, viewportHeight: 800 })).toBe(-1);
  });

  test('fast flick above velocity threshold moves +1 or -1 even with shorter distance', () => {
    // 60px in 60ms = 1.0 px/ms >= 0.45 px/ms
    expect(resolveVerticalSwipeDelta({ deltaY: -60, durationMs: 60, viewportHeight: 800 })).toBe(1);
    expect(resolveVerticalSwipeDelta({ deltaY: 60, durationMs: 60, viewportHeight: 800 })).toBe(-1);
  });

  test('micro-jitter never advances reel', () => {
    expect(resolveVerticalSwipeDelta({ deltaY: -10, durationMs: 5, viewportHeight: 800 })).toBe(0);
  });
});

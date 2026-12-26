import { useCallback, useEffect, useRef, useState } from "react";

export const REELS_SOUND_SESSION_KEY = "drandee_sound_on";
const CONTROLS_AUTO_HIDE_MS = 3000;

function readSoundSessionPref() {
  try {
    return window.sessionStorage.getItem(REELS_SOUND_SESSION_KEY);
  } catch {
    return null;
  }
}

function writeSoundSessionPref(enabled) {
  try {
    window.sessionStorage.setItem(REELS_SOUND_SESSION_KEY, enabled ? "1" : "0");
  } catch {
    /* ignore storage restrictions */
  }
}

function isOnMobileDataConnection() {
  try {
    const conn =
      typeof navigator !== "undefined"
        ? navigator.connection || navigator.mozConnection || navigator.webkitConnection
        : null;
    if (!conn) return true;
    if (conn.saveData) return true;
    if (conn.type) return conn.type === "cellular";
    return true;
  } catch {
    return true;
  }
}

/**
 * Sound-first orchestration for Reels and SearchReelsModal (no UI pill):
 * - Starts unmuted unless data_saver_mode on mobile data is active or user manually muted ('0').
 * - Retries unmuted on every slide change unless manually muted or in data saver mode.
 * - On autoplay NotAllowedError, falls back to muted silent playback and attaches a ONE-TIME
 *   window unlock listener (pointerdown / touchstart / keydown) that unmutes + calls play().
 * - Never logs console.error or renders any prompt/pill/toast.
 */
export function useReelsSound({ activePostId, activeVideoRef, paused, dataSaverMode = false }) {
  const startMutedForDataSaver = Boolean(dataSaverMode && isOnMobileDataConnection());

  const [isMuted, setIsMuted] = useState(() => {
    if (startMutedForDataSaver) return true;
    return readSoundSessionPref() === "0";
  });

  const manualMutedRef = useRef(readSoundSessionPref() === "0");
  const prevPostIdRef = useRef(activePostId);
  const unlockCleanupRef = useRef(null);

  const detachUnlockListener = useCallback(() => {
    if (unlockCleanupRef.current) {
      unlockCleanupRef.current();
      unlockCleanupRef.current = null;
    }
  }, []);

  useEffect(() => () => detachUnlockListener(), [detachUnlockListener]);

  const attachUnlockListener = useCallback(() => {
    if (typeof window === "undefined") return;
    if (manualMutedRef.current || readSoundSessionPref() === "0" || startMutedForDataSaver) {
      return;
    }
    detachUnlockListener();

    let handled = false;
    const onFirstInteraction = () => {
      if (handled) return;
      handled = true;
      detachUnlockListener();

      if (manualMutedRef.current || readSoundSessionPref() === "0" || startMutedForDataSaver) {
        return;
      }

      const v = activeVideoRef?.current;
      if (v) {
        try {
          v.muted = false;
        } catch {
          setIsMuted(true);
          return;
        }
        if (typeof v.play === "function") {
          try {
            const p = v.play();
            if (p && typeof p.then === "function") {
              p.then(
                () => {
                  if (!v.muted) {
                    writeSoundSessionPref(true);
                  }
                },
                (err) => {
                  if (err?.name === "AbortError") return;
                  try {
                    v.muted = true;
                  } catch {
                    /* ignore */
                  }
                  setIsMuted(true);
                }
              );
            } else {
              writeSoundSessionPref(true);
            }
          } catch (err) {
            if (err?.name !== "AbortError") {
              try {
                v.muted = true;
              } catch {
                /* ignore */
              }
              setIsMuted(true);
              return;
            }
          }
        } else {
          writeSoundSessionPref(true);
        }
      } else {
        writeSoundSessionPref(true);
      }
      setIsMuted(false);
    };

    const opts = { capture: true };
    window.addEventListener("pointerdown", onFirstInteraction, opts);
    window.addEventListener("touchstart", onFirstInteraction, opts);
    window.addEventListener("keydown", onFirstInteraction, opts);

    unlockCleanupRef.current = () => {
      window.removeEventListener("pointerdown", onFirstInteraction, opts);
      window.removeEventListener("touchstart", onFirstInteraction, opts);
      window.removeEventListener("keydown", onFirstInteraction, opts);
    };
  }, [activeVideoRef, detachUnlockListener, startMutedForDataSaver]);

  // If data_saver_mode turns on on mobile data, ensure playback starts/stays muted
  useEffect(() => {
    if (!startMutedForDataSaver) return;
    detachUnlockListener();
    const v = activeVideoRef?.current;
    if (v) {
      try {
        v.muted = true;
      } catch {
        /* ignore */
      }
    }
    setIsMuted(true);
  }, [startMutedForDataSaver, activeVideoRef, detachUnlockListener]);

  // On slide transition: set muted=false and try unmuted unless manually muted or data saver active
  useEffect(() => {
    if (prevPostIdRef.current === activePostId) return;
    prevPostIdRef.current = activePostId;
    detachUnlockListener();

    if (startMutedForDataSaver || manualMutedRef.current || readSoundSessionPref() === "0") {
      setIsMuted(true);
      return;
    }
    const v = activeVideoRef?.current;
    if (v) {
      try {
        v.muted = false;
      } catch {
        /* ignore */
      }
    }
    setIsMuted(false);
  }, [activePostId, startMutedForDataSaver, activeVideoRef, detachUnlockListener]);

  const onUnmutedPlaySuccess = useCallback(() => {
    if (manualMutedRef.current || startMutedForDataSaver) return;
    detachUnlockListener();
    writeSoundSessionPref(true);
  }, [detachUnlockListener, startMutedForDataSaver]);

  const onAutoplayBlockedMute = useCallback(() => {
    const v = activeVideoRef?.current;
    if (v) {
      try {
        v.muted = true;
      } catch {
        /* ignore */
      }
    }
    setIsMuted(true);
    if (!manualMutedRef.current && readSoundSessionPref() !== "0" && !startMutedForDataSaver) {
      attachUnlockListener();
    }
  }, [activeVideoRef, attachUnlockListener, startMutedForDataSaver]);

  const handleToggleMute = useCallback(() => {
    detachUnlockListener();
    const v = activeVideoRef?.current;
    if (!isMuted) {
      manualMutedRef.current = true;
      writeSoundSessionPref(false);
      if (v) {
        try {
          v.muted = true;
        } catch {
          /* ignore */
        }
      }
      setIsMuted(true);
      return;
    }

    manualMutedRef.current = false;
    if (v) {
      try {
        v.muted = false;
      } catch {
        setIsMuted(true);
        return;
      }
      if (!paused && typeof v.play === "function") {
        try {
          const p = v.play();
          if (p && typeof p.then === "function") {
            p.then(
              () => {
                if (!v.muted) writeSoundSessionPref(true);
              },
              (err) => {
                if (err?.name === "AbortError") return;
                try {
                  v.muted = true;
                } catch {
                  /* ignore */
                }
                setIsMuted(true);
              }
            );
          } else {
            writeSoundSessionPref(true);
          }
        } catch (err) {
          if (err?.name !== "AbortError") {
            try {
              v.muted = true;
            } catch {
              /* ignore */
            }
            setIsMuted(true);
            return;
          }
        }
      } else {
        writeSoundSessionPref(true);
      }
    } else {
      writeSoundSessionPref(true);
    }
    setIsMuted(false);
  }, [activeVideoRef, detachUnlockListener, isMuted, paused]);

  return {
    isMuted,
    handleToggleMute,
    onAutoplayBlockedMute,
    onUnmutedPlaySuccess,
  };
}

/**
 * Shared overlay controls visibility controller:
 * - Starts hidden (false) on mount and on every slide transition.
 * - revealControls() shows controls and starts/resets the 3-second inactivity auto-hide timer.
 */
export function useReelsControls(activePostId) {
  const [controlsVisible, setControlsVisible] = useState(false);
  const timerRef = useRef(null);
  const prevSlideRef = useRef(activePostId);

  const clearControlsTimer = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hideControls = useCallback(() => {
    clearControlsTimer();
    setControlsVisible(false);
  }, [clearControlsTimer]);

  const revealControls = useCallback(() => {
    clearControlsTimer();
    setControlsVisible(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setControlsVisible(false);
    }, CONTROLS_AUTO_HIDE_MS);
  }, [clearControlsTimer]);

  useEffect(() => () => clearControlsTimer(), [clearControlsTimer]);

  useEffect(() => {
    if (prevSlideRef.current === activePostId) return;
    prevSlideRef.current = activePostId;
    hideControls();
  }, [activePostId, hideControls]);

  return {
    controlsVisible,
    revealControls,
    hideControls,
  };
}

export default useReelsSound;

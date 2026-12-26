import { useCallback, useEffect, useRef, useState } from "react";

export const REELS_SOUND_SESSION_KEY = "drandee_sound_on";
const PILL_AUTO_HIDE_MS = 4000;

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
 * Sound orchestration for Reels and SearchReelsModal:
 * - Defaults to sound ON unless data_saver_mode is active or user muted in this session.
 * - On autoplay NotAllowedError, falls back muted and reveals "Tap for sound" pill for 4s.
 * - Re-shows pill on subsequent slides if still starting muted due to policy block.
 * - Swallows policy rejections silently (never logs console.error).
 */
export function useReelsSound({ activePostId, activeVideoRef, paused, dataSaverMode = false }) {
  const startMutedForDataSaver = Boolean(dataSaverMode && isOnMobileDataConnection());

  const [isMuted, setIsMuted] = useState(() => {
    if (startMutedForDataSaver) return true;
    return readSoundSessionPref() === "0";
  });
  const [showSoundPill, setShowSoundPill] = useState(false);

  const pillTimerRef = useRef(null);
  const manualMutedRef = useRef(readSoundSessionPref() === "0");
  const prevPostIdRef = useRef(activePostId);

  const clearPillTimer = useCallback(() => {
    if (pillTimerRef.current) {
      window.clearTimeout(pillTimerRef.current);
      pillTimerRef.current = null;
    }
  }, []);

  const revealPillFor4s = useCallback(() => {
    clearPillTimer();
    setShowSoundPill(true);
    pillTimerRef.current = window.setTimeout(() => {
      setShowSoundPill(false);
      pillTimerRef.current = null;
    }, PILL_AUTO_HIDE_MS);
  }, [clearPillTimer]);

  const hideSoundPill = useCallback(() => {
    clearPillTimer();
    setShowSoundPill(false);
  }, [clearPillTimer]);

  useEffect(() => () => clearPillTimer(), [clearPillTimer]);

  // If data_saver_mode turns on on mobile data, ensure playback starts/stays muted
  useEffect(() => {
    if (!startMutedForDataSaver) return;
    const v = activeVideoRef?.current;
    if (v) {
      try {
        v.muted = true;
      } catch {
        /* ignore */
      }
    }
    setIsMuted(true);
    hideSoundPill();
  }, [startMutedForDataSaver, activeVideoRef, hideSoundPill]);

  // On slide transition: retry sound ON unless user manually muted or data saver active
  useEffect(() => {
    if (prevPostIdRef.current === activePostId) return;
    prevPostIdRef.current = activePostId;

    if (startMutedForDataSaver) {
      setIsMuted(true);
      hideSoundPill();
      return;
    }
    if (manualMutedRef.current || readSoundSessionPref() === "0") {
      setIsMuted(true);
      hideSoundPill();
      return;
    }
    hideSoundPill();
    setIsMuted(false);
  }, [activePostId, startMutedForDataSaver, hideSoundPill]);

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
    if (!manualMutedRef.current && !startMutedForDataSaver) {
      revealPillFor4s();
    }
  }, [activeVideoRef, revealPillFor4s, startMutedForDataSaver]);

  const unmuteAndPlay = useCallback(() => {
    const v = activeVideoRef?.current;
    manualMutedRef.current = false;
    writeSoundSessionPref(true);
    hideSoundPill();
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
          if (p && typeof p.catch === "function") {
            p.catch((err) => {
              if (err?.name === "AbortError") return;
              try {
                v.muted = true;
              } catch {
                /* ignore */
              }
              setIsMuted(true);
              revealPillFor4s();
            });
          }
        } catch (err) {
          if (err?.name !== "AbortError") {
            try {
              v.muted = true;
            } catch {
              /* ignore */
            }
            setIsMuted(true);
            revealPillFor4s();
          }
          return;
        }
      }
    }
    setIsMuted(false);
  }, [activeVideoRef, hideSoundPill, paused, revealPillFor4s]);

  const handleToggleMute = useCallback(() => {
    const v = activeVideoRef?.current;
    if (!isMuted) {
      manualMutedRef.current = true;
      writeSoundSessionPref(false);
      hideSoundPill();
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
    unmuteAndPlay();
  }, [activeVideoRef, hideSoundPill, isMuted, unmuteAndPlay]);

  const handleSoundPillTap = useCallback(() => {
    unmuteAndPlay();
  }, [unmuteAndPlay]);

  return {
    isMuted,
    showSoundPill,
    handleToggleMute,
    handleSoundPillTap,
    onAutoplayBlockedMute,
    hideSoundPill,
  };
}

export default useReelsSound;

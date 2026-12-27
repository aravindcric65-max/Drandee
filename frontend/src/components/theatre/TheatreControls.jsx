import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkIcon,
  CommentIcon,
  RespectIcon,
  ShareIcon,
  SoundStateIcon,
} from '../reels/ReelsIcons';
import { useTheatreContext } from './TheatreMode';
import './TheatreControls.css';

export const THEATRE_QUALITY_STORAGE_KEY = 'drandee_theatre_quality';
export const THEATRE_SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];
const AUTO_HIDE_MS = 3000;

function formatClock(sec) {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

const Rewind10Icon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12.5 5.5A7.5 7.5 0 1 1 5 13"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M10.5 3l3.2 2.5L10.5 8"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <text
      x="12"
      y="16"
      textAnchor="middle"
      fontSize="7"
      fontWeight="700"
      fill="currentColor"
      fontFamily="inherit"
    >
      10
    </text>
  </svg>
);

const Forward10Icon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M11.5 5.5A7.5 7.5 0 1 0 19 13"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M13.5 3l-3.2 2.5L13.5 8"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <text
      x="12"
      y="16"
      textAnchor="middle"
      fontSize="7"
      fontWeight="700"
      fill="currentColor"
      fontFamily="inherit"
    >
      10
    </text>
  </svg>
);

const ExitMinimizeIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const PlayPauseSvg = ({ playing }) => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {playing ? (
      <>
        <rect x="6" y="5" width="4" height="14" rx="1" />
        <rect x="14" y="5" width="4" height="14" rx="1" />
      </>
    ) : (
      <path d="M8 5.14v13.72a.8.8 0 0 0 1.24.67l10.29-6.86a.8.8 0 0 0 0-1.34L9.24 4.47A.8.8 0 0 0 8 5.14z" />
    )}
  </svg>
);

export const TheatreControls = ({
  videoRef,
  sources = [],
  title = '',
  creator = '',
  respected = false,
  saved = false,
  onRespect,
  onSave,
  onComment,
  onShare,
  onClose,
  onQualityChange,
  onSpeedChange,
  playing: playingProp = false,
  duration: durationProp = 0,
  renderAboveSeekBar = null,
}) => {
  const theatreCtx = useTheatreContext();
  const registerChildExit = theatreCtx?.registerChildExit;
  const registerMenuCloseHandler = theatreCtx?.registerMenuCloseHandler;
  const rotated = Boolean(theatreCtx?.rotated);

  const normalizedSources = useMemo(() => {
    if (!Array.isArray(sources)) return [];
    return sources.filter((s) => s && typeof s.label === 'string' && typeof s.src === 'string' && s.src);
  }, [sources]);

  const qualityOptions = useMemo(() => {
    const rest = normalizedSources.filter((s) => s.label.toLowerCase() !== 'auto');
    return [{ label: 'Auto', isAuto: true }, ...rest];
  }, [normalizedSources]);

  const showQualityChip = normalizedSources.length > 1;

  const [controlsVisible, setControlsVisible] = useState(true);
  const [openMenu, setOpenMenu] = useState(null); // 'quality' | 'speed' | null
  const [selectedQuality, setSelectedQuality] = useState('Auto');
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(Boolean(playingProp));
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(Number(durationProp) || 0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [toastMsg, setToastMsg] = useState('');
  const [rippleSide, setRippleSide] = useState(null); // 'left' | 'right' | null
  const [isHoveringControl, setIsHoveringControl] = useState(false);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);

  const hideTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const rippleTimerRef = useRef(null);
  const autoSrcRef = useRef('');
  const qualitySwitchCleanupRef = useRef(null);
  const lastSurfaceTapRef = useRef({ time: 0, wasVisibleBeforeFirstTap: true });
  const seekBarRef = useRef(null);
  const qualityTriggerRef = useRef(null);
  const speedTriggerRef = useRef(null);
  const qualityMenuRef = useRef(null);
  const speedMenuRef = useRef(null);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideTimer = useCallback(() => {
    clearHideTimer();
    if (openMenu || isHoveringControl || isDraggingSeek) return;
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
      hideTimerRef.current = null;
    }, AUTO_HIDE_MS);
  }, [clearHideTimer, openMenu, isHoveringControl, isDraggingSeek]);

  const showToast = useCallback((msg) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMsg(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg('');
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  const revealAndResetTimer = useCallback(() => {
    setControlsVisible(true);
    scheduleHideTimer();
  }, [scheduleHideTimer]);

  // Register exit control ownership + Escape priority inside TheatreMode
  useEffect(() => {
    return registerChildExit ? registerChildExit() : undefined;
  }, [registerChildExit]);

  const dismissOpenMenu = useCallback(() => {
    if (!openMenu) return false;
    const prevMenu = openMenu;
    setOpenMenu(null);
    setTimeout(() => {
      if (prevMenu === 'quality') qualityTriggerRef.current?.focus();
      else if (prevMenu === 'speed') speedTriggerRef.current?.focus();
    }, 0);
    return true;
  }, [openMenu]);

  useEffect(() => {
    if (!registerMenuCloseHandler) return undefined;
    return registerMenuCloseHandler(dismissOpenMenu);
  }, [registerMenuCloseHandler, dismissOpenMenu]);

  // Standalone fallback if TheatreControls is mounted without TheatreMode
  useEffect(() => {
    if (registerMenuCloseHandler || !openMenu) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        dismissOpenMenu();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [registerMenuCloseHandler, openMenu, dismissOpenMenu]);

  // Manage 3000ms auto-hide timer lifecycle
  useEffect(() => {
    if (controlsVisible && !openMenu && !isHoveringControl && !isDraggingSeek) {
      scheduleHideTimer();
    } else {
      clearHideTimer();
    }
    return clearHideTimer;
  }, [controlsVisible, openMenu, isHoveringControl, isDraggingSeek, scheduleHideTimer, clearHideTimer]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (rippleTimerRef.current) clearTimeout(rippleTimerRef.current);
      if (qualitySwitchCleanupRef.current) qualitySwitchCleanupRef.current();
    };
  }, [clearHideTimer]);

  // Sync playing & duration props
  useEffect(() => {
    setIsPlaying(Boolean(playingProp));
  }, [playingProp]);

  useEffect(() => {
    if (Number.isFinite(durationProp) && durationProp > 0) {
      setVideoDuration(durationProp);
    }
  }, [durationProp]);

  // Sync live state & events from parent-owned <video>
  useEffect(() => {
    const video = videoRef?.current;
    if (!video) return undefined;

    if (!autoSrcRef.current) {
      const explicitAuto = normalizedSources.find((s) => s.label.toLowerCase() === 'auto')?.src;
      autoSrcRef.current = explicitAuto || video.currentSrc || video.src || normalizedSources[0]?.src || '';
    }

    const syncFromVideo = () => {
      setCurrentTime(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setVideoDuration(video.duration);
      }
      setIsMuted(Boolean(video.muted));
      setPlaybackSpeed(Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1);
      if (typeof video.paused === 'boolean') {
        setIsPlaying(!video.paused);
      }
      try {
        if (video.buffered && video.buffered.length > 0 && video.duration > 0) {
          const end = video.buffered.end(video.buffered.length - 1);
          setBufferedPct(Math.max(0, Math.min(100, (end / video.duration) * 100)));
        }
      } catch {
        // Ignore buffered read errors
      }
    };

    syncFromVideo();
    video.addEventListener('timeupdate', syncFromVideo);
    video.addEventListener('loadedmetadata', syncFromVideo);
    video.addEventListener('progress', syncFromVideo);
    video.addEventListener('play', syncFromVideo);
    video.addEventListener('pause', syncFromVideo);
    video.addEventListener('volumechange', syncFromVideo);
    video.addEventListener('ratechange', syncFromVideo);

    return () => {
      video.removeEventListener('timeupdate', syncFromVideo);
      video.removeEventListener('loadedmetadata', syncFromVideo);
      video.removeEventListener('progress', syncFromVideo);
      video.removeEventListener('play', syncFromVideo);
      video.removeEventListener('pause', syncFromVideo);
      video.removeEventListener('volumechange', syncFromVideo);
      video.removeEventListener('ratechange', syncFromVideo);
    };
  }, [videoRef, normalizedSources]);

  const applyQualityLevel = useCallback(
    (label, { silent = false, persist = true } = {}) => {
      const video = videoRef?.current;
      const targetIsAuto = label.toLowerCase() === 'auto';
      const match = normalizedSources.find((s) => s.label === label);
      const targetSrc = targetIsAuto ? autoSrcRef.current : match?.src;

      if (!video || !targetSrc) {
        if (targetIsAuto) {
          setSelectedQuality('Auto');
          if (persist) {
            try {
              localStorage.setItem(THEATRE_QUALITY_STORAGE_KEY, 'Auto');
            } catch {
              // Ignore storage write error
            }
          }
        }
        return;
      }

      if (qualitySwitchCleanupRef.current) {
        qualitySwitchCleanupRef.current();
      }

      const savedTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const savedMuted = Boolean(video.muted);
      const savedRate = Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : playbackSpeed;
      const wasPlaying = typeof video.paused === 'boolean' ? !video.paused : isPlaying;

      const prevQuality = selectedQuality;
      setSelectedQuality(label);
      if (!silent && label !== prevQuality) {
        onQualityChange?.({ from: prevQuality, to: label });
      }
      if (persist) {
        try {
          localStorage.setItem(THEATRE_QUALITY_STORAGE_KEY, label);
        } catch {
          // Ignore storage write error
        }
      }
      if (!silent) {
        showToast(`Switching to ${label}...`);
      }

      const currentActualSrc = video.getAttribute?.('src') || video.src || '';
      if (currentActualSrc === targetSrc) {
        return;
      }

      let settled = false;
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', handleReady);
        video.removeEventListener('error', handleError);
        qualitySwitchCleanupRef.current = null;
      };

      const restorePlaybackState = () => {
        try {
          if (Number.isFinite(savedTime) && savedTime > 0) {
            video.currentTime = savedTime;
            setCurrentTime(savedTime);
          }
        } catch {
          // Ignore seek errors before ready
        }
        video.muted = savedMuted;
        video.playbackRate = savedRate;
        setPlaybackSpeed(savedRate);
        setIsMuted(savedMuted);
        if (wasPlaying && typeof video.play === 'function') {
          Promise.resolve(video.play()).catch(() => {});
        }
      };

      const handleReady = () => {
        if (settled) return;
        settled = true;
        cleanup();
        restorePlaybackState();
      };

      const handleError = () => {
        if (settled) return;
        settled = true;
        cleanup();

        if (!targetIsAuto && autoSrcRef.current) {
          setSelectedQuality('Auto');
          try {
            localStorage.setItem(THEATRE_QUALITY_STORAGE_KEY, 'Auto');
          } catch {
            // Ignore storage write error
          }
          showToast("Couldn't switch quality");
          const onFallbackReady = () => {
            video.removeEventListener('loadedmetadata', onFallbackReady);
            restorePlaybackState();
          };
          video.addEventListener('loadedmetadata', onFallbackReady);
          video.src = autoSrcRef.current;
          try {
            video.load?.();
          } catch {
            // Ignore load failure
          }
          restorePlaybackState();
        }
      };

      video.addEventListener('loadedmetadata', handleReady);
      video.addEventListener('error', handleError);
      qualitySwitchCleanupRef.current = cleanup;

      video.src = targetSrc;
      try {
        video.load?.();
      } catch {
        // Ignore load failure in synthetic environments
      }
      // Preserve immediately as well so synchronous checks see preserved rate/mute/time
      restorePlaybackState();
    },
    [videoRef, normalizedSources, playbackSpeed, selectedQuality, isPlaying, showToast, onQualityChange]
  );

  // Restore persisted quality preference on open when matching source exists
  const appliedStoredQualityRef = useRef(false);
  useEffect(() => {
    if (appliedStoredQualityRef.current || normalizedSources.length <= 1) return;
    appliedStoredQualityRef.current = true;
    try {
      const savedPref = localStorage.getItem(THEATRE_QUALITY_STORAGE_KEY);
      if (savedPref && savedPref !== 'Auto' && normalizedSources.some((s) => s.label === savedPref)) {
        applyQualityLevel(savedPref, { silent: true, persist: false });
      }
    } catch {
      // Ignore storage errors
    }
  }, [normalizedSources, applyQualityLevel]);

  const effectiveDuration = videoDuration > 0 ? videoDuration : Number(durationProp) || 0;
  const progressPct = effectiveDuration > 0 ? Math.max(0, Math.min(100, (currentTime / effectiveDuration) * 100)) : 0;
  const nearEnd = effectiveDuration > 0 && currentTime / effectiveDuration >= 0.92;

  const seekBy = useCallback(
    (deltaSec) => {
      const video = videoRef?.current;
      if (!video) return;
      const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const maxTime = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : effectiveDuration || Infinity;
      const next = Math.max(0, Math.min(maxTime, cur + deltaSec));
      video.currentTime = next;
      setCurrentTime(next);
      revealAndResetTimer();
    },
    [videoRef, effectiveDuration, revealAndResetTimer]
  );

  const triggerRippleSeek = useCallback(
    (side) => {
      if (rippleTimerRef.current) clearTimeout(rippleTimerRef.current);
      setRippleSide(side);
      seekBy(side === 'left' ? -10 : 10);
      rippleTimerRef.current = setTimeout(() => {
        setRippleSide(null);
        rippleTimerRef.current = null;
      }, 550);
    },
    [seekBy]
  );

  const togglePlayPause = useCallback(() => {
    const video = videoRef?.current;
    if (video) {
      if (video.paused === false || isPlaying) {
        video.pause?.();
        setIsPlaying(false);
      } else {
        Promise.resolve(video.play?.()).catch(() => {});
        setIsPlaying(true);
      }
    } else {
      setIsPlaying((p) => !p);
    }
    revealAndResetTimer();
  }, [videoRef, isPlaying, revealAndResetTimer]);

  const toggleMute = useCallback(() => {
    const video = videoRef?.current;
    if (video) {
      video.muted = !video.muted;
      setIsMuted(Boolean(video.muted));
    } else {
      setIsMuted((m) => !m);
    }
    revealAndResetTimer();
  }, [videoRef, revealAndResetTimer]);

  const selectSpeed = useCallback(
    (rate) => {
      const video = videoRef?.current;
      if (video) {
        video.playbackRate = rate;
      }
      const prevRate = playbackSpeed;
      setPlaybackSpeed(rate);
      if (rate !== prevRate) {
        onSpeedChange?.({ from: prevRate, to: rate });
      }
      setOpenMenu(null);
      revealAndResetTimer();
      speedTriggerRef.current?.focus();
    },
    [videoRef, playbackSpeed, onSpeedChange, revealAndResetTimer]
  );

  // Surface tap vs double-tap left/right
  const resolveTapSide = useCallback(
    (e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rotated && rect.height > 0) {
        return e.clientY - rect.top < rect.height / 2 ? 'left' : 'right';
      }
      if (rect.width > 0) {
        return e.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
      }
      const viewW = typeof window !== 'undefined' ? window.innerWidth || 0 : 0;
      return viewW > 0 && e.clientX < viewW / 2 ? 'left' : 'right';
    },
    [rotated]
  );

  const handleVideoSurfaceClick = useCallback(
    (e) => {
      if (openMenu) {
        setOpenMenu(null);
        revealAndResetTimer();
        return;
      }
      const now = Date.now();
      const prev = lastSurfaceTapRef.current;
      if (prev.time && now - prev.time <= 260) {
        lastSurfaceTapRef.current = { time: 0, wasVisibleBeforeFirstTap: true };
        setControlsVisible(prev.wasVisibleBeforeFirstTap);
        triggerRippleSeek(resolveTapSide(e));
        return;
      }

      lastSurfaceTapRef.current = { time: now, wasVisibleBeforeFirstTap: controlsVisible };
      setControlsVisible((v) => {
        const next = !v;
        if (next) scheduleHideTimer();
        else clearHideTimer();
        return next;
      });
    },
    [openMenu, controlsVisible, revealAndResetTimer, triggerRippleSeek, resolveTapSide, scheduleHideTimer, clearHideTimer]
  );

  const handleVideoSurfaceDoubleClick = useCallback(
    (e) => {
      lastSurfaceTapRef.current = { time: 0, wasVisibleBeforeFirstTap: controlsVisible };
      triggerRippleSeek(resolveTapSide(e));
    },
    [controlsVisible, triggerRippleSeek, resolveTapSide]
  );

  // Seek bar scrubbing
  const seekToPointer = useCallback(
    (e) => {
      const track = seekBarRef.current;
      const video = videoRef?.current;
      if (!track || !video || !effectiveDuration) return;
      const rect = track.getBoundingClientRect();
      let ratio = 0.5;
      if (rotated && rect.height > 0) {
        ratio = (e.clientY - rect.top) / rect.height;
      } else if (rect.width > 0) {
        ratio = (e.clientX - rect.left) / rect.width;
      }
      const clamped = Math.max(0, Math.min(1, ratio));
      const targetTime = clamped * effectiveDuration;
      video.currentTime = targetTime;
      setCurrentTime(targetTime);
    },
    [videoRef, effectiveDuration, rotated]
  );

  const handleSeekPointerDown = useCallback(
    (e) => {
      e.stopPropagation();
      setIsDraggingSeek(true);
      setControlsVisible(true);
      seekToPointer(e);
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    [seekToPointer]
  );

  const handleSeekPointerMove = useCallback(
    (e) => {
      if (!isDraggingSeek) return;
      e.stopPropagation();
      seekToPointer(e);
    },
    [isDraggingSeek, seekToPointer]
  );

  const handleSeekPointerUp = useCallback(
    (e) => {
      if (!isDraggingSeek) return;
      e.stopPropagation();
      setIsDraggingSeek(false);
      revealAndResetTimer();
    },
    [isDraggingSeek, revealAndResetTimer]
  );

  const handleSeekKeyDown = useCallback(
    (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
      }
    },
    [seekBy]
  );

  const handleMenuKeyDown = useCallback(
    (menuRef) => (e) => {
      const items = Array.from(menuRef.current?.querySelectorAll('[role="menuitemradio"], [role="menuitem"]') || []);
      if (items.length === 0) return;
      const idx = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(idx + 1) % items.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length]?.focus();
      }
    },
    []
  );

  useEffect(() => {
    const activeRef = openMenu === 'quality' ? qualityMenuRef : openMenu === 'speed' ? speedMenuRef : null;
    if (!activeRef?.current) return undefined;
    const t = setTimeout(() => {
      const checked =
        activeRef.current.querySelector('[aria-checked="true"]') ||
        activeRef.current.querySelector('[role="menuitemradio"], [role="menuitem"]');
      checked?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, [openMenu]);

  const stopAndTrackHover = {
    onPointerEnter: () => setIsHoveringControl(true),
    onPointerLeave: () => {
      setIsHoveringControl(false);
      scheduleHideTimer();
    },
    onClick: (e) => e.stopPropagation(),
  };

  const displayTitle = creator && title ? `${title} · @${creator}` : title || (creator ? `@${creator}` : '');
  const aboveSeekNode =
    typeof renderAboveSeekBar === 'function'
      ? renderAboveSeekBar({ controlsVisible, nearEnd, progressPct })
      : null;

  return (
    <div className="theatre-controls-root" data-testid="theatre-controls-root">
      {/* Full-surface tap/double-tap target behind interactive chrome */}
      <div
        data-testid="theatre-video-tap-surface"
        className="theatre-tap-surface"
        onClick={handleVideoSurfaceClick}
        onDoubleClick={handleVideoSurfaceDoubleClick}
      />

      {/* Double-tap seek ripples */}
      {rippleSide && (
        <div
          data-testid={`theatre-seek-ripple-${rippleSide}`}
          className={`theatre-ripple theatre-ripple--${rippleSide}`}
          aria-live="polite"
        >
          <span>{rippleSide === 'left' ? '-10s' : '+10s'}</span>
        </div>
      )}

      {/* Quality / feedback toast */}
      {toastMsg && (
        <div data-testid="theatre-toast" role="status" aria-live="polite" className="theatre-toast">
          {toastMsg}
        </div>
      )}

      {/* Interactive controls layer */}
      <div
        data-testid="theatre-controls-chrome"
        data-visible={String(controlsVisible)}
        aria-hidden={!controlsVisible || undefined}
        className={`theatre-chrome${controlsVisible ? ' theatre-chrome--visible' : ' theatre-chrome--hidden'}`}
      >
        {/* Top bar: Exit, title, spacer, Quality, Speed, Mute */}
        <div className="theatre-top-bar" {...stopAndTrackHover}>
          <button
            type="button"
            data-testid="theatre-exit-btn"
            aria-label="Exit theatre mode"
            className="theatre-chip theatre-icon-chip"
            onClick={() => onClose?.('button')}
          >
            <ExitMinimizeIcon />
          </button>

          {displayTitle && (
            <div data-testid="theatre-title" className="theatre-title" title={displayTitle}>
              {displayTitle}
            </div>
          )}

          <div className="theatre-top-spacer" />

          <div className="theatre-top-actions">
            {showQualityChip && (
              <div className="theatre-menu-anchor">
                <button
                  ref={qualityTriggerRef}
                  type="button"
                  data-testid="theatre-quality-chip"
                  aria-label="Video quality"
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'quality'}
                  className="theatre-chip theatre-label-chip"
                  onClick={() => {
                    setOpenMenu((m) => (m === 'quality' ? null : 'quality'));
                    setControlsVisible(true);
                  }}
                >
                  {selectedQuality}
                </button>
                {openMenu === 'quality' && (
                  <div
                    ref={qualityMenuRef}
                    data-testid="theatre-quality-menu"
                    role="menu"
                    aria-label="Select video quality"
                    className="theatre-popover-menu"
                    onKeyDown={handleMenuKeyDown(qualityMenuRef)}
                  >
                    {qualityOptions.map((opt) => {
                      const active = selectedQuality === opt.label;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          data-testid={`theatre-quality-opt-${opt.label}`}
                          className={`theatre-menu-item${active ? ' theatre-menu-item--active' : ''}`}
                          onClick={() => {
                            applyQualityLevel(opt.label);
                            setOpenMenu(null);
                            revealAndResetTimer();
                            qualityTriggerRef.current?.focus();
                          }}
                        >
                          <span>{opt.label}</span>
                          {active && <span aria-hidden="true" className="theatre-menu-dot" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="theatre-menu-anchor">
              <button
                ref={speedTriggerRef}
                type="button"
                data-testid="theatre-speed-chip"
                aria-label="Playback speed"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'speed'}
                className="theatre-chip theatre-label-chip"
                onClick={() => {
                  setOpenMenu((m) => (m === 'speed' ? null : 'speed'));
                  setControlsVisible(true);
                }}
              >
                {playbackSpeed}x
              </button>
              {openMenu === 'speed' && (
                <div
                  ref={speedMenuRef}
                  data-testid="theatre-speed-menu"
                  role="menu"
                  aria-label="Select playback speed"
                  className="theatre-popover-menu"
                  onKeyDown={handleMenuKeyDown(speedMenuRef)}
                >
                  {THEATRE_SPEED_OPTIONS.map((rate) => {
                    const active = playbackSpeed === rate;
                    return (
                      <button
                        key={rate}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        data-testid={`theatre-speed-opt-${rate}`}
                        className={`theatre-menu-item${active ? ' theatre-menu-item--active' : ''}`}
                        onClick={() => selectSpeed(rate)}
                      >
                        <span>{rate}x</span>
                        {active && <span aria-hidden="true" className="theatre-menu-dot" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="theatre-mute-btn"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              aria-pressed={isMuted}
              className="theatre-chip theatre-icon-chip"
              onClick={toggleMute}
            >
              <SoundStateIcon muted={isMuted} size={24} />
            </button>
          </div>
        </div>

        {/* Centre transport: -10s, Play/Pause (64px), +10s */}
        <div className="theatre-center-row" {...stopAndTrackHover}>
          <button
            type="button"
            data-testid="theatre-rewind-btn"
            aria-label="Rewind 10 seconds"
            className="theatre-chip theatre-icon-chip"
            onClick={() => triggerRippleSeek('left')}
          >
            <Rewind10Icon />
          </button>

          <button
            type="button"
            data-testid="theatre-play-pause-btn"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            aria-pressed={isPlaying}
            className="theatre-chip theatre-play-btn"
            onClick={togglePlayPause}
          >
            <PlayPauseSvg playing={isPlaying} />
          </button>

          <button
            type="button"
            data-testid="theatre-forward-btn"
            aria-label="Forward 10 seconds"
            className="theatre-chip theatre-icon-chip"
            onClick={() => triggerRippleSeek('right')}
          >
            <Forward10Icon />
          </button>
        </div>

        {/* Lower-right vertical engagement rail */}
        <div
          data-testid="theatre-right-rail"
          className={`theatre-right-rail${aboveSeekNode ? ' theatre-right-rail--above-rail' : ''}`}
          {...stopAndTrackHover}
        >
          <button
            type="button"
            data-testid="theatre-respect-btn"
            aria-label={respected ? 'Remove respect' : 'Give respect'}
            aria-pressed={Boolean(respected)}
            className="theatre-chip theatre-icon-chip"
            style={{ color: respected ? '#FF073A' : '#FFFFFF' }}
            onClick={() => {
              onRespect?.();
              revealAndResetTimer();
            }}
          >
            <RespectIcon active={Boolean(respected)} filled={true} size={24} />
          </button>

          <button
            type="button"
            data-testid="theatre-comment-btn"
            aria-label="Comment"
            className="theatre-chip theatre-icon-chip"
            style={{ color: '#FFFFFF' }}
            onClick={() => {
              onComment?.();
              revealAndResetTimer();
            }}
          >
            <CommentIcon filled={false} strokeWidth={2.2} size={24} />
          </button>

          <button
            type="button"
            data-testid="theatre-share-btn"
            aria-label="Share"
            className="theatre-chip theatre-icon-chip"
            style={{ color: '#FFFFFF' }}
            onClick={() => {
              onShare?.();
              revealAndResetTimer();
            }}
          >
            <ShareIcon filled={false} strokeWidth={2.2} size={24} />
          </button>

          <button
            type="button"
            data-testid="theatre-save-btn"
            aria-label={saved ? 'Remove from saved' : 'Save'}
            aria-pressed={Boolean(saved)}
            className="theatre-chip theatre-icon-chip"
            style={{ color: saved ? '#FF073A' : '#FFFFFF' }}
            onClick={() => {
              onSave?.();
              revealAndResetTimer();
            }}
          >
            <BookmarkIcon active={Boolean(saved)} filled={true} size={24} />
          </button>
        </div>

        {/* Bottom seek bar with buffered fill & current/total clock */}
        <div className="theatre-bottom-bar" {...stopAndTrackHover}>
          <span data-testid="theatre-time-current" className="theatre-time-text">
            {formatClock(currentTime)}
          </span>
          <div
            ref={seekBarRef}
            data-testid="theatre-seek-bar"
            role="slider"
            tabIndex={controlsVisible ? 0 : -1}
            aria-label="Seek video position"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(currentTime)}
            className="theatre-seek-hitbox"
            onPointerDown={handleSeekPointerDown}
            onPointerMove={handleSeekPointerMove}
            onPointerUp={handleSeekPointerUp}
            onPointerCancel={handleSeekPointerUp}
            onKeyDown={handleSeekKeyDown}
          >
            <div className="theatre-seek-track">
              <div
                data-testid="theatre-seek-buffered"
                className="theatre-seek-buffered"
                style={{ width: `${bufferedPct}%` }}
              />
              <div
                data-testid="theatre-seek-progress"
                className="theatre-seek-progress"
                style={{ width: `${progressPct}%` }}
              />
              <div
                data-testid="theatre-seek-thumb"
                className="theatre-seek-thumb"
                style={{ left: `${progressPct}%` }}
              />
            </div>
          </div>
          <span data-testid="theatre-time-duration" className="theatre-time-text">
            {formatClock(effectiveDuration)}
          </span>
        </div>
      </div>

      {/* Above-seek slot (e.g. UpNextRail): remains interactive on controls OR nearEnd (>=92%) */}
      {aboveSeekNode && (
        <div
          data-testid="theatre-above-seek-slot"
          className="theatre-above-seek-slot"
          {...stopAndTrackHover}
        >
          {aboveSeekNode}
        </div>
      )}
    </div>
  );
};

export default TheatreControls;

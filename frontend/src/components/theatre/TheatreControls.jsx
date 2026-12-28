import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MoreVertical,
  Captions,
  ChevronLeft,
  Flag,
  Film,
  Gauge,
  Link2,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BookmarkIcon,
  CommentIcon,
  RespectIcon,
  ShareIcon,
  SoundStateIcon,
} from '../reels/ReelsIcons';
import { MediaThumb } from '../common/MediaThumb';
import { getPostThumbSources } from '../../utils/media';
import { useTheatreContext } from './TheatreMode';
import './TheatreControls.css';

export const THEATRE_QUALITY_STORAGE_KEY = 'drandee_theatre_quality';
export const THEATRE_SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];
const AUTO_HIDE_MS = 3000;

export function heightToQualityLabel(height) {
  const n = Number(height) || 0;
  if (n >= 2160) return '2160p';
  if (n >= 1440) return '1440p';
  if (n >= 1080) return '1080p';
  if (n >= 720) return '720p';
  if (n >= 480) return '480p';
  if (n >= 360) return '360p';
  if (n > 0) return '240p';
  return 'Standard';
}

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

function formatCompactCount(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

/**
 * Resolves effective video duration, falling back to video.seekable.end(0)
 * when video.duration is 0, NaN, or Infinity (streams/unsettled metadata).
 */
export function resolveVideoDuration(video, fallbackDuration = 0) {
  if (video) {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      return video.duration;
    }
    try {
      if (video.seekable && video.seekable.length > 0) {
        const seekEnd = video.seekable.end(0);
        if (Number.isFinite(seekEnd) && seekEnd > 0) {
          return seekEnd;
        }
      }
    } catch {
      // Ignore seekable read errors
    }
  }
  const fb = Number(fallbackDuration);
  return Number.isFinite(fb) && fb > 0 ? fb : 0;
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
  creatorId = null,
  creatorAvatar = '',
  respected = false,
  saved = false,
  respectsCount = 0,
  commentsCount = 0,
  sharesCount = 0,
  savesCount = 0,
  saveUsesPicker = false,
  captionsAvailable = false,
  shareUrl = '',
  onRespect,
  onSave,
  onComment,
  onShare,
  onReport,
  onOpenSuggestions,
  onCreatorClick,
  onCopyLink,
  onClose,
  onQualityChange,
  onSpeedChange,
  playing: playingProp = false,
  duration: durationProp = 0,
  upNextItems = [],
  onSelectUpNext = null,
  renderAboveSeekBar = null,
}) => {
  const theatreCtx = useTheatreContext();
  const registerChildExit = theatreCtx?.registerChildExit;
  const registerMenuCloseHandler = theatreCtx?.registerMenuCloseHandler;
  const rotated = Boolean(theatreCtx?.rotated);

  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const syncWidth = () => setViewportWidth(window.innerWidth);
    syncWidth();
    window.addEventListener('resize', syncWidth);
    return () => window.removeEventListener('resize', syncWidth);
  }, []);

  const isDesktopBar = viewportWidth >= 1024 && !rotated;

  const [detectedVideoSrc, setDetectedVideoSrc] = useState('');
  const [detectedVideoHeight, setDetectedVideoHeight] = useState(0);

  const normalizedSources = useMemo(() => {
    if (!Array.isArray(sources)) return [];
    return sources.filter((s) => s && typeof s.label === 'string' && typeof s.src === 'string' && s.src);
  }, [sources]);

  const playableSingleSrc =
    normalizedSources[0]?.src || detectedVideoSrc || videoRef?.current?.currentSrc || videoRef?.current?.src || '';

  const qualityOptions = useMemo(() => {
    const rest = normalizedSources.filter((s) => s.label.toLowerCase() !== 'auto');
    if (rest.length > 0) {
      return [{ label: 'Auto', isAuto: true }, ...rest];
    }
    if (playableSingleSrc) {
      const detectedTier = heightToQualityLabel(detectedVideoHeight);
      return [
        { label: 'Auto', isAuto: true, src: playableSingleSrc },
        { label: detectedTier, isAuto: false, src: playableSingleSrc },
      ];
    }
    return [];
  }, [normalizedSources, playableSingleSrc, detectedVideoHeight]);

  const showQualityChip = qualityOptions.length > 0;

  const [controlsVisible, setControlsVisible] = useState(true);
  // openMenu: null | 'quality' (desktop chip) | 'overflow' (three-dot menu)
  const [openMenu, setOpenMenu] = useState(null);
  // overflowView: 'root' | 'quality' | 'speed'
  const [overflowView, setOverflowView] = useState('root');
  const [selectedQuality, setSelectedQuality] = useState('Auto');
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [captionsOn, setCaptionsOn] = useState(false);
  const [hasTrackCaptions, setHasTrackCaptions] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isPlaying, setIsPlaying] = useState(Boolean(playingProp));
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(Number(durationProp) || 0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [hasEnded, setHasEnded] = useState(false);
  const [nearEndFlag, setNearEndFlag] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [rippleSide, setRippleSide] = useState(null);
  const [isHoveringControl, setIsHoveringControl] = useState(false);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);

  // Optimistic local engagement mirrors synced with props
  const [optRespected, setOptRespected] = useState(Boolean(respected));
  const [optRespectCount, setOptRespectCount] = useState(Number(respectsCount) || 0);
  const [optSaved, setOptSaved] = useState(Boolean(saved));
  const [optSaveCount, setOptSaveCount] = useState(Number(savesCount) || 0);

  useEffect(() => {
    setOptRespected(Boolean(respected));
  }, [respected]);

  useEffect(() => {
    setOptRespectCount(Number(respectsCount) || 0);
  }, [respectsCount]);

  useEffect(() => {
    setOptSaved(Boolean(saved));
  }, [saved]);

  useEffect(() => {
    setOptSaveCount(Number(savesCount) || 0);
  }, [savesCount]);

  const hideTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const rippleTimerRef = useRef(null);
  const autoSrcRef = useRef('');
  const qualitySwitchCleanupRef = useRef(null);
  const lastSurfaceTapRef = useRef({ time: 0, wasVisibleBeforeFirstTap: true });
  const seekBarRef = useRef(null);
  const qualityTriggerRef = useRef(null);
  const moreTriggerRef = useRef(null);
  const qualityMenuRef = useRef(null);
  const overflowMenuRef = useRef(null);
  const respectBusyRef = useRef(false);
  const saveBusyRef = useRef(false);

  const hasCaptions = Boolean(captionsAvailable || hasTrackCaptions);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideTimer = useCallback(() => {
    clearHideTimer();
    if (openMenu || isHoveringControl || isDraggingSeek || hasEnded) return;
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
      hideTimerRef.current = null;
    }, AUTO_HIDE_MS);
  }, [clearHideTimer, openMenu, isHoveringControl, isDraggingSeek, hasEnded]);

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
    setOverflowView('root');
    setTimeout(() => {
      if (prevMenu === 'quality') qualityTriggerRef.current?.focus();
      else moreTriggerRef.current?.focus();
    }, 0);
    return true;
  }, [openMenu]);

  useEffect(() => {
    if (!registerMenuCloseHandler) return undefined;
    return registerMenuCloseHandler(dismissOpenMenu);
  }, [registerMenuCloseHandler, dismissOpenMenu]);

  // Standalone fallback Escape + outside click close for open menu
  useEffect(() => {
    if (!openMenu) return undefined;
    const onKey = (e) => {
      if (!registerMenuCloseHandler && e.key === 'Escape') {
        dismissOpenMenu();
      }
    };
    const onDocPointerDown = (e) => {
      const target = e.target;
      if (
        qualityTriggerRef.current?.contains(target) ||
        qualityMenuRef.current?.contains(target) ||
        moreTriggerRef.current?.contains(target) ||
        overflowMenuRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
      setOverflowView('root');
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDocPointerDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDocPointerDown);
    };
  }, [registerMenuCloseHandler, openMenu, dismissOpenMenu]);

  // Manage 3000ms auto-hide timer lifecycle
  useEffect(() => {
    if (controlsVisible && !openMenu && !isHoveringControl && !isDraggingSeek && !hasEnded) {
      scheduleHideTimer();
    } else {
      clearHideTimer();
    }
    return clearHideTimer;
  }, [controlsVisible, openMenu, isHoveringControl, isDraggingSeek, hasEnded, scheduleHideTimer, clearHideTimer]);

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

  // Reset source tracking when video sources change
  useEffect(() => {
    const video = videoRef?.current;
    const explicitAuto = normalizedSources.find((s) => s.label.toLowerCase() === 'auto')?.src;
    autoSrcRef.current =
      explicitAuto ||
      video?.currentSrc ||
      video?.src ||
      normalizedSources[0]?.src ||
      '';
    setHasEnded(false);
    setNearEndFlag(false);
    setCurrentTime(0);
  }, [normalizedSources, videoRef]);

  // Sync live state & events from parent-owned <video> (Fix 2: timeupdate + ended + durationchange)
  useEffect(() => {
    const video = videoRef?.current;
    if (!video) return undefined;

    if (!autoSrcRef.current) {
      const explicitAuto = normalizedSources.find((s) => s.label.toLowerCase() === 'auto')?.src;
      autoSrcRef.current = explicitAuto || video.currentSrc || video.src || normalizedSources[0]?.src || '';
    }

    const syncFromVideo = () => {
      const resolvedDur = resolveVideoDuration(video, durationProp);
      if (resolvedDur > 0) {
        setVideoDuration(resolvedDur);
      }

      const rawCur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const endedNow = Boolean(video.ended);
      setCurrentTime(endedNow && resolvedDur > 0 ? Math.max(rawCur, resolvedDur) : rawCur);
      setIsMuted(Boolean(video.muted));
      if (Number.isFinite(video.volume)) {
        setVolume(Math.max(0, Math.min(1, video.volume)));
      }
      const liveSrc = video.currentSrc || video.src || '';
      if (liveSrc) setDetectedVideoSrc(liveSrc);
      if (Number(video.videoHeight) > 0) {
        setDetectedVideoHeight(Number(video.videoHeight));
      }
      setPlaybackSpeed(Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1);
      if (typeof video.paused === 'boolean') {
        setIsPlaying(!video.paused && !endedNow);
      }
      if (endedNow) {
        setHasEnded(true);
        setNearEndFlag(true);
      } else if (resolvedDur > 0) {
        const nextNearEnd = rawCur / resolvedDur >= 0.92;
        setNearEndFlag(nextNearEnd);
        if (!nextNearEnd) setHasEnded(false);
      }

      try {
        setHasTrackCaptions(Boolean(video.textTracks && video.textTracks.length > 0));
      } catch {
        setHasTrackCaptions(false);
      }

      try {
        if (video.buffered && video.buffered.length > 0 && resolvedDur > 0) {
          const end = video.buffered.end(video.buffered.length - 1);
          setBufferedPct(Math.max(0, Math.min(100, (end / resolvedDur) * 100)));
        }
      } catch {
        // Ignore buffered read errors
      }
    };

    const handleEnded = () => {
      setHasEnded(true);
      setNearEndFlag(true);
      setIsPlaying(false);
      setIsBuffering(false);
      try {
        video.pause?.();
      } catch {
        // Ignore synthetic pause errors
      }
      const resolvedDur = resolveVideoDuration(video, durationProp);
      if (resolvedDur > 0) {
        setVideoDuration(resolvedDur);
        setCurrentTime(resolvedDur);
      }
    };

    const handleWaiting = () => setIsBuffering(true);
    const handleBufferClear = () => setIsBuffering(false);

    syncFromVideo();
    video.addEventListener('timeupdate', syncFromVideo);
    video.addEventListener('durationchange', syncFromVideo);
    video.addEventListener('ended', handleEnded);
    video.addEventListener('loadedmetadata', syncFromVideo);
    video.addEventListener('loadeddata', syncFromVideo);
    video.addEventListener('loadeddata', handleBufferClear);
    video.addEventListener('seeked', syncFromVideo);
    video.addEventListener('progress', syncFromVideo);
    video.addEventListener('play', syncFromVideo);
    video.addEventListener('pause', syncFromVideo);
    video.addEventListener('volumechange', syncFromVideo);
    video.addEventListener('ratechange', syncFromVideo);
    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('stalled', handleWaiting);
    video.addEventListener('playing', handleBufferClear);
    video.addEventListener('canplay', handleBufferClear);
    video.addEventListener('canplaythrough', handleBufferClear);
    video.addEventListener('error', handleBufferClear);

    return () => {
      video.removeEventListener('timeupdate', syncFromVideo);
      video.removeEventListener('durationchange', syncFromVideo);
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('loadedmetadata', syncFromVideo);
      video.removeEventListener('loadeddata', syncFromVideo);
      video.removeEventListener('loadeddata', handleBufferClear);
      video.removeEventListener('seeked', syncFromVideo);
      video.removeEventListener('progress', syncFromVideo);
      video.removeEventListener('play', syncFromVideo);
      video.removeEventListener('pause', syncFromVideo);
      video.removeEventListener('volumechange', syncFromVideo);
      video.removeEventListener('ratechange', syncFromVideo);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('stalled', handleWaiting);
      video.removeEventListener('playing', handleBufferClear);
      video.removeEventListener('canplay', handleBufferClear);
      video.removeEventListener('canplaythrough', handleBufferClear);
      video.removeEventListener('error', handleBufferClear);
    };
  }, [videoRef, normalizedSources, durationProp]);

  const applyQualityLevel = useCallback(
    (label, { silent = false, persist = true } = {}) => {
      const video = videoRef?.current;
      const targetIsAuto = label.toLowerCase() === 'auto';
      const match =
        qualityOptions.find((s) => s.label === label) ||
        normalizedSources.find((s) => s.label === label);
      const targetSrc = targetIsAuto
        ? (autoSrcRef.current || playableSingleSrc)
        : (match?.src || playableSingleSrc);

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

      const savedTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const savedMuted = Boolean(video.muted);
      const savedRate =
        Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : playbackSpeed;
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
        userChangedQualityRef.current = true;
        showToast(`Switching to ${label}...`);
      }

      const currentActualSrc = video.getAttribute?.('src') || video.src || '';
      if (currentActualSrc === targetSrc) {
        return;
      }

      if (qualitySwitchCleanupRef.current) {
        qualitySwitchCleanupRef.current();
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
      restorePlaybackState();
    },
    [videoRef, qualityOptions, normalizedSources, playableSingleSrc, playbackSpeed, selectedQuality, isPlaying, showToast, onQualityChange]
  );

  const appliedStoredQualityRef = useRef(false);
  const userChangedQualityRef = useRef(false);
  useEffect(() => {
    if (appliedStoredQualityRef.current || userChangedQualityRef.current || qualityOptions.length === 0) return;
    try {
      const savedPref = localStorage.getItem(THEATRE_QUALITY_STORAGE_KEY);
      if (!savedPref || savedPref === 'Auto') {
        appliedStoredQualityRef.current = true;
        return;
      }
      if (qualityOptions.some((s) => s.label === savedPref)) {
        appliedStoredQualityRef.current = true;
        applyQualityLevel(savedPref, { silent: true, persist: false });
      }
    } catch {
      // Ignore storage errors
    }
  }, [qualityOptions, applyQualityLevel]);

  const liveVideoDuration = resolveVideoDuration(videoRef?.current, durationProp);
  const effectiveDuration = videoDuration > 0 ? videoDuration : liveVideoDuration;
  const progressPct = effectiveDuration > 0 ? Math.max(0, Math.min(100, (currentTime / effectiveDuration) * 100)) : 0;
  const nearEnd = Boolean(
    hasEnded ||
      nearEndFlag ||
      (effectiveDuration > 0 && currentTime / effectiveDuration >= 0.92)
  );

  const seekBy = useCallback(
    (deltaSec) => {
      const video = videoRef?.current;
      if (!video) return;
      const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const dur = resolveVideoDuration(video, effectiveDuration);
      const maxTime = dur > 0 ? dur : Infinity;
      const next = Math.max(0, Math.min(maxTime, cur + deltaSec));
      video.currentTime = next;
      setCurrentTime(next);
      if (dur > 0) {
        const nextNear = next / dur >= 0.92;
        setNearEndFlag(nextNear);
        if (!nextNear) setHasEnded(false);
      }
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
        setHasEnded(false);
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
      const nextMuted = !video.muted;
      video.muted = nextMuted;
      if (!nextMuted && (Number(video.volume) === 0 || !Number.isFinite(video.volume))) {
        video.volume = 1;
        setVolume(1);
      }
      setIsMuted(nextMuted);
      showToast(nextMuted ? 'Muted' : 'Unmuted');
    } else {
      setIsMuted((m) => {
        showToast(!m ? 'Muted' : 'Unmuted');
        return !m;
      });
    }
    revealAndResetTimer();
  }, [videoRef, revealAndResetTimer, showToast]);

  const handleVolumeChange = useCallback(
    (rawVal, { withToast = false } = {}) => {
      const clamped = Math.max(0, Math.min(1, Number(rawVal) || 0));
      const video = videoRef?.current;
      const nextMuted = clamped === 0;
      if (video) {
        video.volume = clamped;
        video.muted = nextMuted;
      }
      setVolume(clamped);
      setIsMuted(nextMuted);
      if (withToast) {
        showToast(`Volume ${Math.round(clamped * 100)}%`);
      }
      revealAndResetTimer();
    },
    [videoRef, revealAndResetTimer, showToast]
  );

  const handleWatchAgain = useCallback(() => {
    const video = videoRef?.current;
    setHasEnded(false);
    setNearEndFlag(false);
    setCurrentTime(0);
    if (video) {
      try {
        video.currentTime = 0;
      } catch {
        // ignore seek failure
      }
      if (typeof video.play === 'function') {
        Promise.resolve(video.play()).catch(() => {});
      }
    }
    setIsPlaying(true);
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
      setOverflowView('root');
      revealAndResetTimer();
      moreTriggerRef.current?.focus();
    },
    [videoRef, playbackSpeed, onSpeedChange, revealAndResetTimer]
  );

  const toggleCaptions = useCallback(() => {
    const video = videoRef?.current;
    const next = !captionsOn;
    setCaptionsOn(next);
    if (video?.textTracks) {
      try {
        for (let i = 0; i < video.textTracks.length; i += 1) {
          video.textTracks[i].mode = next ? 'showing' : 'disabled';
        }
      } catch {
        // Ignore textTracks mutation errors
      }
    }
    showToast(next ? 'Captions on' : 'Captions off');
    setOpenMenu(null);
    setOverflowView('root');
    revealAndResetTimer();
  }, [captionsOn, videoRef, showToast, revealAndResetTimer]);

  const handleCopyLink = useCallback(async () => {
    const urlToCopy =
      shareUrl ||
      (typeof window !== 'undefined' ? window.location.href : '');
    if (typeof onCopyLink === 'function') {
      onCopyLink(urlToCopy);
    } else if (urlToCopy && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(urlToCopy);
      } catch {
        // Ignore clipboard denial in non-secure test contexts
      }
    }
    showToast('Link copied');
    setOpenMenu(null);
    setOverflowView('root');
    revealAndResetTimer();
  }, [shareUrl, onCopyLink, showToast, revealAndResetTimer]);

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
        setOverflowView('root');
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
      const nextNear = clamped >= 0.92;
      setNearEndFlag(nextNear);
      if (!nextNear) setHasEnded(false);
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
        e.stopPropagation();
        seekBy(-5);
        showToast('-5s');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        seekBy(5);
        showToast('+5s');
      }
    },
    [seekBy, showToast]
  );

  // Desktop keyboard shortcuts inside Theatre
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onGlobalKeyDown = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target;
      const tag = target?.tagName;
      if (
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && target.type !== 'range') ||
        target?.isContentEditable ||
        target?.closest?.(
          '.suggest-sheet, [data-testid="comment-modal"], [data-testid="share-modal"], [data-testid="save-modal"], [data-testid="report-modal"]'
        )
      ) {
        return;
      }

      const key = e.key;
      const lower = typeof key === 'string' ? key.toLowerCase() : '';

      if (key === ' ' || lower === 'k') {
        e.preventDefault();
        const video = videoRef?.current;
        const willPause = video ? video.paused === false || isPlaying : isPlaying;
        togglePlayPause();
        showToast(willPause ? 'Paused' : 'Playing');
        return;
      }

      if (lower === 'j') {
        e.preventDefault();
        triggerRippleSeek('left');
        showToast('-10s');
        return;
      }

      if (lower === 'l') {
        e.preventDefault();
        triggerRippleSeek('right');
        showToast('+10s');
        return;
      }

      if (key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
        showToast('-5s');
        return;
      }

      if (key === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
        showToast('+5s');
        return;
      }

      if (key === 'ArrowUp') {
        e.preventDefault();
        const currentVol = isMuted ? 0 : (Number.isFinite(volume) ? volume : 1);
        handleVolumeChange(Math.round(Math.min(1, currentVol + 0.1) * 100) / 100, { withToast: true });
        return;
      }

      if (key === 'ArrowDown') {
        e.preventDefault();
        const currentVol = isMuted ? 0 : (Number.isFinite(volume) ? volume : 1);
        handleVolumeChange(Math.round(Math.max(0, currentVol - 0.1) * 100) / 100, { withToast: true });
        return;
      }

      if (lower === 'm') {
        e.preventDefault();
        toggleMute();
        return;
      }

      if (lower === 'f') {
        e.preventDefault();
        const fsTarget = theatreCtx?.overlayEl;
        try {
          if (document.fullscreenElement) {
            Promise.resolve(document.exitFullscreen?.()).catch(() => {});
            showToast('Exit fullscreen');
          } else if (fsTarget) {
            const reqFs =
              fsTarget.requestFullscreen ||
              fsTarget.webkitRequestFullscreen ||
              fsTarget.mozRequestFullScreen ||
              fsTarget.msRequestFullscreen;
            if (typeof reqFs === 'function') {
              Promise.resolve(reqFs.call(fsTarget)).catch(() => {});
            }
            showToast('Fullscreen');
          }
        } catch {
          // ignore fullscreen errors
        }
        return;
      }

      if (lower === 'c' && hasCaptions) {
        e.preventDefault();
        toggleCaptions();
        return;
      }

      if (key === '>' || (e.shiftKey && key === '.')) {
        e.preventDefault();
        const curIdx = THEATRE_SPEED_OPTIONS.indexOf(playbackSpeed);
        const nextRate =
          curIdx >= 0
            ? THEATRE_SPEED_OPTIONS[Math.min(THEATRE_SPEED_OPTIONS.length - 1, curIdx + 1)]
            : 1.25;
        selectSpeed(nextRate);
        showToast(`${nextRate}x`);
        return;
      }

      if (key === '<' || (e.shiftKey && key === ',')) {
        e.preventDefault();
        const curIdx = THEATRE_SPEED_OPTIONS.indexOf(playbackSpeed);
        const nextRate =
          curIdx >= 0 ? THEATRE_SPEED_OPTIONS[Math.max(0, curIdx - 1)] : 0.75;
        selectSpeed(nextRate);
        showToast(`${nextRate}x`);
        return;
      }

      if (/^[0-9]$/.test(key)) {
        e.preventDefault();
        const pctDigit = Number(key);
        const video = videoRef?.current;
        const dur = resolveVideoDuration(video, effectiveDuration);
        if (video && dur > 0) {
          const targetTime = (pctDigit / 10) * dur;
          video.currentTime = targetTime;
          setCurrentTime(targetTime);
          const nextNear = pctDigit / 10 >= 0.92;
          setNearEndFlag(nextNear);
          if (!nextNear) setHasEnded(false);
        }
        showToast(`${pctDigit * 10}%`);
        revealAndResetTimer();
      }
    };

    document.addEventListener('keydown', onGlobalKeyDown);
    return () => document.removeEventListener('keydown', onGlobalKeyDown);
  }, [
    videoRef,
    isPlaying,
    togglePlayPause,
    triggerRippleSeek,
    seekBy,
    isMuted,
    volume,
    handleVolumeChange,
    toggleMute,
    theatreCtx,
    hasCaptions,
    toggleCaptions,
    playbackSpeed,
    selectSpeed,
    effectiveDuration,
    revealAndResetTimer,
    showToast,
  ]);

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
    const activeRef = openMenu === 'quality' ? qualityMenuRef : openMenu === 'overflow' ? overflowMenuRef : null;
    if (!activeRef?.current) return undefined;
    const t = setTimeout(() => {
      const checked =
        activeRef.current.querySelector('[aria-checked="true"]') ||
        activeRef.current.querySelector('[role="menuitemradio"], [role="menuitem"]');
      checked?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, [openMenu, overflowView]);

  const handleRespectClick = useCallback(async () => {
    if (respectBusyRef.current) return;
    respectBusyRef.current = true;
    const prevRespected = optRespected;
    const prevCount = optRespectCount;
    const nextRespected = !prevRespected;
    const nextCount = Math.max(0, prevCount + (nextRespected ? 1 : -1));
    setOptRespected(nextRespected);
    setOptRespectCount(nextCount);
    revealAndResetTimer();
    try {
      const res = await onRespect?.();
      if (res && res.success === false) {
        setOptRespected(prevRespected);
        setOptRespectCount(prevCount);
      } else if (res && typeof res.totalRespects === 'number') {
        setOptRespectCount(res.totalRespects);
      }
    } catch {
      setOptRespected(prevRespected);
      setOptRespectCount(prevCount);
    } finally {
      respectBusyRef.current = false;
    }
  }, [optRespected, optRespectCount, onRespect, revealAndResetTimer]);

  const handleSaveClick = useCallback(async () => {
    if (saveBusyRef.current) return;
    saveBusyRef.current = true;
    const prevSaved = optSaved;
    const prevCount = optSaveCount;
    const shouldOptimisticToggle = prevSaved || !saveUsesPicker;
    if (shouldOptimisticToggle) {
      const nextSaved = !prevSaved;
      setOptSaved(nextSaved);
      setOptSaveCount(Math.max(0, prevCount + (nextSaved ? 1 : -1)));
    }
    revealAndResetTimer();
    try {
      const res = await onSave?.();
      if (shouldOptimisticToggle && res && res.success === false) {
        setOptSaved(prevSaved);
        setOptSaveCount(prevCount);
      }
    } catch {
      if (shouldOptimisticToggle) {
        setOptSaved(prevSaved);
        setOptSaveCount(prevCount);
      }
    } finally {
      saveBusyRef.current = false;
    }
  }, [optSaved, optSaveCount, saveUsesPicker, onSave, revealAndResetTimer]);

  const stopAndTrackHover = {
    onPointerEnter: () => setIsHoveringControl(true),
    onPointerLeave: () => {
      setIsHoveringControl(false);
      scheduleHideTimer();
    },
    onClick: (e) => e.stopPropagation(),
  };

  const creatorHandle = creator ? `@${String(creator).replace(/^@+/, '')}` : '';
  const hasCreatorTarget = Boolean(creatorId || creatorHandle);
  const aboveSeekNode =
    typeof renderAboveSeekBar === 'function'
      ? renderAboveSeekBar({ controlsVisible, nearEnd, progressPct, hasEnded })
      : null;

  const menuPlacement = rotated || !isDesktopBar ? 'upward' : 'downward';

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

      {/* Buffering spinner on waiting/stalled */}
      {isBuffering && !hasEnded && (
        <div
          data-testid="theatre-buffering-spinner"
          role="status"
          aria-label="Buffering video"
          className="theatre-buffering"
        >
          <span className="theatre-spinner" aria-hidden="true" />
        </div>
      )}

      {/* YouTube-style End Card when video finishes */}
      {hasEnded && (
        <section
          data-testid="theatre-end-card"
          aria-label="Video ended"
          className="theatre-end-card-backdrop"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="theatre-end-card">
            <div className="theatre-end-header">
              <div className="theatre-end-creator-row">
                <div className="theatre-end-avatar-wrap">
                  <MediaThumb
                    kind="avatar"
                    src={creatorAvatar}
                    username={creator || creatorHandle}
                    alt={creatorHandle || 'Creator'}
                    loading="eager"
                  />
                </div>
                <div className="theatre-end-meta">
                  {title && <div className="theatre-end-video-title">{title}</div>}
                  {hasCreatorTarget ? (
                    <button
                      type="button"
                      data-testid="theatre-end-creator-link"
                      className="theatre-end-creator-btn"
                      onClick={() => onCreatorClick?.({ id: creatorId, username: creator })}
                    >
                      {creatorHandle || 'Creator profile'}
                    </button>
                  ) : (
                    <span className="theatre-end-creator-handle">{creatorHandle}</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                data-testid="theatre-watch-again-btn"
                className="theatre-watch-again-btn"
                onClick={handleWatchAgain}
              >
                <RotateCcw size={16} aria-hidden="true" />
                <span>Watch again</span>
              </button>
            </div>

            {Array.isArray(upNextItems) && upNextItems.length > 0 && (
              <div data-testid="theatre-end-upnext-list" className="theatre-end-upnext-grid">
                {upNextItems.slice(0, 3).map((item, idx) => {
                  const { src: itemThumb, fallbackSrc: itemFallback, videoSrc: itemVid } =
                    getPostThumbSources(item);
                  const itemTitle =
                    item.caption || item.content?.caption || item.content?.text || 'Untitled video';
                  const rawUser = item.creator?.username || item.creatorUsername || 'creator';
                  const itemHandle = `@${String(rawUser).replace(/^@+/, '')}`;
                  return (
                    <button
                      key={String(item.id)}
                      type="button"
                      data-testid={`theatre-end-upnext-${item.id}`}
                      className="theatre-end-upnext-card"
                      onClick={() => (onSelectUpNext || onOpenSuggestions)?.(item, idx)}
                    >
                      <div className="theatre-end-upnext-thumb">
                        <MediaThumb
                          kind="post"
                          src={itemThumb}
                          fallbackSrc={itemFallback}
                          videoSrc={itemVid}
                          alt=""
                          loading="lazy"
                          style={{ aspectRatio: 'auto' }}
                        />
                      </div>
                      <span className="theatre-end-upnext-title">{itemTitle}</span>
                      <span className="theatre-end-upnext-handle">{itemHandle}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="theatre-end-actions">
              <button
                type="button"
                data-testid="theatre-end-save-btn"
                className={`theatre-end-action-btn${optSaved ? ' theatre-end-action-btn--active' : ''}`}
                onClick={handleSaveClick}
              >
                <BookmarkIcon active={Boolean(optSaved)} filled={true} size={18} />
                <span>{optSaved ? 'Saved' : 'Watch later'}</span>
              </button>

              <button
                type="button"
                data-testid="theatre-end-share-btn"
                className="theatre-end-action-btn"
                onClick={() => {
                  onShare?.();
                  revealAndResetTimer();
                }}
              >
                <ShareIcon filled={false} strokeWidth={2.2} size={18} />
                <span>Share</span>
              </button>
            </div>
          </div>
        </section>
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
        {/* Top bar: Exit, title/creator, spacer, [Quality desktop only], Mute, ⋮ overflow */}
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

          {(title || creatorHandle) && (
            <div className="theatre-title-block">
              {title && (
                <div data-testid="theatre-title" className="theatre-title" title={title}>
                  {title}
                </div>
              )}
              {hasCreatorTarget && (
                <button
                  type="button"
                  data-testid="theatre-creator-link"
                  className="theatre-creator-link"
                  onClick={() => onCreatorClick?.({ id: creatorId, username: creator })}
                >
                  {creatorAvatar && (
                    <img
                      src={creatorAvatar}
                      alt={creatorHandle || 'Creator'}
                      className="theatre-creator-avatar"
                    />
                  )}
                  <span>{creatorHandle || 'Creator profile'}</span>
                </button>
              )}
            </div>
          )}

          <div className="theatre-top-spacer" />

          <div className="theatre-top-actions">
            {showQualityChip && isDesktopBar && (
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
                    className="theatre-popover-menu theatre-popover-menu--downward"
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

            {isDesktopBar && (
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                data-testid="theatre-volume-slider"
                aria-label="Volume"
                className="theatre-volume-slider"
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
              />
            )}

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

            <div className="theatre-menu-anchor">
              <button
                ref={moreTriggerRef}
                type="button"
                data-testid="theatre-more-btn"
                aria-label="More options"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'overflow'}
                className="theatre-chip theatre-icon-chip"
                onClick={() => {
                  setOpenMenu((m) => (m === 'overflow' ? null : 'overflow'));
                  setOverflowView('root');
                  setControlsVisible(true);
                }}
              >
                <MoreVertical size={20} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Overflow menu (downward on desktop, upward above seek bar on mobile/rotated) */}
        {openMenu === 'overflow' && (
          <div
            ref={overflowMenuRef}
            data-testid="theatre-overflow-menu"
            data-placement={menuPlacement}
            role="menu"
            aria-label="Theatre options"
            className={`theatre-popover-menu theatre-overflow-popover theatre-popover-menu--${menuPlacement}`}
            onKeyDown={handleMenuKeyDown(overflowMenuRef)}
            {...stopAndTrackHover}
          >
            {overflowView === 'quality' && showQualityChip ? (
              <div data-testid="theatre-quality-menu" className="theatre-submenu">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="theatre-submenu-back"
                  className="theatre-menu-item theatre-menu-item--back"
                  onClick={() => setOverflowView('root')}
                >
                  <span className="theatre-menu-left">
                    <ChevronLeft size={16} aria-hidden="true" />
                    <span>Quality</span>
                  </span>
                </button>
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
                        setOverflowView('root');
                        revealAndResetTimer();
                        moreTriggerRef.current?.focus();
                      }}
                    >
                      <span>{opt.label}</span>
                      {active && <span aria-hidden="true" className="theatre-menu-dot" />}
                    </button>
                  );
                })}
              </div>
            ) : overflowView === 'speed' ? (
              <div data-testid="theatre-speed-menu" className="theatre-submenu">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="theatre-submenu-back"
                  className="theatre-menu-item theatre-menu-item--back"
                  onClick={() => setOverflowView('root')}
                >
                  <span className="theatre-menu-left">
                    <ChevronLeft size={16} aria-hidden="true" />
                    <span>Playback speed</span>
                  </span>
                </button>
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
            ) : (
              <>
                {showQualityChip && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="theatre-overflow-quality"
                    className="theatre-menu-item"
                    onClick={() => setOverflowView('quality')}
                  >
                    <span className="theatre-menu-left">
                      <SlidersHorizontal size={15} aria-hidden="true" />
                      <span>Quality</span>
                    </span>
                    <span className="theatre-menu-value">{selectedQuality}</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  data-testid="theatre-overflow-speed"
                  className="theatre-menu-item"
                  onClick={() => setOverflowView('speed')}
                >
                  <span className="theatre-menu-left">
                    <Gauge size={15} aria-hidden="true" />
                    <span>Playback speed</span>
                  </span>
                  <span className="theatre-menu-value">{playbackSpeed}x</span>
                </button>

                {hasCaptions && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="theatre-overflow-captions"
                    className="theatre-menu-item"
                    onClick={toggleCaptions}
                  >
                    <span className="theatre-menu-left">
                      <Captions size={15} aria-hidden="true" />
                      <span>Captions</span>
                    </span>
                    <span className="theatre-menu-value">{captionsOn ? 'On' : 'Off'}</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  data-testid="theatre-overflow-more-videos"
                  className="theatre-menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    setOverflowView('root');
                    onOpenSuggestions?.();
                  }}
                >
                  <span className="theatre-menu-left">
                    <Film size={15} aria-hidden="true" />
                    <span>More videos</span>
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  data-testid="theatre-overflow-report"
                  className="theatre-menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    setOverflowView('root');
                    onReport?.();
                  }}
                >
                  <span className="theatre-menu-left">
                    <Flag size={15} aria-hidden="true" />
                    <span>Report</span>
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  data-testid="theatre-overflow-copy-link"
                  className="theatre-menu-item"
                  onClick={handleCopyLink}
                >
                  <span className="theatre-menu-left">
                    <Link2 size={15} aria-hidden="true" />
                    <span>Copy link</span>
                  </span>
                </button>
              </>
            )}
          </div>
        )}

        {/* Centre transport: -10s, Play/Pause (64px), +10s (yields to buffering spinner) */}
        {!hasEnded && !isBuffering && (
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
        )}

        {/* Lower-right vertical engagement rail */}
        <div
          data-testid="theatre-right-rail"
          className={`theatre-right-rail${aboveSeekNode ? ' theatre-right-rail--above-rail' : ''}`}
          {...stopAndTrackHover}
        >
          <div className="theatre-rail-item">
            <button
              type="button"
              data-testid="theatre-respect-btn"
              aria-label={optRespected ? 'Remove respect' : 'Give respect'}
              aria-pressed={Boolean(optRespected)}
              className="theatre-chip theatre-icon-chip"
              style={{ color: optRespected ? '#FF073A' : '#FFFFFF' }}
              onClick={handleRespectClick}
            >
              <RespectIcon active={Boolean(optRespected)} filled={true} size={22} />
            </button>
            <span data-testid="theatre-respect-count" className="theatre-rail-count">
              {formatCompactCount(optRespectCount)}
            </span>
          </div>

          <div className="theatre-rail-item">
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
              <CommentIcon filled={false} strokeWidth={2.2} size={22} />
            </button>
            <span data-testid="theatre-comment-count" className="theatre-rail-count">
              {formatCompactCount(commentsCount)}
            </span>
          </div>

          <div className="theatre-rail-item">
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
              <ShareIcon filled={false} strokeWidth={2.2} size={22} />
            </button>
            <span data-testid="theatre-share-count" className="theatre-rail-count">
              {formatCompactCount(sharesCount)}
            </span>
          </div>

          <div className="theatre-rail-item">
            <button
              type="button"
              data-testid="theatre-save-btn"
              aria-label={optSaved ? 'Remove from saved' : 'Save'}
              aria-pressed={Boolean(optSaved)}
              className="theatre-chip theatre-icon-chip"
              style={{ color: optSaved ? '#FF073A' : '#FFFFFF' }}
              onClick={handleSaveClick}
            >
              <BookmarkIcon active={Boolean(optSaved)} filled={true} size={22} />
            </button>
            <span data-testid="theatre-save-count" className="theatre-rail-count">
              {formatCompactCount(optSaveCount)}
            </span>
          </div>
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

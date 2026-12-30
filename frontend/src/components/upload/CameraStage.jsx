import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clapperboard, Film, Image as ImageIcon, RefreshCcw, Timer, X, Zap } from 'lucide-react';
import GallerySheet from './GallerySheet';
import TextComposer from './TextComposer';
import { lockScroll, unlockScroll } from '../../utils/scrollLock';
import { API_URL } from '../../api';
import './CameraStage.css';

const HOLD_TO_RECORD_MS = 120;
const MAX_RECORD_SECONDS = 90;
const SWIPE_MODE_THRESHOLD_PX = 36;

export const CAMERA_MODE_ORDER = ['reel', 'long_form', 'photo', 'text'];
export const CAMERA_MODE_LABELS = {
  reel: 'Reels',
  long_form: 'Long-form',
  photo: 'Photo',
  text: 'Text',
};

export function pickSupportedRecorderMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/mp4;codecs=h264,aac',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

function formatTimerChip(seconds) {
  const secs = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function CameraStage({
  cameraMode = 'reel',
  onCameraModeChange,
  adjustments,
  onAdjustmentsChange,
  coverText,
  onCoverTextChange,
  selectedAudio,
  onSelectAudio,
  resumableSession,
  onResumeSessionClick,
  onDiscardSessionClick,
  galleryItems = [],
  onClose,
  onCaptureComplete,
  onSelectGalleryItem,
  onPickGalleryFiles,
  onTextPostPublished,
  uploadHookOptions,
  cameraErrorNotice,
}) {
  const activeMode = CAMERA_MODE_ORDER.includes(cameraMode) ? cameraMode : 'reel';
  const [facingMode, setFacingMode] = useState('environment');
  const [cameraState, setCameraState] = useState('requesting'); // 'requesting' | 'ready' | 'denied'
  const [flashOn, setFlashOn] = useState(false);
  const [timerDelaySec, setTimerDelaySec] = useState(0); // 0 | 3 | 10
  const [countdownSec, setCountdownSec] = useState(0);

  const [isPressed, setIsPressed] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hintMessage, setHintMessage] = useState('');
  const [modeBadgeTick, setModeBadgeTick] = useState(0);
  const [showModeToast, setShowModeToast] = useState(false);
  const [focusRing, setFocusRing] = useState(null);

  const [activeTool, setActiveTool] = useState(null); // 'text' | 'audio' | 'adjust' | null
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [textComposerOpen, setTextComposerOpen] = useState(false);
  const [audioTracks, setAudioTracks] = useState([]);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const photoPickerRef = useRef(null);
  const chunksRef = useRef([]);
  const holdTimerRef = useRef(null);
  const recordIntervalRef = useRef(null);
  const countdownIntervalRef = useRef(null);
  const focusTimerRef = useRef(null);
  const hintTimerRef = useRef(null);
  const modeToastTimerRef = useRef(null);
  const dragCancelStartXRef = useRef(null);
  const cancelledByDragRef = useRef(false);
  const recordingActiveRef = useRef(false);
  const bottomSwipeStartXRef = useRef(null);
  const swipeGestureKindRef = useRef(null); // 'touch' | 'pointer' | null
  const activeModeRef = useRef(activeMode);
  activeModeRef.current = activeMode;

  const showHint = useCallback((msg) => {
    setHintMessage(msg);
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => setHintMessage(''), 2400);
  }, []);

  useEffect(() => {
    lockScroll('camera-stage');
    return () => {
      unlockScroll('camera-stage');
    };
  }, []);

  const stopCameraTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks?.().forEach((t) => t.stop?.());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const selectCameraMode = useCallback(
    (nextMode, { fromSwipe = false } = {}) => {
      if (recordingActiveRef.current) return;
      const target = CAMERA_MODE_ORDER.includes(nextMode) ? nextMode : 'reel';
      const changed = target !== activeModeRef.current;
      if (changed) {
        onCameraModeChange?.(target);
        setModeBadgeTick((k) => k + 1);
        setShowModeToast(true);
        if (modeToastTimerRef.current) clearTimeout(modeToastTimerRef.current);
        modeToastTimerRef.current = setTimeout(() => setShowModeToast(false), 1600);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(10);
        }
      }
      if (!fromSwipe) {
        if (target === 'text') {
          setTextComposerOpen(true);
        } else if (target === 'photo' && !changed) {
          photoPickerRef.current?.click();
        }
      }
    },
    [onCameraModeChange]
  );

  // Request back camera ('environment') once per mount / flip; adjust track constraints smoothly on mode switch
  const videoAspectMode = activeMode === 'long_form' ? 'long_form' : 'reel';
  const videoAspectModeRef = useRef(videoAspectMode);
  videoAspectModeRef.current = videoAspectMode;

  useEffect(() => {
    let cancelled = false;
    async function initCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setCameraState('denied');
        return;
      }
      setCameraState('requesting');
      const videoConstraints =
        videoAspectModeRef.current === 'long_form'
          ? { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode, width: { ideal: 720 }, height: { ideal: 1280 } };
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: true,
        });
        if (cancelled) {
          stream.getTracks?.().forEach((t) => t.stop?.());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        setCameraState('ready');
      } catch {
        if (!cancelled) setCameraState('denied');
      }
    }
    initCamera();
    return () => {
      cancelled = true;
      stopCameraTracks();
    };
  }, [facingMode, stopCameraTracks]);

  useEffect(() => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track?.applyConstraints) return;
    const nextConstraints =
      videoAspectMode === 'long_form'
        ? { width: { ideal: 1280 }, height: { ideal: 720 } }
        : { width: { ideal: 720 }, height: { ideal: 1280 } };
    try {
      const p = track.applyConstraints(nextConstraints);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Ignore constraint rejection on constrained webcams
    }
  }, [videoAspectMode]);

  // Clear timers on unmount
  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      if (modeToastTimerRef.current) clearTimeout(modeToastTimerRef.current);
    };
  }, []);

  const handleToggleFlash = async () => {
    const nextFlash = !flashOn;
    setFlashOn(nextFlash);
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (track?.applyConstraints) {
      try {
        await track.applyConstraints({ advanced: [{ torch: nextFlash }] });
      } catch {
        // Device camera does not support torch constraint
      }
    }
  };

  const handleFlipCamera = () => {
    if (isRecording) return;
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleCycleTimer = () => {
    if (isRecording) return;
    setTimerDelaySec((prev) => (prev === 0 ? 3 : prev === 3 ? 10 : 0));
  };

  const handlePreviewTap = (e) => {
    if (e.target?.closest?.('button, input, section[role="dialog"]')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setFocusRing({ x, y, key: Date.now() });
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    focusTimerRef.current = setTimeout(() => setFocusRing(null), 260);
  };

  const stopRecordingInternal = useCallback((cancelled = false) => {
    cancelledByDragRef.current = cancelled;
    if (recordIntervalRef.current) {
      clearInterval(recordIntervalRef.current);
      recordIntervalRef.current = null;
    }
    if (!recordingActiveRef.current) return;
    recordingActiveRef.current = false;
    setIsRecording(false);
    setIsPressed(false);
    navigator.vibrate?.(15);

    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore stop errors
      }
    }
  }, []);

  const beginRecording = useCallback(() => {
    if (recordingActiveRef.current) return;
    const activeStream = streamRef.current;
    if (!activeStream || typeof MediaRecorder === 'undefined') {
      showHint('Camera not ready — pick from Gallery');
      setIsPressed(false);
      return;
    }

    const mimeType = pickSupportedRecorderMime() || 'video/webm';
    chunksRef.current = [];
    let recorder;
    try {
      const opts = mimeType
        ? { mimeType, videoBitsPerSecond: 4000000 }
        : { videoBitsPerSecond: 4000000 };
      recorder = new MediaRecorder(activeStream, opts);
    } catch {
      recorder = new MediaRecorder(activeStream);
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      if (cancelledByDragRef.current) {
        chunksRef.current = [];
        return;
      }
      const resolvedMime = (recorder.mimeType || mimeType || 'video/webm').split(';')[0];
      const ext = resolvedMime === 'video/mp4' ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type: resolvedMime });
      const file = new File([blob], `drandee-${Date.now()}.${ext}`, {
        type: resolvedMime,
        lastModified: Date.now(),
      });
      const capturedMode = activeModeRef.current === 'long_form' ? 'long_form' : 'reel';
      onCaptureComplete?.(file, { mode: capturedMode, fromCamera: true });
    };

    recorderRef.current = recorder;
    cancelledByDragRef.current = false;
    recordingActiveRef.current = true;
    setIsRecording(true);
    setElapsedSec(0);
    setActiveTool(null);
    navigator.vibrate?.(20);
    recorder.start(250);

    const enforceReelCap = activeModeRef.current === 'reel';
    recordIntervalRef.current = setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (enforceReelCap && next >= MAX_RECORD_SECONDS) {
          showHint('Max 90 seconds');
          stopRecordingInternal(false);
          return MAX_RECORD_SECONDS;
        }
        return next;
      });
    }, 1000);
  }, [onCaptureComplete, showHint, stopRecordingInternal]);

  const startWithOptionalCountdown = useCallback(() => {
    if (timerDelaySec <= 0) {
      beginRecording();
      return;
    }
    setCountdownSec(timerDelaySec);
    let rem = timerDelaySec;
    countdownIntervalRef.current = setInterval(() => {
      rem -= 1;
      setCountdownSec(rem);
      if (rem <= 0) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
        beginRecording();
      }
    }, 1000);
  }, [beginRecording, timerDelaySec]);

  const handleRecordPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (activeModeRef.current === 'photo' || activeModeRef.current === 'text') {
      return;
    }
    if (recordingActiveRef.current) {
      stopRecordingInternal(false);
      return;
    }
    dragCancelStartXRef.current = e.clientX ?? 0;
    setIsPressed(true);
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      startWithOptionalCountdown();
    }, HOLD_TO_RECORD_MS);
  };

  const handleRecordPointerMove = (e) => {
    if (!recordingActiveRef.current || dragCancelStartXRef.current === null) return;
    const dx = (e.clientX ?? 0) - dragCancelStartXRef.current;
    if (dx < -90) {
      dragCancelStartXRef.current = null;
      showHint('Recording cancelled');
      stopRecordingInternal(true);
    }
  };

  const handleRecordPointerUp = () => {
    if (activeModeRef.current === 'photo') {
      photoPickerRef.current?.click();
      return;
    }
    if (activeModeRef.current === 'text') {
      setTextComposerOpen(true);
      return;
    }
    dragCancelStartXRef.current = null;
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
      setIsPressed(false);
      showHint('Hold to record');
      return;
    }
    if (recordingActiveRef.current) {
      stopRecordingInternal(false);
    } else {
      setIsPressed(false);
    }
  };

  const handleBottomSwipeStart = (clientX, target, kind = 'touch') => {
    if (recordingActiveRef.current) return;
    if (target?.closest?.('[data-testid="record-button"]')) return;
    swipeGestureKindRef.current = kind;
    bottomSwipeStartXRef.current = clientX;
  };

  const handleBottomSwipeEnd = (clientX, kind = 'touch') => {
    if (swipeGestureKindRef.current && swipeGestureKindRef.current !== kind) return;
    const startX = bottomSwipeStartXRef.current;
    bottomSwipeStartXRef.current = null;
    swipeGestureKindRef.current = null;
    if (startX == null || recordingActiveRef.current) return;
    const dx = clientX - startX;
    if (Math.abs(dx) < SWIPE_MODE_THRESHOLD_PX) return;
    const idx = CAMERA_MODE_ORDER.indexOf(activeModeRef.current);
    const delta = dx < 0 ? 1 : -1;
    const nextIdx = (idx + delta + CAMERA_MODE_ORDER.length) % CAMERA_MODE_ORDER.length;
    selectCameraMode(CAMERA_MODE_ORDER[nextIdx], { fromSwipe: true });
  };

  const handlePhotoModeInputChange = (e) => {
    const picked = Array.from(e.target?.files || []);
    if (e.target) e.target.value = '';
    if (picked.length > 0) {
      onPickGalleryFiles?.(picked);
    }
  };

  const handleOpenAudioPicker = async () => {
    setActiveTool((prev) => (prev === 'audio' ? null : 'audio'));
    if (audioTracks.length === 0 && typeof window.fetch === 'function') {
      try {
        const res = await window.fetch(`${API_URL}/api/audio/library`);
        const data = await res?.json?.();
        if (data?.audios) setAudioTracks(data.audios);
      } catch {
        setAudioTracks([]);
      }
    }
  };

  const filterCss = `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`;

  return (
    <div
      className={`camera-stage${isRecording ? ' camera-stage--recording' : ''}`}
      data-testid="camera-stage"
      onClick={handlePreviewTap}
    >
      <div className="camera-stage__viewport">
        <div
          className={`camera-stage__frame${activeMode === 'long_form' ? ' camera-stage__frame--native' : ''}`}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`camera-stage__video${facingMode === 'user' ? ' camera-stage__video--mirrored' : ''}`}
            style={{ filter: filterCss }}
            aria-label="Live camera preview"
          />

          {cameraState === 'denied' && (
            <div className="camera-stage__fallback" data-testid="camera-fallback">
              <p className="camera-stage__fallback-title">Camera preview unavailable</p>
              <p className="camera-stage__fallback-sub">
                Grant camera access or choose a video or photo from your Gallery.
              </p>
              <button
                type="button"
                className="camera-stage__mini-btn camera-stage__mini-btn--primary"
                onClick={() => setGalleryOpen(true)}
              >
                Open Gallery
              </button>
            </div>
          )}

          {coverText && (
            <div className="camera-stage__overlay-preview" aria-live="polite">
              {coverText}
            </div>
          )}

          {focusRing && (
            <div
              key={focusRing.key}
              className="camera-stage__focus-ring"
              style={{ left: focusRing.x, top: focusRing.y }}
              aria-hidden="true"
            />
          )}
        </div>
      </div>

      {/* Top Bar */}
      <div className="camera-stage__top">
        <button
          type="button"
          className="camera-stage__icon-btn"
          onClick={onClose}
          aria-label="Close camera"
        >
          <X size={20} />
        </button>

        <div className="camera-stage__top-right">
          <button
            type="button"
            className={`camera-stage__icon-btn${timerDelaySec > 0 ? ' camera-stage__icon-btn--active' : ''}`}
            onClick={handleCycleTimer}
            aria-label="Timer"
            disabled={isRecording}
            title={timerDelaySec > 0 ? `Timer ${timerDelaySec}s` : 'Timer'}
          >
            <Timer size={18} />
          </button>
          <button
            type="button"
            className={`camera-stage__icon-btn${flashOn ? ' camera-stage__icon-btn--active' : ''}`}
            onClick={handleToggleFlash}
            aria-label="Toggle flash"
            aria-pressed={flashOn}
          >
            <Zap size={18} />
          </button>
          <button
            type="button"
            className="camera-stage__icon-btn"
            onClick={handleFlipCamera}
            aria-label="Flip camera"
            disabled={isRecording}
          >
            <RefreshCcw size={18} />
          </button>
        </div>
      </div>

      {/* Resumable upload banner */}
      {resumableSession && !isRecording && (
        <div className="camera-stage__resume-pill" role="region" aria-label="Resumable upload">
          <p className="camera-stage__resume-text">
            Continue your upload ({resumableSession.percent}%)
          </p>
          <div className="camera-stage__resume-actions">
            <button
              type="button"
              className="camera-stage__mini-btn camera-stage__mini-btn--primary"
              onClick={() => onResumeSessionClick?.(resumableSession)}
            >
              Resume
            </button>
            <button
              type="button"
              className="camera-stage__mini-btn"
              onClick={() => onDiscardSessionClick?.(resumableSession)}
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Right vertical rail (labels hidden during recording) */}
      <div className="camera-stage__rail" aria-label="Camera tools">
        {!isRecording && (
          <>
            <button
              type="button"
              className="camera-stage__rail-btn"
              onClick={() => setActiveTool((prev) => (prev === 'text' ? null : 'text'))}
              aria-label="Text overlay"
            >
              <span className="camera-stage__rail-glyph">Aa</span>
              <span className="camera-stage__rail-label">Text</span>
            </button>
            <button
              type="button"
              className="camera-stage__rail-btn"
              onClick={handleOpenAudioPicker}
              aria-label="Audio picker"
            >
              <span className="camera-stage__rail-glyph">♪</span>
              <span className="camera-stage__rail-label">Audio</span>
            </button>
            <button
              type="button"
              className="camera-stage__rail-btn"
              onClick={() => setActiveTool((prev) => (prev === 'adjust' ? null : 'adjust'))}
              aria-label="Adjust image"
            >
              <span className="camera-stage__rail-glyph">⚙</span>
              <span className="camera-stage__rail-label">Adjust</span>
            </button>
            <button
              type="button"
              className="camera-stage__rail-btn"
              disabled
              aria-label="Trim video"
            >
              <span className="camera-stage__rail-glyph">✂</span>
              <span className="camera-stage__rail-label">Trim</span>
            </button>
          </>
        )}
      </div>

      {/* Inline tool drawers */}
      {activeTool === 'text' && !isRecording && (
        <div className="camera-stage__drawer" role="region" aria-label="Text overlay editor">
          <label htmlFor="camera-overlay-text" style={{ fontSize: 13, fontWeight: 600 }}>
            Cover / overlay text (max 40)
          </label>
          <input
            id="camera-overlay-text"
            type="text"
            maxLength={40}
            value={coverText}
            onChange={(e) => onCoverTextChange?.(e.target.value.slice(0, 40))}
            placeholder="Add text..."
            style={{
              minHeight: 44,
              borderRadius: 12,
              border: '1px solid rgba(255,255,255,0.16)',
              background: '#1c1c22',
              color: '#ffffff',
              padding: '0 12px',
              fontSize: 15,
            }}
          />
          <button
            type="button"
            className="camera-stage__mini-btn camera-stage__mini-btn--primary"
            onClick={() => setActiveTool(null)}
          >
            Done
          </button>
        </div>
      )}

      {activeTool === 'audio' && !isRecording && (
        <div className="camera-stage__drawer" role="region" aria-label="Audio selection">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 15 }}>Audio</strong>
            <button type="button" className="camera-stage__mini-btn" onClick={() => setActiveTool(null)}>
              Close
            </button>
          </div>
          <button
            type="button"
            className={`camera-stage__mini-btn${!selectedAudio ? ' camera-stage__mini-btn--primary' : ''}`}
            onClick={() => {
              onSelectAudio?.(null);
              setActiveTool(null);
            }}
          >
            Original audio
          </button>
          {audioTracks.slice(0, 5).map((track) => (
            <button
              key={track.id}
              type="button"
              className="camera-stage__mini-btn"
              onClick={() => {
                onSelectAudio?.(track);
                setActiveTool(null);
              }}
            >
              {track.name} — {track.artist || 'Drandee'}
            </button>
          ))}
        </div>
      )}

      {activeTool === 'adjust' && !isRecording && (
        <div className="camera-stage__drawer" role="region" aria-label="Camera adjustments">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 15 }}>Adjust</strong>
            <button type="button" className="camera-stage__mini-btn" onClick={() => setActiveTool(null)}>
              Done
            </button>
          </div>
          <label style={{ fontSize: 13 }}>
            Brightness ({adjustments.brightness}%)
            <input
              type="range"
              min={60}
              max={140}
              value={adjustments.brightness}
              onChange={(e) => onAdjustmentsChange?.({ ...adjustments, brightness: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#ff073a' }}
            />
          </label>
          <label style={{ fontSize: 13 }}>
            Contrast ({adjustments.contrast}%)
            <input
              type="range"
              min={60}
              max={140}
              value={adjustments.contrast}
              onChange={(e) => onAdjustmentsChange?.({ ...adjustments, contrast: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#ff073a' }}
            />
          </label>
          <label style={{ fontSize: 13 }}>
            Saturation ({adjustments.saturation}%)
            <input
              type="range"
              min={0}
              max={180}
              value={adjustments.saturation}
              onChange={(e) => onAdjustmentsChange?.({ ...adjustments, saturation: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#ff073a' }}
            />
          </label>
        </div>
      )}

      {countdownSec > 0 && (
        <div className="camera-stage__countdown" aria-live="assertive">
          {countdownSec}
        </div>
      )}

      {/* Recording timer chip */}
      {isRecording && (
        <div className="camera-stage__timer-chip" role="status" data-testid="recording-timer-chip">
          <span className="camera-stage__red-dot" aria-hidden="true" />
          <span>{formatTimerChip(elapsedSec)}</span>
        </div>
      )}

      {(hintMessage || cameraErrorNotice) && (
        <div className="camera-stage__toast" role="alert">
          {cameraErrorNotice || hintMessage}
        </div>
      )}

      {showModeToast && (
        <div
          key={modeBadgeTick}
          className="camera-stage__mode-toast"
          role="status"
          data-testid="camera-mode-toast"
        >
          {CAMERA_MODE_LABELS[activeMode]}
        </div>
      )}

      {/* Bottom Bar */}
      <div
        className="camera-stage__bottom"
        data-testid="camera-bottom-bar"
        onTouchStart={(e) => handleBottomSwipeStart(e.touches?.[0]?.clientX ?? null, e.target, 'touch')}
        onTouchEnd={(e) => {
          const x = e.changedTouches?.[0]?.clientX;
          if (x !== undefined) handleBottomSwipeEnd(x, 'touch');
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
            handleBottomSwipeStart(e.clientX, e.target, 'pointer');
          }
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
            handleBottomSwipeEnd(e.clientX, 'pointer');
          }
        }}
      >
        <div className="camera-stage__bottom-main">
          {/* Left third: 2-tab vertical stack (Reels / Long-form) */}
          <div className="camera-stage__mode-stack camera-stage__mode-stack--left" role="group" aria-label="Video format modes">
            {!isRecording && (
              <>
                <button
                  type="button"
                  data-testid="camera-mode-reel"
                  aria-pressed={activeMode === 'reel'}
                  className={`camera-stage__mode-tab${activeMode === 'reel' ? ' camera-stage__mode-tab--active' : ''}`}
                  onClick={() => selectCameraMode('reel')}
                >
                  <Film size={14} aria-hidden="true" />
                  <span className="camera-stage__mode-tab-text">Reels</span>
                </button>
                <button
                  type="button"
                  data-testid="camera-mode-long_form"
                  aria-pressed={activeMode === 'long_form'}
                  className={`camera-stage__mode-tab${activeMode === 'long_form' ? ' camera-stage__mode-tab--active' : ''}`}
                  onClick={() => selectCameraMode('long_form')}
                >
                  <Clapperboard size={14} aria-hidden="true" />
                  <span className="camera-stage__mode-tab-text">Long-form</span>
                </button>
              </>
            )}
          </div>

          {/* Center: stationary white-fill record button + fixed-height label */}
          <div className="camera-stage__center-slot">
            <button
              type="button"
              className={`camera-stage__record-wrap${isPressed ? ' camera-stage__record-wrap--pressed' : ''}${isRecording ? ' camera-stage__record-wrap--recording' : ''}`}
              onPointerDown={handleRecordPointerDown}
              onPointerMove={handleRecordPointerMove}
              onPointerUp={handleRecordPointerUp}
              onPointerCancel={handleRecordPointerUp}
              aria-label={
                isRecording
                  ? 'Stop recording'
                  : activeMode === 'photo'
                  ? 'Choose photo'
                  : activeMode === 'text'
                  ? 'Open text composer'
                  : 'Hold to record'
              }
              data-testid="record-button"
            >
              <span className="camera-stage__record-core" aria-hidden="true" />
            </button>
            <span
              className={`camera-stage__record-label${activeMode === 'photo' || activeMode === 'text' ? ' camera-stage__record-label--hidden' : ''}`}
              data-testid="camera-record-label"
              aria-hidden={activeMode === 'photo' || activeMode === 'text'}
            >
              {activeMode === 'reel' ? 'Hold for reel' : activeMode === 'long_form' ? 'Hold to record' : 'Hold to record'}
            </span>
          </div>

          {/* Right third: 2-tab vertical stack (Photo / Text) */}
          <div className="camera-stage__mode-stack camera-stage__mode-stack--right" role="group" aria-label="Photo and text modes">
            {!isRecording && (
              <>
                <button
                  type="button"
                  data-testid="camera-mode-photo"
                  aria-pressed={activeMode === 'photo'}
                  className={`camera-stage__mode-tab${activeMode === 'photo' ? ' camera-stage__mode-tab--active' : ''}`}
                  onClick={() => selectCameraMode('photo')}
                >
                  <ImageIcon size={14} aria-hidden="true" />
                  <span className="camera-stage__mode-tab-text">Photo</span>
                </button>
                <button
                  type="button"
                  data-testid="camera-mode-text"
                  aria-label="Text post"
                  aria-pressed={activeMode === 'text'}
                  className={`camera-stage__mode-tab${activeMode === 'text' ? ' camera-stage__mode-tab--active' : ''}`}
                  onClick={() => selectCameraMode('text')}
                >
                  <span className="camera-stage__text-aa" aria-hidden="true">Aa</span>
                  <span className="camera-stage__mode-tab-text">Text</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Bottom gallery / utility swipe strip */}
        {!isRecording && (
          <div className="camera-stage__gallery-strip" data-testid="camera-swipe-strip">
            <button
              type="button"
              className="camera-stage__pill"
              onClick={() => setGalleryOpen(true)}
              aria-label="Open gallery"
            >
              Gallery
            </button>
            <button
              type="button"
              className="camera-stage__pill"
              onClick={handleFlipCamera}
              aria-label="Flip"
            >
              Flip
            </button>
          </div>
        )}
      </div>

      <input
        ref={photoPickerRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handlePhotoModeInputChange}
        style={{ display: 'none' }}
        data-testid="camera-photo-picker"
      />

      <TextComposer
        isOpen={textComposerOpen}
        onClose={() => setTextComposerOpen(false)}
        uploadHookOptions={uploadHookOptions}
        onPublished={(post) => {
          setTextComposerOpen(false);
          onTextPostPublished?.(post);
        }}
      />

      <GallerySheet
        isOpen={galleryOpen}
        items={galleryItems}
        defaultTab={activeMode === 'photo' ? 'photos' : 'videos'}
        onClose={() => setGalleryOpen(false)}
        onSelectItem={(item) => {
          setGalleryOpen(false);
          onSelectGalleryItem?.(item);
        }}
        onFilesPicked={(files) => {
          onPickGalleryFiles?.(files);
        }}
      />
    </div>
  );
}

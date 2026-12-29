import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCcw, Timer, X, Zap } from 'lucide-react';
import GallerySheet from './GallerySheet';
import TextComposer from './TextComposer';
import { lockScroll, unlockScroll } from '../../utils/scrollLock';
import { API_URL } from '../../api';
import './CameraStage.css';

const HOLD_TO_RECORD_MS = 120;
const MAX_RECORD_SECONDS = 90;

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
  const [facingMode, setFacingMode] = useState('environment');
  const [cameraState, setCameraState] = useState('requesting'); // 'requesting' | 'ready' | 'denied'
  const [flashOn, setFlashOn] = useState(false);
  const [timerDelaySec, setTimerDelaySec] = useState(0); // 0 | 3 | 10
  const [countdownSec, setCountdownSec] = useState(0);

  const [isPressed, setIsPressed] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hintMessage, setHintMessage] = useState('');
  const [focusRing, setFocusRing] = useState(null);

  const [activeTool, setActiveTool] = useState(null); // 'text' | 'audio' | 'adjust' | null
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [textComposerOpen, setTextComposerOpen] = useState(false);
  const [audioTracks, setAudioTracks] = useState([]);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const holdTimerRef = useRef(null);
  const recordIntervalRef = useRef(null);
  const countdownIntervalRef = useRef(null);
  const focusTimerRef = useRef(null);
  const hintTimerRef = useRef(null);
  const dragCancelStartXRef = useRef(null);
  const cancelledByDragRef = useRef(false);
  const recordingActiveRef = useRef(false);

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

  // Request back camera ('environment') immediately on mount / flip
  useEffect(() => {
    let cancelled = false;
    async function initCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setCameraState('denied');
        return;
      }
      setCameraState('requesting');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 720 }, height: { ideal: 1280 } },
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

  // Clear timers on unmount
  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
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
      onCaptureComplete?.(file);
    };

    recorderRef.current = recorder;
    cancelledByDragRef.current = false;
    recordingActiveRef.current = true;
    setIsRecording(true);
    setElapsedSec(0);
    setActiveTool(null);
    navigator.vibrate?.(20);
    recorder.start(250);

    recordIntervalRef.current = setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (next >= MAX_RECORD_SECONDS) {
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
        <div className="camera-stage__frame">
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

      {/* Bottom Bar */}
      <div className="camera-stage__bottom">
        <div className="camera-stage__bottom-left">
          {!isRecording && (
            <button
              type="button"
              className="camera-stage__pill"
              onClick={() => setGalleryOpen(true)}
              aria-label="Open gallery"
            >
              Gallery
            </button>
          )}
        </div>

        <button
          type="button"
          className={`camera-stage__record-wrap${isPressed ? ' camera-stage__record-wrap--pressed' : ''}${isRecording ? ' camera-stage__record-wrap--recording' : ''}`}
          onPointerDown={handleRecordPointerDown}
          onPointerMove={handleRecordPointerMove}
          onPointerUp={handleRecordPointerUp}
          onPointerCancel={handleRecordPointerUp}
          aria-label={isRecording ? 'Stop recording' : 'Hold to record'}
          data-testid="record-button"
        >
          <span className="camera-stage__record-core" aria-hidden="true" />
        </button>

        <div className="camera-stage__bottom-right">
          {!isRecording && (
            <>
              <button
                type="button"
                className="camera-stage__pill camera-stage__pill--text"
                onClick={() => setTextComposerOpen(true)}
                aria-label="Text post"
              >
                <span className="camera-stage__text-aa" aria-hidden="true">Aa</span>
                <span>Text</span>
              </button>
              <button
                type="button"
                className="camera-stage__pill"
                onClick={handleFlipCamera}
                aria-label="Flip"
              >
                Flip
              </button>
            </>
          )}
        </div>
      </div>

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

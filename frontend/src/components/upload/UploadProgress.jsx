import React from 'react';
import './UploadProgress.css';

export function formatSpeed(bytesPerSec) {
  const speed = Number(bytesPerSec || 0);
  if (speed <= 0) return '0 B/s';
  if (speed < 1024) return `${Math.round(speed)} B/s`;
  if (speed < 1024 * 1024) return `${Math.round(speed / 1024)} KB/s`;
  return `${(speed / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatEta(etaSeconds) {
  if (etaSeconds === null || etaSeconds === undefined || Number.isNaN(Number(etaSeconds))) {
    return 'Calculating...';
  }
  const secs = Math.max(0, Math.round(Number(etaSeconds)));
  if (secs === 0) return '0s left';
  if (secs < 60) return `${secs}s left`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s left`;
}

function getStatusLabel(state, paused) {
  if (paused && state === 'uploading') return 'Paused';
  switch (state) {
    case 'uploading':
      return 'Uploading video';
    case 'processing':
      return 'Finalizing upload...';
    case 'done':
      return 'Upload complete';
    case 'failed':
      return 'Upload failed';
    default:
      return 'Ready to upload';
  }
}

export default function UploadProgress({
  state = 'idle',
  progress = { uploadedBytes: 0, totalBytes: 0, percent: 0, bytesPerSec: 0, etaSeconds: null },
  paused = false,
  warning = null,
  resumedFromPercent = null,
  error = null,
  fileName = 'Video',
  hideWhenIdle = false,
  onConfirmWarning,
  onPause,
  onResume,
  onRetry,
  onCancel,
}) {
  if (hideWhenIdle && state === 'idle' && !warning) {
    return null;
  }

  const rawPercent = state === 'done' ? 100 : Number(progress?.percent || 0);
  const percent = Math.max(0, Math.min(100, Math.round(rawPercent)));
  const statusLabel = getStatusLabel(state, paused);
  const showProgressBar = state === 'uploading' || state === 'processing' || state === 'done' || state === 'failed';

  return (
    <section
      className={`chunk-upload-card chunk-upload-card--${state}`}
      data-upload-state={state}
      aria-label="Video upload status"
    >
      <div className="chunk-upload-card__header">
        <div className="chunk-upload-card__title-group">
          <span className="chunk-upload-card__filename">{fileName}</span>
          <span className="chunk-upload-card__status">{statusLabel}</span>
        </div>
        {showProgressBar && (
          <span className="chunk-upload-card__percent">{percent}%</span>
        )}
      </div>

      {resumedFromPercent !== null && resumedFromPercent > 0 && state !== 'done' && (
        <div className="chunk-upload-card__resumed" role="status">
          Resumed from {Math.round(resumedFromPercent)}%
        </div>
      )}

      {warning && (
        <div className="chunk-upload-card__warning" role="alert">
          <p className="chunk-upload-card__warning-text">{warning}</p>
          <div className="chunk-upload-card__actions">
            <button
              type="button"
              className="chunk-upload-card__btn chunk-upload-card__btn--primary"
              onClick={onConfirmWarning}
            >
              Continue
            </button>
            <button
              type="button"
              className="chunk-upload-card__btn chunk-upload-card__btn--secondary"
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showProgressBar && (
        <>
          <div
            className="chunk-upload-card__track"
            role="progressbar"
            aria-label="Upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={`${percent}%`}
          >
            <div
              className={`chunk-upload-card__fill${paused ? ' chunk-upload-card__fill--paused' : ''}${state === 'done' ? ' chunk-upload-card__fill--done' : ''}`}
              style={{ width: `${percent}%` }}
            />
          </div>

          {state === 'uploading' && !paused && (
            <div className="chunk-upload-card__meta">
              <span>{formatSpeed(progress?.bytesPerSec)}</span>
              <span>{formatEta(progress?.etaSeconds)}</span>
            </div>
          )}
        </>
      )}

      {state === 'failed' && error && (
        <p className="chunk-upload-card__error" role="alert">
          {error}
        </p>
      )}

      {state === 'uploading' && (
        <div className="chunk-upload-card__actions">
          {paused ? (
            <button
              type="button"
              className="chunk-upload-card__btn chunk-upload-card__btn--primary"
              onClick={onResume}
            >
              Resume
            </button>
          ) : (
            <button
              type="button"
              className="chunk-upload-card__btn chunk-upload-card__btn--secondary"
              onClick={onPause}
            >
              Pause
            </button>
          )}
          <button
            type="button"
            className="chunk-upload-card__btn chunk-upload-card__btn--secondary"
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      )}

      {state === 'failed' && (
        <div className="chunk-upload-card__actions">
          <button
            type="button"
            className="chunk-upload-card__btn chunk-upload-card__btn--primary"
            onClick={onRetry}
          >
            Retry
          </button>
          <button
            type="button"
            className="chunk-upload-card__btn chunk-upload-card__btn--secondary"
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}

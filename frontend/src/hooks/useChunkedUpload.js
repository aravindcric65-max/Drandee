import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cancelUpload as cancelUploadRequest,
  mapUploadErrorMessage,
  uploadVideoFileChunked,
  validateVideoFile,
} from '../utils/uploadClient';
import { removeUploadResume } from '../utils/uploadResume';

const INITIAL_PROGRESS = {
  uploadedBytes: 0,
  totalBytes: 0,
  percent: 0,
  bytesPerSec: 0,
  etaSeconds: null,
};

function isAbortError(err) {
  return err?.name === 'AbortError' || err?.code === 'ABORT_ERR';
}

export function useChunkedUpload(options = {}) {
  const {
    fetchImpl,
    apiBase,
    storage,
    now,
    retryDelaysMs,
    sleepImpl,
    probeFn,
    checksumFn,
    onSuccess,
    onError,
    emitProgressState = true,
  } = options;

  const [state, setState] = useState('idle');
  const [progress, setProgress] = useState(INITIAL_PROGRESS);
  const progressRef = useRef(INITIAL_PROGRESS);
  const progressListenersRef = useRef(new Set());
  const [paused, setPaused] = useState(false);
  const [warning, setWarning] = useState(null);
  const [resumedFromPercent, setResumedFromPercent] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [session, setSession] = useState(null);
  const [fileMeta, setFileMeta] = useState(null);

  const fileRef = useRef(null);
  const abortControllerRef = useRef(null);
  const pausedRef = useRef(false);
  const canceledRef = useRef(false);
  const sessionRef = useRef(null);
  const maxPercentRef = useRef(0);
  const mountedRef = useRef(true);

  const publishProgress = useCallback(
    (nextValOrUpdater) => {
      const prevVal = progressRef.current;
      const nextVal =
        typeof nextValOrUpdater === 'function' ? nextValOrUpdater(prevVal) : nextValOrUpdater;
      progressRef.current = nextVal;
      for (const listener of progressListenersRef.current) {
        listener(nextVal);
      }
      if (emitProgressState !== false) {
        setProgress(nextVal);
      }
    },
    [emitProgressState]
  );

  const subscribeProgress = useCallback((listener) => {
    if (typeof listener !== 'function') return () => {};
    progressListenersRef.current.add(listener);
    listener(progressRef.current);
    return () => {
      progressListenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const executeUpload = useCallback(
    async (targetFile) => {
      if (!targetFile) return null;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      pausedRef.current = false;
      canceledRef.current = false;

      if (mountedRef.current) {
        setPaused(false);
        setWarning(null);
        setError(null);
        setState('uploading');
      }

      try {
        const uploadResult = await uploadVideoFileChunked({
          file: targetFile,
          signal: controller.signal,
          fetchImpl,
          apiBase,
          storage,
          now,
          retryDelaysMs,
          sleepImpl,
          probeFn,
          checksumFn,
          onStageChange: (nextStage) => {
            if (!mountedRef.current) return;
            setState(nextStage);
          },
          onSessionReady: (nextSession) => {
            sessionRef.current = nextSession;
            if (mountedRef.current) {
              setSession(nextSession);
            }
          },
          onResumed: (pct) => {
            if (!mountedRef.current) return;
            maxPercentRef.current = Math.max(maxPercentRef.current, Number(pct || 0));
            setResumedFromPercent(pct);
          },
          onProgress: (nextProgress) => {
            if (!mountedRef.current || !nextProgress) return;
            const monotonicPercent = Math.max(
              maxPercentRef.current,
              Math.min(100, Number(nextProgress.percent || 0))
            );
            maxPercentRef.current = monotonicPercent;
            publishProgress((prev) => ({
              uploadedBytes: Math.max(prev.uploadedBytes, Number(nextProgress.uploadedBytes || 0)),
              totalBytes: Number(nextProgress.totalBytes || prev.totalBytes || 0),
              percent: monotonicPercent,
              bytesPerSec: Number(nextProgress.bytesPerSec || 0),
              etaSeconds: nextProgress.etaSeconds ?? null,
            }));
          },
        });

        if (mountedRef.current) {
          maxPercentRef.current = 100;
          setResult(uploadResult);
          setState('done');
        }
        onSuccess?.(uploadResult);
        return uploadResult;
      } catch (err) {
        if (canceledRef.current) {
          return null;
        }
        if (isAbortError(err) && pausedRef.current) {
          if (mountedRef.current) {
            setPaused(true);
            setState('uploading');
          }
          return null;
        }
        if (err?.reason || err?.code || err?.status) {
          console.error('[upload] failed', {
            reason: err?.reason || null,
            code: err?.code || null,
            status: err?.status || null,
            message: err?.message || 'Upload failed',
          });
        }
        const message = mapUploadErrorMessage(err);
        if (mountedRef.current) {
          setError(message);
          setState('failed');
        }
        onError?.(err);
        return null;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [
      apiBase,
      checksumFn,
      fetchImpl,
      now,
      onError,
      onSuccess,
      probeFn,
      publishProgress,
      retryDelaysMs,
      sleepImpl,
      storage,
    ]
  );

  const startUpload = useCallback(
    async (file, { skipWarning = false } = {}) => {
      if (!file) return null;

      abortControllerRef.current?.abort();
      pausedRef.current = false;
      canceledRef.current = false;
      fileRef.current = file;
      sessionRef.current = null;
      maxPercentRef.current = 0;

      setSession(null);
      setResult(null);
      setError(null);
      setResumedFromPercent(null);
      setPaused(false);
      setFileMeta({
        fileName: file.name || 'video.mp4',
        sizeBytes: Number(file.size || 0),
      });
      publishProgress({
        uploadedBytes: 0,
        totalBytes: Number(file.size || 0),
        percent: 0,
        bytesPerSec: 0,
        etaSeconds: null,
      });

      const validation = validateVideoFile(file);
      if (!validation.ok) {
        setState('failed');
        setError(validation.error);
        return null;
      }

      if (validation.warning && !skipWarning) {
        setWarning(validation.warning);
        setState('idle');
        return null;
      }

      return executeUpload(file);
    },
    [executeUpload, publishProgress]
  );

  const confirmWarningAndUpload = useCallback(async () => {
    const file = fileRef.current;
    if (!file) return null;
    setWarning(null);
    return executeUpload(file);
  }, [executeUpload]);

  const pauseUpload = useCallback(() => {
    if (state !== 'uploading' || pausedRef.current) return;
    pausedRef.current = true;
    setPaused(true);
    abortControllerRef.current?.abort();
  }, [state]);

  const resumeUpload = useCallback(async () => {
    const file = fileRef.current;
    if (!file) return null;
    return executeUpload(file);
  }, [executeUpload]);

  const retryUpload = useCallback(async () => {
    const file = fileRef.current;
    if (!file) return null;
    setError(null);
    return executeUpload(file);
  }, [executeUpload]);

  const cancelUpload = useCallback(async () => {
    canceledRef.current = true;
    pausedRef.current = false;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    const currentSession = sessionRef.current;
    if (currentSession?.checksum) {
      removeUploadResume(currentSession.checksum, { storage });
    }
    if (currentSession?.publicId) {
      try {
        await cancelUploadRequest(currentSession.publicId, { fetchImpl, apiBase });
      } catch {
        // Best-effort cancel on server
      }
    }

    fileRef.current = null;
    sessionRef.current = null;
    maxPercentRef.current = 0;

    if (mountedRef.current) {
      setState('idle');
      setPaused(false);
      setWarning(null);
      setResumedFromPercent(null);
      setError(null);
      setResult(null);
      setSession(null);
      setFileMeta(null);
      publishProgress(INITIAL_PROGRESS);
    }
  }, [apiBase, fetchImpl, publishProgress, storage]);

  const reset = useCallback(() => {
    canceledRef.current = true;
    pausedRef.current = false;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    fileRef.current = null;
    sessionRef.current = null;
    maxPercentRef.current = 0;

    setState('idle');
    setPaused(false);
    setWarning(null);
    setResumedFromPercent(null);
    setError(null);
    setResult(null);
    setSession(null);
    setFileMeta(null);
    publishProgress(INITIAL_PROGRESS);
  }, [publishProgress]);

  return {
    state,
    progress,
    progressRef,
    subscribeProgress,
    paused,
    warning,
    resumedFromPercent,
    error,
    result,
    session,
    fileMeta,
    startUpload,
    confirmWarningAndUpload,
    pauseUpload,
    resumeUpload,
    retryUpload,
    cancelUpload,
    reset,
  };
}

export default useChunkedUpload;

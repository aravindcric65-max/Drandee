import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_URL } from '../api';
import { UserContext } from '../context/UserContext';
import UploadProgress from '../components/upload/UploadProgress';
import { useChunkedUpload } from '../hooks/useChunkedUpload';
import {
  cancelUpload as cancelUploadRequest,
  computeSampledChecksum,
  probeVideoAndExtractThumbnail,
  validateVideoFile,
} from '../utils/uploadClient';
import { listUploadResumes, removeUploadResume } from '../utils/uploadResume';
import {
  DEFAULT_TAG_SUGGESTIONS,
  DEFAULT_UPLOAD_CATEGORIES,
  extractTimelineFrames,
  loadUploadDraft,
  removeUploadDraft,
  renderCoverWithText,
  saveUploadDraft,
} from '../utils/uploadDraft';
import './Upload.css';

const STEPS = [
  { id: 'select', label: 'Select' },
  { id: 'details', label: 'Details' },
  { id: 'publish', label: 'Publish' },
];

async function defaultCreatePostRequest(payload) {
  const res = await window.fetch(`${API_URL}/api/posts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    throw new Error(data.error || data.message || `Failed to create post (${res.status})`);
  }
  return data.post || data;
}

export default function Upload({
  uploadHookOptions = {},
  probeVideoFn = probeVideoAndExtractThumbnail,
  extractFramesFn = extractTimelineFrames,
  renderCoverTextFn = renderCoverWithText,
  createPostFn = defaultCreatePostRequest,
  checksumFn = computeSampledChecksum,
  initialResumes = null,
  tagSuggestions: propTagSuggestions = null,
  categories: propCategories = null,
} = {}) {
  const navigate = useNavigate();
  const { user } = useContext(UserContext) || {};

  const chooseInputRef = useRef(null);
  const recordInputRef = useRef(null);

  const [step, setStep] = useState('select');
  const [selectedFile, setSelectedFile] = useState(null);
  const [videoUrlPreview, setVideoUrlPreview] = useState('');
  const [checksum, setChecksum] = useState('');
  const [videoMeta, setVideoMeta] = useState({ durationMs: 0, width: null, height: null, thumbnailDataUrl: null });
  const [frames, setFrames] = useState([]);
  const [selectedFrameIndex, setSelectedFrameIndex] = useState(0);
  const [coverText, setCoverText] = useState('');
  const [composedThumbUrl, setComposedThumbUrl] = useState(null);

  const [trimRange, setTrimRange] = useState({ startSec: 0, endSec: 1 });
  const [caption, setCaption] = useState('');
  const [tags, setTags] = useState([]);
  const [tagInput, setTagInput] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [category, setCategory] = useState('');
  const [allowComments, setAllowComments] = useState(true);
  const [allowReuse, setAllowReuse] = useState(true);

  const [selectError, setSelectError] = useState(null);
  const [pendingWarningFile, setPendingWarningFile] = useState(null);
  const [pendingWarningMessage, setPendingWarningMessage] = useState(null);
  const [isProbing, setIsProbing] = useState(false);

  const [resumableSessions, setResumableSessions] = useState(() =>
    Array.isArray(initialResumes) ? initialResumes : listUploadResumes()
  );
  const [resumePromptMessage, setResumePromptMessage] = useState(null);
  const [draftToast, setDraftToast] = useState(null);

  const [postError, setPostError] = useState(null);
  const [isCreatingPost, setIsCreatingPost] = useState(false);
  const [uploadedMediaResult, setUploadedMediaResult] = useState(null);
  const [publishedPost, setPublishedPost] = useState(null);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  const [categories, setCategories] = useState(() => propCategories || DEFAULT_UPLOAD_CATEGORIES);
  const tagSuggestions = useMemo(() => {
    if (Array.isArray(propTagSuggestions) && propTagSuggestions.length > 0) {
      return propTagSuggestions;
    }
    const aiTags = Array.isArray(user?.ai_tags) ? user.ai_tags : [];
    const merged = [...aiTags, ...DEFAULT_TAG_SUGGESTIONS]
      .map((t) => String(t || '').replace(/^#+/, '').trim().toLowerCase())
      .filter(Boolean);
    return Array.from(new Set(merged)).slice(0, 10);
  }, [propTagSuggestions, user?.ai_tags]);

  useEffect(() => {
    document.title = 'Upload — Drandee';
  }, []);

  // Optional hydration of categories from /api/niches/scores when online
  useEffect(() => {
    if (propCategories || typeof window.fetch !== 'function') return undefined;
    let cancelled = false;
    window
      .fetch(`${API_URL}/api/niches/scores`)
      .then((res) => (res?.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const list = Array.isArray(data?.niches)
          ? data.niches.map((n) => n?.niche || n?.name || n).filter(Boolean)
          : [];
        if (list.length > 0) {
          setCategories(Array.from(new Set([...list, ...DEFAULT_UPLOAD_CATEGORIES])));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [propCategories]);

  // Revoke object URL cleanly when preview changes
  useEffect(() => {
    return () => {
      if (videoUrlPreview && typeof URL?.revokeObjectURL === 'function') {
        URL.revokeObjectURL(videoUrlPreview);
      }
    };
  }, [videoUrlPreview]);

  const baseSelectedFrameUrl = useMemo(() => {
    const picked = frames[selectedFrameIndex]?.dataUrl;
    return picked || videoMeta.thumbnailDataUrl || null;
  }, [frames, selectedFrameIndex, videoMeta.thumbnailDataUrl]);

  // Render optional cover text onto selected cover frame
  useEffect(() => {
    let cancelled = false;
    const base = baseSelectedFrameUrl;
    if (!base) {
      setComposedThumbUrl(null);
      return undefined;
    }
    if (!coverText.trim()) {
      setComposedThumbUrl(base);
      return undefined;
    }
    Promise.resolve(renderCoverTextFn(base, coverText)).then((nextUrl) => {
      if (!cancelled) {
        setComposedThumbUrl(nextUrl || base);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [baseSelectedFrameUrl, coverText, renderCoverTextFn]);

  const latestProbeMetaRef = useRef(null);
  latestProbeMetaRef.current = {
    durationMs: videoMeta.durationMs,
    width: videoMeta.width,
    height: videoMeta.height,
    thumbnailDataUrl: composedThumbUrl || baseSelectedFrameUrl,
  };

  const handleChunkUploadSuccess = useCallback(
    async (uploadResp) => {
      setUploadedMediaResult(uploadResp);
      setPostError(null);
      setIsCreatingPost(true);
      try {
        const created = await createPostFn({
          videoUrl: uploadResp.videoUrl,
          video_url: uploadResp.videoUrl,
          thumbnailUrl: uploadResp.thumbnailUrl || null,
          thumbnail_url: uploadResp.thumbnailUrl || null,
          caption: caption.trim() || null,
          tags,
          visibility,
          category: category || null,
          allowComments,
          commentsEnabled: allowComments,
          allowReuse,
          reuseEnabled: allowReuse,
        });
        if (checksum) removeUploadDraft(checksum);
        setPublishedPost(created);
      } catch (err) {
        setPostError(err?.message || 'Failed to publish post');
      } finally {
        setIsCreatingPost(false);
      }
    },
    [allowComments, allowReuse, caption, category, checksum, createPostFn, tags, visibility]
  );

  const chunkUpload = useChunkedUpload({
    ...uploadHookOptions,
    checksumFn: async () => checksum || checksumFn(selectedFile),
    probeFn: async () => latestProbeMetaRef.current,
    onSuccess: handleChunkUploadSuccess,
  });

  const buildDraftPayload = useCallback(
    () => ({
      caption,
      visibility,
      selectedFrameIndex,
      trimRange,
      coverText,
      tags,
      category,
      allowComments,
      allowReuse,
    }),
    [allowComments, allowReuse, caption, category, coverText, selectedFrameIndex, tags, trimRange, visibility]
  );

  const persistDraftNow = useCallback(() => {
    if (!checksum || !selectedFile) return;
    saveUploadDraft(checksum, buildDraftPayload());
  }, [buildDraftPayload, checksum, selectedFile]);

  // Auto-save draft every 10s while on Details
  useEffect(() => {
    if (step !== 'details' || !checksum) return undefined;
    const id = window.setInterval(() => {
      saveUploadDraft(checksum, buildDraftPayload());
    }, 10000);
    return () => window.clearInterval(id);
  }, [step, checksum, buildDraftPayload]);

  // Confirm before leaving mid-upload
  const isActivelyUploading =
    step === 'publish' && (chunkUpload.state === 'uploading' || chunkUpload.state === 'processing');

  useEffect(() => {
    if (!isActivelyUploading) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isActivelyUploading]);

  const finishSelectValidation = useCallback(
    async (file) => {
      setIsProbing(true);
      setSelectError(null);
      try {
        const meta = await probeVideoFn(file);
        const durCheck = validateVideoFile(file, meta?.durationMs ?? null);
        if (!durCheck.ok) {
          setSelectError(durCheck.error);
          return;
        }

        const fileChecksum = await checksumFn(file);
        const extracted = await extractFramesFn(file, meta?.durationMs ?? 0, {
          frameCount: 6,
          fallbackThumb: meta?.thumbnailDataUrl || null,
        });

        const totalSec = Math.max(1, Math.min(90, Math.round((meta?.durationMs || 1000) / 1000)));
        let nextObjectUrl = '';
        if (typeof URL?.createObjectURL === 'function') {
          try {
            nextObjectUrl = URL.createObjectURL(file);
          } catch {
            nextObjectUrl = '';
          }
        }

        setSelectedFile(file);
        setVideoUrlPreview(nextObjectUrl);
        setChecksum(fileChecksum);
        setVideoMeta({
          durationMs: Number(meta?.durationMs || 0),
          width: meta?.width ?? null,
          height: meta?.height ?? null,
          thumbnailDataUrl: meta?.thumbnailDataUrl || extracted[0]?.dataUrl || null,
        });
        setFrames(extracted);

        const existingDraft = loadUploadDraft(fileChecksum);
        if (existingDraft) {
          setCaption(existingDraft.caption || '');
          setVisibility(existingDraft.visibility || 'public');
          const safeIdx = Math.max(0, Math.min(extracted.length - 1, Number(existingDraft.selectedFrameIndex || 0)));
          setSelectedFrameIndex(safeIdx);
          const restoredStart = Math.max(0, Math.min(totalSec - 1, Number(existingDraft.trimRange?.startSec ?? 0)));
          const restoredEnd = Math.max(restoredStart + 1, Math.min(totalSec, Number(existingDraft.trimRange?.endSec ?? totalSec)));
          setTrimRange({ startSec: restoredStart, endSec: restoredEnd });
          setCoverText(existingDraft.coverText || '');
          setTags(Array.isArray(existingDraft.tags) ? existingDraft.tags : []);
          setCategory(existingDraft.category || '');
          setAllowComments(existingDraft.allowComments !== false);
          setAllowReuse(existingDraft.allowReuse !== false);
          setDraftToast('Draft restored');
        } else {
          setSelectedFrameIndex(0);
          setTrimRange({ startSec: 0, endSec: totalSec });
          setDraftToast(null);
        }

        setResumePromptMessage(null);
        setStep('details');
      } catch (err) {
        setSelectError(err?.message || 'Unable to inspect video file');
      } finally {
        setIsProbing(false);
      }
    },
    [checksumFn, extractFramesFn, probeVideoFn]
  );

  const handleFileChosen = useCallback(
    async (e) => {
      const file = e.target?.files?.[0];
      if (e.target) e.target.value = '';
      if (!file) return;

      setSelectError(null);
      setPendingWarningFile(null);
      setPendingWarningMessage(null);

      const initialCheck = validateVideoFile(file);
      if (!initialCheck.ok) {
        setSelectError(initialCheck.error);
        return;
      }

      if (initialCheck.warning) {
        setPendingWarningFile(file);
        setPendingWarningMessage(initialCheck.warning);
        return;
      }

      await finishSelectValidation(file);
    },
    [finishSelectValidation]
  );

  const handleConfirmMobileWarning = async () => {
    const file = pendingWarningFile;
    setPendingWarningFile(null);
    setPendingWarningMessage(null);
    if (file) {
      await finishSelectValidation(file);
    }
  };

  const handleCancelMobileWarning = () => {
    setPendingWarningFile(null);
    setPendingWarningMessage(null);
  };

  const handleDiscardResumeBanner = async (session) => {
    removeUploadResume(session.checksum);
    setResumableSessions((prev) => prev.filter((item) => item.publicId !== session.publicId));
    try {
      await cancelUploadRequest(session.publicId);
    } catch {
      // Best-effort cancel
    }
  };

  const handleResumeBannerClick = (session) => {
    setResumePromptMessage(`Select "${session.fileName || 'your video'}" to continue uploading from ${session.percent}%`);
    chooseInputRef.current?.click();
  };

  const addTag = (rawTag) => {
    const cleaned = String(rawTag || '').replace(/^#+/, '').trim().toLowerCase();
    if (!cleaned || tags.includes(cleaned) || tags.length >= 30) return;
    setTags((prev) => [...prev, cleaned]);
  };

  const handleAddTagSubmit = () => {
    if (!tagInput.trim()) return;
    addTag(tagInput);
    setTagInput('');
  };

  const toggleSuggestedTag = (suggestion) => {
    if (tags.includes(suggestion)) {
      setTags((prev) => prev.filter((t) => t !== suggestion));
    } else {
      addTag(suggestion);
    }
  };

  const durationSecMax = Math.max(1, Math.min(90, Math.round((videoMeta.durationMs || 1000) / 1000)));
  const trimmedDurationSec = Math.max(1, trimRange.endSec - trimRange.startSec);

  const handleTrimStartChange = (e) => {
    const nextStart = Math.max(0, Math.min(durationSecMax - 1, Number(e.target.value)));
    setTrimRange((prev) => ({
      startSec: nextStart,
      endSec: Math.max(nextStart + 1, prev.endSec),
    }));
  };

  const handleTrimEndChange = (e) => {
    const nextEnd = Math.max(1, Math.min(durationSecMax, Number(e.target.value)));
    setTrimRange((prev) => ({
      startSec: Math.min(prev.startSec, nextEnd - 1),
      endSec: nextEnd,
    }));
  };

  const handleDetailsBack = () => {
    persistDraftNow();
    setStep('select');
  };

  const handlePublish = async () => {
    if (!selectedFile) return;
    persistDraftNow();
    setPublishedPost(null);
    setUploadedMediaResult(null);
    setPostError(null);
    setStep('publish');
    await chunkUpload.startUpload(selectedFile, { skipWarning: true });
  };

  const handleRetryPublish = async () => {
    setPostError(null);
    if (uploadedMediaResult?.videoUrl) {
      await handleChunkUploadSuccess(uploadedMediaResult);
      return;
    }
    await chunkUpload.retryUpload();
  };

  const handlePublishBack = () => {
    if (isActivelyUploading) {
      setShowLeaveConfirm(true);
      return;
    }
    persistDraftNow();
    setStep('details');
  };

  const handleConfirmLeaveMidUpload = () => {
    chunkUpload.pauseUpload();
    setShowLeaveConfirm(false);
    persistDraftNow();
    setStep('details');
  };

  const handleUploadAnother = () => {
    chunkUpload.reset();
    setSelectedFile(null);
    setVideoUrlPreview('');
    setChecksum('');
    setVideoMeta({ durationMs: 0, width: null, height: null, thumbnailDataUrl: null });
    setFrames([]);
    setSelectedFrameIndex(0);
    setCoverText('');
    setComposedThumbUrl(null);
    setCaption('');
    setTags([]);
    setTagInput('');
    setVisibility('public');
    setCategory('');
    setAllowComments(true);
    setAllowReuse(true);
    setDraftToast(null);
    setPostError(null);
    setUploadedMediaResult(null);
    setPublishedPost(null);
    setResumableSessions(listUploadResumes());
    setStep('select');
  };

  const handleSeeInTheatre = () => {
    if (!publishedPost) return;
    const postId = publishedPost.id || uploadedMediaResult?.mediaId || '';
    navigate(`/feed?theatre=${encodeURIComponent(postId)}`, {
      state: { theatrePost: publishedPost },
    });
  };

  const activeStepIndex = STEPS.findIndex((s) => s.id === step);
  const topResumeSession = resumableSessions[0] || null;
  const authorLabel = user?.username ? `@${user.username}` : user?.name || '@creator';

  return (
    <main className="upload-page" aria-label="Video Upload">
      <div className="upload-page__container">
        <header className="upload-page__header">
          <h1 className="upload-page__title">Upload Video</h1>
        </header>

        {/* Stepper: Select -> Details -> Publish */}
        <nav className="upload-stepper" aria-label="Upload steps">
          {STEPS.map((item, idx) => {
            const isCurrent = item.id === step;
            const isCompleted = idx < activeStepIndex;
            return (
              <div
                key={item.id}
                className={`upload-stepper__step${isCurrent ? ' upload-stepper__step--active' : ''}${isCompleted ? ' upload-stepper__step--done' : ''}`}
                aria-current={isCurrent ? 'step' : undefined}
              >
                <span className="upload-stepper__num">{idx + 1}</span>
                <span>{item.label}</span>
              </div>
            );
          })}
        </nav>

        {draftToast && (
          <div className="upload-toast" role="status">
            {draftToast}
          </div>
        )}

        {/* SCREEN 1: SELECT */}
        {step === 'select' && (
          <>
            {topResumeSession && (
              <section className="upload-banner" aria-label="Resumable upload session">
                <div className="upload-banner__text-wrap">
                  <p className="upload-banner__title">
                    Continue your upload ({topResumeSession.percent}%)
                  </p>
                  <p className="upload-banner__sub">
                    {resumePromptMessage || topResumeSession.fileName || 'Unfinished video upload'}
                  </p>
                </div>
                <div className="upload-banner__actions">
                  <button
                    type="button"
                    className="upload-btn upload-btn--primary"
                    onClick={() => handleResumeBannerClick(topResumeSession)}
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    className="upload-btn upload-btn--secondary"
                    onClick={() => handleDiscardResumeBanner(topResumeSession)}
                  >
                    Discard
                  </button>
                </div>
              </section>
            )}

            <section className="upload-card" aria-label="Select video">
              <div>
                <h2 className="upload-card__heading">Choose or record a video</h2>
                <p className="upload-card__hint">MP4, MOV, or WebM · max 50MB · max 90 seconds</p>
              </div>

              <input
                ref={chooseInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                onChange={handleFileChosen}
                className="sr-only"
                aria-label="Choose video file"
                data-testid="choose-video-input"
              />
              <input
                ref={recordInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm"
                capture="environment"
                onChange={handleFileChosen}
                className="sr-only"
                aria-label="Record video file"
                data-testid="record-video-input"
              />

              <div className="upload-select-grid">
                <button
                  type="button"
                  className="upload-pick-btn upload-pick-btn--primary"
                  onClick={() => chooseInputRef.current?.click()}
                  disabled={isProbing}
                >
                  <span>Choose video</span>
                  <span className="upload-pick-btn__sub">From gallery or files</span>
                </button>
                <button
                  type="button"
                  className="upload-pick-btn"
                  onClick={() => recordInputRef.current?.click()}
                  disabled={isProbing}
                >
                  <span>Record</span>
                  <span className="upload-pick-btn__sub">Use device camera</span>
                </button>
              </div>

              {selectError && (
                <div className="upload-error-box" role="alert">
                  {selectError}
                </div>
              )}

              {pendingWarningMessage && (
                <div className="upload-warn-box" role="alert">
                  <p className="upload-warn-box__text">{pendingWarningMessage}</p>
                  <div className="upload-actions-bar">
                    <button
                      type="button"
                      className="upload-btn upload-btn--primary"
                      onClick={handleConfirmMobileWarning}
                      disabled={isProbing}
                    >
                      Continue
                    </button>
                    <button
                      type="button"
                      className="upload-btn upload-btn--secondary"
                      onClick={handleCancelMobileWarning}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {selectedFile && !pendingWarningMessage && !selectError && (
                <div className="upload-actions-bar">
                  <button
                    type="button"
                    className="upload-btn upload-btn--primary"
                    onClick={() => setStep('details')}
                  >
                    Next: Details
                  </button>
                </div>
              )}
            </section>
          </>
        )}

        {/* SCREEN 2: DETAILS */}
        {step === 'details' && (
          <>
            <section className="upload-card" aria-label="Video details">
              <div className="upload-preview-wrap">
                <video
                  src={videoUrlPreview || undefined}
                  poster={composedThumbUrl || baseSelectedFrameUrl || undefined}
                  muted
                  playsInline
                  controls
                  className="upload-preview-video"
                  aria-label="Selected video preview"
                />
              </div>

              {/* Cover Picker: 6 timeline frames */}
              <div className="upload-field">
                <div className="upload-field__header">
                  <span className="upload-label">Cover frame</span>
                  <span className="upload-counter">Frame {selectedFrameIndex + 1} of {frames.length || 1}</span>
                </div>
                <div className="upload-frames-grid" role="group" aria-label="Select cover frame">
                  {frames.map((frame, idx) => (
                    <button
                      key={frame.index ?? idx}
                      type="button"
                      className={`upload-frame-btn${selectedFrameIndex === idx ? ' upload-frame-btn--selected' : ''}`}
                      onClick={() => setSelectedFrameIndex(idx)}
                      aria-label={`Select cover frame ${idx + 1}`}
                      aria-pressed={selectedFrameIndex === idx}
                    >
                      {frame.dataUrl ? (
                        <img
                          src={frame.dataUrl}
                          alt={`Frame ${idx + 1}`}
                          className="upload-frame-img"
                        />
                      ) : (
                        <span>{idx + 1}</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Cover Text */}
              <div className="upload-field">
                <div className="upload-field__header">
                  <label htmlFor="upload-cover-text" className="upload-label">
                    Cover text (optional)
                  </label>
                  <span className="upload-counter">{coverText.length} / 40</span>
                </div>
                <input
                  id="upload-cover-text"
                  type="text"
                  maxLength={40}
                  value={coverText}
                  onChange={(e) => setCoverText(e.target.value.slice(0, 40))}
                  placeholder="Title overlaid on your cover"
                  className="upload-input"
                />
              </div>

              {/* Trim range (metadata-only UI) */}
              <div className="upload-field">
                <div className="upload-field__header">
                  <span className="upload-label">Trim</span>
                  <span className="upload-counter" data-testid="trim-duration-label">
                    Duration: {trimmedDurationSec}s ({trimRange.startSec}s - {trimRange.endSec}s)
                  </span>
                </div>
                <div className="upload-trim-grid">
                  <div>
                    <label htmlFor="upload-trim-start" className="upload-counter">
                      Trim start ({trimRange.startSec}s)
                    </label>
                    <input
                      id="upload-trim-start"
                      type="range"
                      min={0}
                      max={Math.max(0, durationSecMax - 1)}
                      step={1}
                      value={trimRange.startSec}
                      onChange={handleTrimStartChange}
                      className="upload-range"
                    />
                  </div>
                  <div>
                    <label htmlFor="upload-trim-end" className="upload-counter">
                      Trim end ({trimRange.endSec}s)
                    </label>
                    <input
                      id="upload-trim-end"
                      type="range"
                      min={1}
                      max={durationSecMax}
                      step={1}
                      value={trimRange.endSec}
                      onChange={handleTrimEndChange}
                      className="upload-range"
                    />
                  </div>
                </div>
              </div>

              {/* Caption */}
              <div className="upload-field">
                <div className="upload-field__header">
                  <label htmlFor="upload-caption" className="upload-label">
                    Caption
                  </label>
                  <span className="upload-counter">{caption.length} / 2200</span>
                </div>
                <textarea
                  id="upload-caption"
                  maxLength={2200}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value.slice(0, 2200))}
                  placeholder="Write a caption..."
                  className="upload-textarea"
                />
              </div>

              {/* Tags + suggestions */}
              <div className="upload-field">
                <label htmlFor="upload-tags-input" className="upload-label">
                  Tags
                </label>
                <div className="upload-tag-row">
                  <input
                    id="upload-tags-input"
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        handleAddTagSubmit();
                      }
                    }}
                    placeholder="Add a tag (e.g. streetdance)"
                    className="upload-input"
                  />
                  <button
                    type="button"
                    className="upload-btn upload-btn--secondary"
                    onClick={handleAddTagSubmit}
                  >
                    Add tag
                  </button>
                </div>
                {tags.length > 0 && (
                  <div className="upload-chips" aria-label="Selected tags">
                    {tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className="upload-chip upload-chip--active"
                        onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                        aria-label={`Remove tag ${tag}`}
                      >
                        #{tag} ×
                      </button>
                    ))}
                  </div>
                )}
                <div className="upload-chips" aria-label="Suggested tags">
                  {tagSuggestions.map((suggestion) => {
                    const active = tags.includes(suggestion);
                    return (
                      <button
                        key={suggestion}
                        type="button"
                        className={`upload-chip${active ? ' upload-chip--active' : ''}`}
                        onClick={() => toggleSuggestedTag(suggestion)}
                        aria-pressed={active}
                      >
                        #{suggestion}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Visibility Radio */}
              <div className="upload-field">
                <span className="upload-label" id="visibility-group-label">
                  Visibility
                </span>
                <div
                  className="upload-radio-group"
                  role="radiogroup"
                  aria-labelledby="visibility-group-label"
                >
                  {[
                    { value: 'public', label: 'Public' },
                    { value: 'friends', label: 'Friends' },
                    { value: 'private', label: 'Private' },
                  ].map((opt) => (
                    <label
                      key={opt.value}
                      className={`upload-radio-label${visibility === opt.value ? ' upload-radio-label--active' : ''}`}
                    >
                      <input
                        type="radio"
                        name="visibility"
                        value={opt.value}
                        checked={visibility === opt.value}
                        onChange={() => setVisibility(opt.value)}
                        className="upload-radio-input"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Category */}
              {categories.length > 0 && (
                <div className="upload-field">
                  <label htmlFor="upload-category" className="upload-label">
                    Category
                  </label>
                  <select
                    id="upload-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="upload-select"
                  >
                    <option value="">Select category (optional)</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Toggles */}
              <div className="upload-field">
                <label className="upload-toggle-row" htmlFor="upload-allow-comments">
                  <span className="upload-label">Allow comments</span>
                  <input
                    id="upload-allow-comments"
                    type="checkbox"
                    checked={allowComments}
                    onChange={(e) => setAllowComments(e.target.checked)}
                    className="upload-toggle-checkbox"
                  />
                </label>
                <label className="upload-toggle-row" htmlFor="upload-allow-reuse">
                  <span className="upload-label">Allow reuse</span>
                  <input
                    id="upload-allow-reuse"
                    type="checkbox"
                    checked={allowReuse}
                    onChange={(e) => setAllowReuse(e.target.checked)}
                    className="upload-toggle-checkbox"
                  />
                </label>
              </div>
            </section>

            {/* Bottom-anchored Back & Publish */}
            <div className="upload-actions-bar upload-actions-bar--sticky">
              <button
                type="button"
                className="upload-btn upload-btn--secondary"
                onClick={handleDetailsBack}
              >
                Back
              </button>
              <button
                type="button"
                className="upload-btn upload-btn--primary"
                onClick={handlePublish}
              >
                Publish
              </button>
            </div>
          </>
        )}

        {/* SCREEN 3: PUBLISH */}
        {step === 'publish' && (
          <section className="upload-card" aria-label="Publish upload">
            {!publishedPost ? (
              <>
                <UploadProgress
                  state={chunkUpload.state === 'done' && isCreatingPost ? 'processing' : chunkUpload.state}
                  progress={chunkUpload.progress}
                  paused={chunkUpload.paused}
                  warning={chunkUpload.warning}
                  resumedFromPercent={chunkUpload.resumedFromPercent}
                  error={postError || chunkUpload.error}
                  fileName={selectedFile?.name || 'Video'}
                  onConfirmWarning={chunkUpload.confirmWarningAndUpload}
                  onPause={chunkUpload.pauseUpload}
                  onResume={chunkUpload.resumeUpload}
                  onRetry={handleRetryPublish}
                  onCancel={() => {
                    chunkUpload.cancelUpload();
                    setStep('details');
                  }}
                />

                {postError && (
                  <div className="upload-error-box" role="alert">
                    <p style={{ margin: '0 0 12px 0' }}>{postError}</p>
                    <button
                      type="button"
                      className="upload-btn upload-btn--primary"
                      onClick={handleRetryPublish}
                    >
                      Retry
                    </button>
                  </div>
                )}

                {showLeaveConfirm && (
                  <div className="upload-warn-box" role="alert">
                    <p className="upload-warn-box__text">
                      Your upload is still running. Pause and go back to Details?
                    </p>
                    <div className="upload-actions-bar">
                      <button
                        type="button"
                        className="upload-btn upload-btn--primary"
                        onClick={() => setShowLeaveConfirm(false)}
                      >
                        Keep uploading
                      </button>
                      <button
                        type="button"
                        className="upload-btn upload-btn--secondary"
                        onClick={handleConfirmLeaveMidUpload}
                      >
                        Leave upload
                      </button>
                    </div>
                  </div>
                )}

                <div className="upload-actions-bar">
                  <button
                    type="button"
                    className="upload-btn upload-btn--secondary"
                    onClick={handlePublishBack}
                  >
                    Back
                  </button>
                </div>
              </>
            ) : (
              /* SUCCESS SCREEN */
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <h2 className="upload-card__heading" style={{ textAlign: 'center', fontSize: 20 }}>
                  Your video is live
                </h2>

                <div className="upload-share-card" data-testid="upload-share-card">
                  {(uploadedMediaResult?.thumbnailUrl || composedThumbUrl || baseSelectedFrameUrl) && (
                    <img
                      src={uploadedMediaResult?.thumbnailUrl || composedThumbUrl || baseSelectedFrameUrl}
                      alt="Published video cover"
                      className="upload-share-card__img"
                    />
                  )}
                  <div className="upload-share-card__overlay">
                    <span className="upload-share-card__author">{authorLabel}</span>
                    {caption && <span className="upload-share-card__caption">{caption}</span>}
                  </div>
                </div>

                <div className="upload-actions-bar">
                  <button
                    type="button"
                    className="upload-btn upload-btn--secondary"
                    onClick={handleUploadAnother}
                  >
                    Upload another
                  </button>
                  <button
                    type="button"
                    className="upload-btn upload-btn--primary"
                    onClick={handleSeeInTheatre}
                  >
                    See in theatre
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

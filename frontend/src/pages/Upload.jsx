import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Volume2, VolumeX } from 'lucide-react';
import { API_URL } from '../api';
import { UserContext } from '../context/UserContext';
import CameraStage from '../components/upload/CameraStage';
import { formatSpeed } from '../components/upload/UploadProgress';
import { useChunkedUpload } from '../hooks/useChunkedUpload';
import {
  cancelUpload as cancelUploadRequest,
  computeSampledChecksum,
  MAX_VIDEO_BYTES,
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

const DEFAULT_ADJUSTMENTS = { brightness: 100, contrast: 100, saturation: 100 };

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

async function defaultProbePhotoFn(file) {
  if (!file || typeof FileReader === 'undefined') {
    return { width: 1080, height: 1920, dataUrl: 'data:image/jpeg;base64,photo' };
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read image file'));
    reader.readAsDataURL(file);
  });

  if (typeof Image === 'undefined') {
    return { width: 1080, height: 1920, dataUrl };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width || 1080;
      const h = img.naturalHeight || img.height || 1920;
      try {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext?.('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve({
            width: w,
            height: h,
            dataUrl: canvas.toDataURL('image/jpeg', 0.85),
          });
          return;
        }
      } catch {
        // fallback to raw dataUrl
      }
      resolve({ width: w, height: h, dataUrl });
    };
    img.onerror = () => resolve({ width: 1080, height: 1920, dataUrl });
    img.src = dataUrl;
  });
}

function isPhotoFile(file) {
  const mime = String(file?.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const name = String(file?.name || '').toLowerCase();
  return /\.(jpg|jpeg|png|webp|gif)$/.test(name);
}

export default function Upload({
  uploadHookOptions = {},
  probeVideoFn = probeVideoAndExtractThumbnail,
  probePhotoFn = defaultProbePhotoFn,
  extractFramesFn = extractTimelineFrames,
  renderCoverTextFn = renderCoverWithText,
  createPostFn = defaultCreatePostRequest,
  checksumFn = computeSampledChecksum,
  initialResumes = null,
  initialGalleryItems = [],
  tagSuggestions: propTagSuggestions = null,
  categories: propCategories = null,
} = {}) {
  const navigate = useNavigate();
  const { user } = useContext(UserContext) || {};

  const detailsVideoRef = useRef(null);

  // 2-step flow: 'camera' | 'details' (plus postedPost !== null shows Posted card)
  const [step, setStep] = useState('camera');
  const [mediaMode, setMediaMode] = useState('video'); // 'video' | 'photo'
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [checksum, setChecksum] = useState('');
  const [videoMeta, setVideoMeta] = useState({ durationMs: 0, width: 720, height: 1280, thumbnailDataUrl: null });

  const [frames, setFrames] = useState([]);
  const [selectedFrameIndex, setSelectedFrameIndex] = useState(0);
  const [showCoverTextInput, setShowCoverTextInput] = useState(false);
  const [coverText, setCoverText] = useState('');
  const [composedThumbUrl, setComposedThumbUrl] = useState(null);

  const [adjustments, setAdjustments] = useState(DEFAULT_ADJUSTMENTS);
  const [selectedAudio, setSelectedAudio] = useState(null);
  const [audioTracks, setAudioTracks] = useState([]);
  const [showAudioList, setShowAudioList] = useState(false);

  const [trimRange, setTrimRange] = useState({ startSec: 0, endSec: 1 });
  const [caption, setCaption] = useState('');
  const [tags, setTags] = useState([]);
  const [tagInput, setTagInput] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [category, setCategory] = useState('');
  const [allowComments, setAllowComments] = useState(true);
  const [allowReuse, setAllowReuse] = useState(true);
  const [shareToReels, setShareToReels] = useState(true);

  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);

  const [galleryItems, setGalleryItems] = useState(initialGalleryItems);
  const [cameraErrorNotice, setCameraErrorNotice] = useState('');
  const [pendingWarningFile, setPendingWarningFile] = useState(null);
  const [pendingWarningMessage, setPendingWarningMessage] = useState('');
  const [draftToast, setDraftToast] = useState('');

  const [resumableSessions, setResumableSessions] = useState(() =>
    Array.isArray(initialResumes) ? initialResumes : listUploadResumes()
  );

  const [photoUploading, setPhotoUploading] = useState(false);
  const [postError, setPostError] = useState(null);
  const [isCreatingPost, setIsCreatingPost] = useState(false);
  const [uploadedMediaResult, setUploadedMediaResult] = useState(null);
  const [publishedPost, setPublishedPost] = useState(null);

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

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:') && typeof URL?.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const baseSelectedFrameUrl = useMemo(() => {
    if (mediaMode === 'photo') return videoMeta.thumbnailDataUrl || previewUrl || null;
    const picked = frames[selectedFrameIndex]?.dataUrl;
    return picked || videoMeta.thumbnailDataUrl || null;
  }, [frames, mediaMode, previewUrl, selectedFrameIndex, videoMeta.thumbnailDataUrl]);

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
      if (!cancelled) setComposedThumbUrl(nextUrl || base);
    });
    return () => {
      cancelled = true;
    };
  }, [baseSelectedFrameUrl, coverText, renderCoverTextFn]);

  const aspectRatio = useMemo(() => {
    const w = Number(videoMeta.width || 720);
    const h = Number(videoMeta.height || 1280);
    if (w > 0 && h > 0) return Number((w / h).toFixed(4));
    return 0.5625;
  }, [videoMeta.height, videoMeta.width]);

  const isPortraitVideo = mediaMode === 'video' && aspectRatio <= 0.8;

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
        const postType = isPortraitVideo && shareToReels ? 'reel' : 'video';
        const created = await createPostFn({
          videoUrl: uploadResp.videoUrl,
          video_url: uploadResp.videoUrl,
          thumbnailUrl: uploadResp.thumbnailUrl || null,
          thumbnail_url: uploadResp.thumbnailUrl || null,
          type: postType,
          caption: caption.trim() || null,
          tags,
          visibility,
          category: category || null,
          allowComments,
          commentsEnabled: allowComments,
          allowReuse,
          reuseEnabled: allowReuse,
          width: videoMeta.width,
          height: videoMeta.height,
          aspectRatio,
          shareToReels: isPortraitVideo ? shareToReels : false,
        });
        if (checksum) removeUploadDraft(checksum);
        setPublishedPost(created);
      } catch (err) {
        setPostError(err?.message || 'Failed to publish post');
      } finally {
        setIsCreatingPost(false);
      }
    },
    [
      allowComments,
      allowReuse,
      aspectRatio,
      caption,
      category,
      checksum,
      createPostFn,
      isPortraitVideo,
      shareToReels,
      tags,
      videoMeta.height,
      videoMeta.width,
      visibility,
    ]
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

  useEffect(() => {
    if (step !== 'details' || !checksum) return undefined;
    const id = window.setInterval(() => {
      saveUploadDraft(checksum, buildDraftPayload());
    }, 10000);
    return () => window.clearInterval(id);
  }, [step, checksum, buildDraftPayload]);

  const isUploadingBusy =
    chunkUpload.state === 'uploading' ||
    chunkUpload.state === 'processing' ||
    photoUploading ||
    isCreatingPost;

  useEffect(() => {
    if (!isUploadingBusy) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isUploadingBusy]);

  const openPhotoInDetails = useCallback(
    async (file) => {
      if (Number(file.size || 0) > MAX_VIDEO_BYTES) {
        setCameraErrorNotice('Photo too large (max 50MB)');
        return;
      }
      setCameraErrorNotice('');
      const meta = await probePhotoFn(file);
      const photoChecksum = await checksumFn(file);
      setMediaMode('photo');
      setSelectedFile(file);
      setPreviewUrl(meta.dataUrl);
      setChecksum(photoChecksum);
      setVideoMeta({
        durationMs: 0,
        width: meta.width || 1080,
        height: meta.height || 1920,
        thumbnailDataUrl: meta.dataUrl,
      });
      setFrames([]);
      setShareToReels(false);
      setDraftToast('');
      setPostError(null);
      setPublishedPost(null);
      setStep('details');
    },
    [checksumFn, probePhotoFn]
  );

  const openVideoInDetails = useCallback(
    async (file) => {
      setCameraErrorNotice('');
      const meta = await probeVideoFn(file);
      const durCheck = validateVideoFile(file, meta?.durationMs ?? null);
      if (!durCheck.ok) {
        setCameraErrorNotice(durCheck.error);
        return;
      }

      const fileChecksum = await checksumFn(file);
      const extracted = await extractFramesFn(file, meta?.durationMs ?? 0, {
        frameCount: 6,
        fallbackThumb: meta?.thumbnailDataUrl || null,
      });

      const w = Number(meta?.width || 720);
      const h = Number(meta?.height || 1280);
      const ratio = w > 0 && h > 0 ? w / h : 0.5625;
      const totalSec = Math.max(1, Math.min(90, Math.round((meta?.durationMs || 1000) / 1000)));
      const objectUrl = typeof URL?.createObjectURL === 'function' ? URL.createObjectURL(file) : '';

      setMediaMode('video');
      setSelectedFile(file);
      setPreviewUrl(objectUrl);
      setChecksum(fileChecksum);
      setVideoMeta({
        durationMs: Number(meta?.durationMs || 0),
        width: w,
        height: h,
        thumbnailDataUrl: meta?.thumbnailDataUrl || extracted[0]?.dataUrl || null,
      });
      setFrames(extracted);
      setShareToReels(ratio <= 0.8);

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
        setDraftToast('');
      }

      setPostError(null);
      setPublishedPost(null);
      setStep('details');
    },
    [checksumFn, extractFramesFn, probeVideoFn]
  );

  const handleIncomingFile = useCallback(
    async (file, { skipMobileWarning = false } = {}) => {
      if (!file) return;
      setCameraErrorNotice('');

      if (isPhotoFile(file)) {
        await openPhotoInDetails(file);
        return;
      }

      const initialCheck = validateVideoFile(file);
      if (!initialCheck.ok) {
        setCameraErrorNotice(initialCheck.error);
        return;
      }

      if (initialCheck.warning && !skipMobileWarning) {
        setPendingWarningFile(file);
        setPendingWarningMessage(initialCheck.warning);
        return;
      }

      await openVideoInDetails(file);
    },
    [openPhotoInDetails, openVideoInDetails]
  );

  const handleConfirmMobileWarning = async () => {
    const f = pendingWarningFile;
    setPendingWarningFile(null);
    setPendingWarningMessage('');
    if (f) await openVideoInDetails(f);
  };

  const handlePickGalleryFiles = async (pickedFiles) => {
    if (!Array.isArray(pickedFiles) || pickedFiles.length === 0) return;
    if (pickedFiles.length === 1) {
      await handleIncomingFile(pickedFiles[0]);
      return;
    }
    const nextItems = pickedFiles.map((f, idx) => ({
      id: `picked-${Date.now()}-${idx}`,
      name: f.name,
      kind: isPhotoFile(f) ? 'photo' : 'video',
      mimeType: f.type,
      thumbUrl: isPhotoFile(f) && typeof URL?.createObjectURL === 'function' ? URL.createObjectURL(f) : '',
      durationSec: 0,
      file: f,
    }));
    setGalleryItems((prev) => [...nextItems, ...prev]);
  };

  const handleSelectGalleryItem = async (item) => {
    if (!item) return;
    if (item.file) {
      await handleIncomingFile(item.file);
    }
  };

  const handleDiscardResume = async (session) => {
    removeUploadResume(session.checksum);
    setResumableSessions((prev) => prev.filter((s) => s.publicId !== session.publicId));
    try {
      await cancelUploadRequest(session.publicId);
    } catch {
      // best effort
    }
  };

  const handleResumeClick = (session) => {
    setCameraErrorNotice(`Select "${session.fileName || 'video'}" in Gallery to resume from ${session.percent}%`);
  };

  const handleTogglePreviewPlay = () => {
    const v = detailsVideoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play?.().catch(() => {});
      setIsPlayingPreview(true);
    } else {
      v.pause?.();
      setIsPlayingPreview(false);
    }
  };

  const handlePost = async () => {
    if (!selectedFile) return;
    if (checksum) saveUploadDraft(checksum, buildDraftPayload());
    setPostError(null);
    setPublishedPost(null);

    if (mediaMode === 'photo') {
      setPhotoUploading(true);
      try {
        const finalPhotoDataUrl = composedThumbUrl || videoMeta.thumbnailDataUrl || previewUrl;
        const created = await createPostFn({
          imageDataUrl: finalPhotoDataUrl,
          type: 'image',
          caption: caption.trim() || null,
          tags,
          visibility,
          category: category || null,
          allowComments,
          commentsEnabled: allowComments,
          allowReuse,
          reuseEnabled: allowReuse,
          width: videoMeta.width,
          height: videoMeta.height,
          aspectRatio,
          shareToReels: false,
        });
        if (checksum) removeUploadDraft(checksum);
        setUploadedMediaResult({ thumbnailUrl: finalPhotoDataUrl });
        setPublishedPost(created);
      } catch (err) {
        setPostError(err?.message || 'Failed to publish photo');
      } finally {
        setPhotoUploading(false);
      }
      return;
    }

    await chunkUpload.startUpload(selectedFile, { skipWarning: true });
  };

  const handleRetryPost = async () => {
    setPostError(null);
    if (mediaMode === 'photo' || uploadedMediaResult?.videoUrl) {
      if (mediaMode === 'photo') {
        await handlePost();
      } else {
        await handleChunkUploadSuccess(uploadedMediaResult);
      }
      return;
    }
    await chunkUpload.retryUpload();
  };

  const handleResetToCamera = () => {
    chunkUpload.reset();
    setSelectedFile(null);
    setPreviewUrl('');
    setChecksum('');
    setFrames([]);
    setSelectedFrameIndex(0);
    setCoverText('');
    setShowCoverTextInput(false);
    setComposedThumbUrl(null);
    setAdjustments(DEFAULT_ADJUSTMENTS);
    setSelectedAudio(null);
    setCaption('');
    setTags([]);
    setTagInput('');
    setVisibility('public');
    setCategory('');
    setAllowComments(true);
    setAllowReuse(true);
    setShareToReels(true);
    setDraftToast('');
    setPostError(null);
    setUploadedMediaResult(null);
    setPublishedPost(null);
    setResumableSessions(listUploadResumes());
    setStep('camera');
  };

  const addTag = (raw) => {
    const clean = String(raw || '').replace(/^#+/, '').trim().toLowerCase();
    if (!clean || tags.includes(clean) || tags.length >= 30) return;
    setTags((prev) => [...prev, clean]);
  };

  const handleToggleAudioList = async () => {
    const nextOpen = !showAudioList;
    setShowAudioList(nextOpen);
    if (nextOpen && audioTracks.length === 0 && typeof window.fetch === 'function') {
      try {
        const res = await window.fetch(`${API_URL}/api/audio/library`);
        const data = await res?.json?.();
        if (data?.audios) setAudioTracks(data.audios);
      } catch {
        setAudioTracks([]);
      }
    }
  };

  const durationSecMax = Math.max(1, Math.min(90, Math.round((videoMeta.durationMs || 1000) / 1000)));
  const trimmedDurationSec = Math.max(1, trimRange.endSec - trimRange.startSec);
  const filterCss = `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`;
  const authorLabel = user?.username ? `@${user.username}` : user?.name || '@creator';

  // POSTED SUCCESS SCREEN
  if (publishedPost) {
    const shareCover = uploadedMediaResult?.thumbnailUrl || composedThumbUrl || baseSelectedFrameUrl;
    return (
      <main className="upload-posted-page" aria-label="Post published">
        <section className="upload-posted-card">
          <h1 style={{ margin: 0, textAlign: 'center', fontSize: 22, fontWeight: 700 }}>
            Posted
          </h1>
          <div className="upload-share-card" data-testid="upload-share-card">
            {shareCover && (
              <img src={shareCover} alt="Published post cover" className="upload-share-card__img" />
            )}
            <div className="upload-share-card__overlay">
              <strong style={{ fontSize: 13 }}>{authorLabel}</strong>
              {caption && <span style={{ fontSize: 12, color: '#9ca3af' }}>{caption}</span>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="upload-btn upload-btn--secondary"
              onClick={handleResetToCamera}
            >
              Upload another
            </button>
            <button
              type="button"
              className="upload-btn upload-btn--primary"
              onClick={() => navigate('/feed')}
            >
              See in feed
            </button>
          </div>
        </section>
      </main>
    );
  }

  const showCompactProgress =
    chunkUpload.state === 'uploading' ||
    chunkUpload.state === 'processing' ||
    photoUploading ||
    isCreatingPost;
  const stickyError = postError || (chunkUpload.state === 'failed' ? chunkUpload.error : null);
  const compactPercent = photoUploading || isCreatingPost ? 95 : Math.round(chunkUpload.progress?.percent || 0);

  return (
    <>
      {/* STEP 1: FULL-SCREEN CAMERA */}
      {step === 'camera' && (
        <CameraStage
          adjustments={adjustments}
          onAdjustmentsChange={setAdjustments}
          coverText={coverText}
          onCoverTextChange={setCoverText}
          selectedAudio={selectedAudio}
          onSelectAudio={setSelectedAudio}
          resumableSession={resumableSessions[0] || null}
          onResumeSessionClick={handleResumeClick}
          onDiscardSessionClick={handleDiscardResume}
          galleryItems={galleryItems}
          onClose={() => navigate(-1)}
          onCaptureComplete={(file) => handleIncomingFile(file)}
          onSelectGalleryItem={handleSelectGalleryItem}
          onPickGalleryFiles={handlePickGalleryFiles}
          uploadHookOptions={uploadHookOptions}
          onTextPostPublished={() => navigate('/feed')}
          cameraErrorNotice={cameraErrorNotice}
        />
      )}

      {/* STEP 2: DETAILS (Single scrollable screen) */}
      {step === 'details' && (
        <main className="upload-details-page" aria-label="Post details">
          <header className="upload-details__header">
            <h1 className="upload-details__title">Post Details</h1>
            <span className="upload-details__meta">
              {mediaMode === 'photo'
                ? 'Photo'
                : aspectRatio >= 1.2
                ? 'Landscape'
                : aspectRatio <= 0.8
                ? 'Portrait · 9:16'
                : 'Square'}
            </span>
          </header>

          <div className="upload-details__body">
            {draftToast && (
              <div className="upload-details__toast" role="status">
                {draftToast}
              </div>
            )}

            {/* TOP 9:16 PREVIEW */}
            <div className="upload-details__preview-box" data-testid="details-preview">
              {mediaMode === 'photo' ? (
                <img
                  src={previewUrl}
                  alt="Selected preview"
                  className="upload-details__preview-media"
                  style={{ filter: filterCss }}
                  data-testid="details-photo-preview"
                />
              ) : (
                <>
                  <video
                    ref={detailsVideoRef}
                    src={previewUrl || undefined}
                    poster={composedThumbUrl || baseSelectedFrameUrl || undefined}
                    muted={previewMuted}
                    playsInline
                    loop
                    className="upload-details__preview-media"
                    style={{ filter: filterCss }}
                    aria-label="Selected video preview"
                    data-playing={String(isPlayingPreview)}
                  />
                  <button
                    type="button"
                    className="upload-details__preview-tap"
                    onClick={handleTogglePreviewPlay}
                    aria-label={isPlayingPreview ? 'Pause preview' : 'Play preview'}
                  />
                  <button
                    type="button"
                    className="upload-details__sound-btn"
                    onClick={() => setPreviewMuted((m) => !m)}
                    aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
                  >
                    {previewMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                  </button>
                </>
              )}
              {coverText && (
                <div className="upload-details__overlay-text">{coverText}</div>
              )}
            </div>

            {/* 1) Caption + counter + hashtags */}
            <section className="upload-details__section">
              <div className="upload-details__label-row">
                <label htmlFor="details-caption" className="upload-details__label">
                  Caption
                </label>
                <span className="upload-details__meta">{caption.length} / 2200</span>
              </div>
              <textarea
                id="details-caption"
                maxLength={2200}
                value={caption}
                onChange={(e) => setCaption(e.target.value.slice(0, 2200))}
                placeholder="Write a caption and add #hashtags..."
                className="upload-details__textarea"
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addTag(tagInput);
                      setTagInput('');
                    }
                  }}
                  placeholder="Add hashtag"
                  aria-label="Add hashtag"
                  className="upload-details__input"
                />
                <button
                  type="button"
                  className="upload-btn upload-btn--secondary"
                  onClick={() => {
                    addTag(tagInput);
                    setTagInput('');
                  }}
                >
                  Add
                </button>
              </div>
              <div className="upload-details__chips" aria-label="Hashtag suggestions">
                {tagSuggestions.map((tag) => {
                  const active = tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      className={`upload-details__chip${active ? ' upload-details__chip--active' : ''}`}
                      onClick={() =>
                        setTags((prev) =>
                          prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                        )
                      }
                      aria-pressed={active}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2) Cover row (horizontal 6 frames + Add text) */}
            <section className="upload-details__section">
              <div className="upload-details__label-row">
                <span className="upload-details__label">Cover</span>
                <button
                  type="button"
                  className={`upload-details__chip${showCoverTextInput ? ' upload-details__chip--active' : ''}`}
                  onClick={() => setShowCoverTextInput((v) => !v)}
                >
                  Add text
                </button>
              </div>
              {mediaMode === 'video' && frames.length > 0 && (
                <div className="upload-details__cover-scroll" role="group" aria-label="Select cover frame">
                  {frames.map((frame, idx) => (
                    <button
                      key={frame.index ?? idx}
                      type="button"
                      className={`upload-details__frame-btn${selectedFrameIndex === idx ? ' upload-details__frame-btn--selected' : ''}`}
                      onClick={() => setSelectedFrameIndex(idx)}
                      aria-label={`Select cover frame ${idx + 1}`}
                      aria-pressed={selectedFrameIndex === idx}
                    >
                      {frame.dataUrl && (
                        <img
                          src={frame.dataUrl}
                          alt={`Frame ${idx + 1}`}
                          className="upload-details__frame-img"
                        />
                      )}
                    </button>
                  ))}
                </div>
              )}
              {showCoverTextInput && (
                <div>
                  <label htmlFor="details-cover-text" className="upload-details__label">
                    Cover text (max 40)
                  </label>
                  <input
                    id="details-cover-text"
                    type="text"
                    maxLength={40}
                    value={coverText}
                    onChange={(e) => setCoverText(e.target.value.slice(0, 40))}
                    placeholder="Overlay text on cover"
                    className="upload-details__input"
                  />
                </div>
              )}
            </section>

            {/* 3) Audio row */}
            <section className="upload-details__section">
              <div className="upload-details__label-row">
                <span className="upload-details__label">
                  {selectedAudio ? `Sound: ${selectedAudio.name}` : 'Original audio'}
                </span>
                <button
                  type="button"
                  className="upload-details__chip"
                  onClick={handleToggleAudioList}
                >
                  Add sound
                </button>
              </div>
              {showAudioList && (
                <div className="upload-details__chips">
                  <button
                    type="button"
                    className={`upload-details__chip${!selectedAudio ? ' upload-details__chip--active' : ''}`}
                    onClick={() => {
                      setSelectedAudio(null);
                      setShowAudioList(false);
                    }}
                  >
                    Original audio
                  </button>
                  {audioTracks.slice(0, 6).map((track) => (
                    <button
                      key={track.id}
                      type="button"
                      className={`upload-details__chip${selectedAudio?.id === track.id ? ' upload-details__chip--active' : ''}`}
                      onClick={() => {
                        setSelectedAudio(track);
                        setShowAudioList(false);
                      }}
                    >
                      {track.name}
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* 4) Trim row (videos only) */}
            {mediaMode === 'video' && (
              <section className="upload-details__section">
                <div className="upload-details__label-row">
                  <span className="upload-details__label">Trim</span>
                  <span className="upload-details__meta">
                    Duration: {trimmedDurationSec}s ({trimRange.startSec}s - {trimRange.endSec}s)
                  </span>
                </div>
                <div className="upload-details__slider-grid">
                  <label htmlFor="details-trim-start" className="upload-details__meta">
                    Trim start ({trimRange.startSec}s)
                    <input
                      id="details-trim-start"
                      type="range"
                      min={0}
                      max={Math.max(0, durationSecMax - 1)}
                      step={1}
                      value={trimRange.startSec}
                      onChange={(e) => {
                        const s = Math.max(0, Math.min(durationSecMax - 1, Number(e.target.value)));
                        setTrimRange((prev) => ({ startSec: s, endSec: Math.max(s + 1, prev.endSec) }));
                      }}
                      className="upload-details__range"
                    />
                  </label>
                  <label htmlFor="details-trim-end" className="upload-details__meta">
                    Trim end ({trimRange.endSec}s)
                    <input
                      id="details-trim-end"
                      type="range"
                      min={1}
                      max={durationSecMax}
                      step={1}
                      value={trimRange.endSec}
                      onChange={(e) => {
                        const end = Math.max(1, Math.min(durationSecMax, Number(e.target.value)));
                        setTrimRange((prev) => ({ startSec: Math.min(prev.startSec, end - 1), endSec: end }));
                      }}
                      className="upload-details__range"
                    />
                  </label>
                </div>
              </section>
            )}

            {/* 5) Adjust row (CSS filter preview only) */}
            <section className="upload-details__section">
              <span className="upload-details__label">Adjust</span>
              <label htmlFor="adjust-brightness" className="upload-details__meta">
                Brightness ({adjustments.brightness}%)
                <input
                  id="adjust-brightness"
                  type="range"
                  min={60}
                  max={140}
                  value={adjustments.brightness}
                  onChange={(e) => setAdjustments((a) => ({ ...a, brightness: Number(e.target.value) }))}
                  className="upload-details__range"
                />
              </label>
              <label htmlFor="adjust-contrast" className="upload-details__meta">
                Contrast ({adjustments.contrast}%)
                <input
                  id="adjust-contrast"
                  type="range"
                  min={60}
                  max={140}
                  value={adjustments.contrast}
                  onChange={(e) => setAdjustments((a) => ({ ...a, contrast: Number(e.target.value) }))}
                  className="upload-details__range"
                />
              </label>
              <label htmlFor="adjust-saturation" className="upload-details__meta">
                Saturation ({adjustments.saturation}%)
                <input
                  id="adjust-saturation"
                  type="range"
                  min={0}
                  max={180}
                  value={adjustments.saturation}
                  onChange={(e) => setAdjustments((a) => ({ ...a, saturation: Number(e.target.value) }))}
                  className="upload-details__range"
                />
              </label>
            </section>

            {/* 6) Post controls */}
            <section className="upload-details__section">
              <span className="upload-details__label" id="who-can-watch-label">
                Who can watch
              </span>
              <div className="upload-details__radio-group" role="radiogroup" aria-labelledby="who-can-watch-label">
                {[
                  { value: 'public', label: 'Public' },
                  { value: 'friends', label: 'Friends' },
                  { value: 'private', label: 'Private' },
                ].map((opt) => (
                  <label
                    key={opt.value}
                    className={`upload-details__radio${visibility === opt.value ? ' upload-details__radio--active' : ''}`}
                  >
                    <input
                      type="radio"
                      name="visibility"
                      value={opt.value}
                      checked={visibility === opt.value}
                      onChange={() => setVisibility(opt.value)}
                      style={{ accentColor: '#ff073a' }}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>

              <label className="upload-details__toggle-row" htmlFor="details-allow-comments">
                <span className="upload-details__label">Allow comments</span>
                <input
                  id="details-allow-comments"
                  type="checkbox"
                  checked={allowComments}
                  onChange={(e) => setAllowComments(e.target.checked)}
                  className="upload-details__checkbox"
                />
              </label>

              <label className="upload-details__toggle-row" htmlFor="details-allow-reuse">
                <span className="upload-details__label">Allow reuse</span>
                <input
                  id="details-allow-reuse"
                  type="checkbox"
                  checked={allowReuse}
                  onChange={(e) => setAllowReuse(e.target.checked)}
                  className="upload-details__checkbox"
                />
              </label>

              <label htmlFor="details-category" className="upload-details__label">
                Category
              </label>
              <select
                id="details-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="upload-details__select"
              >
                <option value="">Select category (optional)</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <label className="upload-details__toggle-row" htmlFor="details-share-reels">
                <span className="upload-details__label">Also share to Reels</span>
                <input
                  id="details-share-reels"
                  type="checkbox"
                  checked={isPortraitVideo ? shareToReels : false}
                  disabled={!isPortraitVideo}
                  onChange={(e) => setShareToReels(e.target.checked)}
                  className="upload-details__checkbox"
                />
              </label>
            </section>
          </div>

          {/* 7) STICKY BOTTOM BAR: Back + Post / compact progress / Retry */}
          <footer className="upload-sticky-bar" data-testid="details-sticky-bar">
            <div className="upload-sticky-bar__inner">
              {showCompactProgress ? (
                <>
                  <div className="upload-sticky-bar__progress-row">
                    <span>
                      {photoUploading || isCreatingPost
                        ? 'Publishing...'
                        : chunkUpload.paused
                        ? 'Paused'
                        : `Uploading (${compactPercent}%) · ${formatSpeed(chunkUpload.progress?.bytesPerSec)}`}
                    </span>
                    <button
                      type="button"
                      className="upload-btn upload-btn--secondary"
                      onClick={() => {
                        chunkUpload.cancelUpload();
                        setPhotoUploading(false);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                  <div
                    className="upload-sticky-bar__track"
                    role="progressbar"
                    aria-label="Upload progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={compactPercent}
                  >
                    <div
                      className="upload-sticky-bar__fill"
                      style={{ width: `${compactPercent}%` }}
                    />
                  </div>
                </>
              ) : stickyError ? (
                <>
                  <div role="alert" style={{ color: '#ff073a', fontSize: 13, fontWeight: 600 }}>
                    {stickyError}
                  </div>
                  <div className="upload-sticky-bar__actions">
                    <button
                      type="button"
                      className="upload-btn upload-btn--secondary"
                      onClick={() => {
                        if (checksum) saveUploadDraft(checksum, buildDraftPayload());
                        setStep('camera');
                      }}
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      className="upload-btn upload-btn--primary"
                      onClick={handleRetryPost}
                    >
                      Retry
                    </button>
                  </div>
                </>
              ) : (
                <div className="upload-sticky-bar__actions">
                  <button
                    type="button"
                    className="upload-btn upload-btn--secondary"
                    onClick={() => {
                      if (checksum) saveUploadDraft(checksum, buildDraftPayload());
                      setStep('camera');
                    }}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="upload-btn upload-btn--primary"
                    onClick={handlePost}
                  >
                    Post
                  </button>
                </div>
              )}
            </div>
          </footer>
        </main>
      )}

      {/* >25MB mobile-data confirmation modal */}
      {pendingWarningMessage && (
        <div className="upload-modal-backdrop" role="dialog" aria-modal="true" aria-label="Mobile data confirmation">
          <div className="upload-modal-card" role="alert">
            <p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{pendingWarningMessage}</p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="upload-btn upload-btn--secondary"
                onClick={() => {
                  setPendingWarningFile(null);
                  setPendingWarningMessage('');
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="upload-btn upload-btn--primary"
                onClick={handleConfirmMobileWarning}
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

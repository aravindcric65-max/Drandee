import React, { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Volume2, VolumeX } from 'lucide-react';
import { API_URL } from '../api';
import { UserContext } from '../context/UserContext';
import { publishToast } from '../context/PublishToastContext';
import { dispatchNewPostPublished } from '../utils/engagementSync';
import { lockScroll, unlockAllScroll, unlockScroll } from '../utils/scrollLock';
import PostSettingsSheet from '../components/upload/PostSettingsSheet';
import { useNoindex } from '../hooks/useNoindex';
import { formatSpeed } from '../components/upload/UploadProgress';
import { useChunkedUpload } from '../hooks/useChunkedUpload';
import {
  cancelUpload as cancelUploadRequest,
  computeSampledChecksum,
  mapUploadErrorMessage,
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

const CameraStage = lazy(() => import('../components/upload/CameraStage'));

const StickyUploadBarProgress = React.memo(function StickyUploadBarProgress({
  subscribeProgress,
  initialProgressRef,
  isCreating,
  paused,
  onCancel,
}) {
  const [progress, setProgress] = useState(
    () => initialProgressRef?.current || { percent: 0, bytesPerSec: 0 }
  );

  useEffect(() => {
    if (typeof subscribeProgress !== 'function') return undefined;
    return subscribeProgress((nextVal) => {
      if (nextVal) setProgress(nextVal);
    });
  }, [subscribeProgress]);

  const compactPercent = isCreating ? 95 : Math.round(progress?.percent || 0);

  return (
    <>
      <div className="upload-sticky-bar__progress-row">
        <span>
          {isCreating
            ? 'Publishing...'
            : paused
            ? 'Paused'
            : `Uploading (${compactPercent}%) · ${formatSpeed(progress?.bytesPerSec)}`}
        </span>
        <button
          type="button"
          className="upload-btn upload-btn--secondary"
          onClick={onCancel}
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
  );
});

const DetailsCaptionCard = React.memo(function DetailsCaptionCard({
  externalCaption,
  captionRef,
  onDebouncedCaptionChange,
}) {
  const [localCaption, setLocalCaption] = useState(externalCaption || '');
  const timerRef = useRef(null);

  useEffect(() => {
    setLocalCaption(externalCaption || '');
    if (captionRef) captionRef.current = externalCaption || '';
  }, [externalCaption, captionRef]);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  const handleChange = (e) => {
    const next = e.target.value.slice(0, 2200);
    setLocalCaption(next);
    if (captionRef) captionRef.current = next;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      onDebouncedCaptionChange(next);
    }, 250);
  };

  return (
    <section className="upload-details__section">
      <div className="upload-details__label-row">
        <label htmlFor="details-caption" className="upload-details__label">
          Caption
        </label>
        <span className="upload-details__meta">{localCaption.length} / 2200</span>
      </div>
      <textarea
        id="details-caption"
        maxLength={2200}
        value={localCaption}
        onChange={handleChange}
        placeholder="Write a caption and add #hashtags..."
        className="upload-details__textarea"
      />
    </section>
  );
});

const DEFAULT_ADJUSTMENTS = { brightness: 100, contrast: 100, saturation: 100 };

function extractHashtagsFromCaption(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const matches = text.match(/#([a-zA-Z0-9_]{1,40})/g) || [];
  return Array.from(
    new Set(matches.map((m) => m.slice(1).toLowerCase()).filter(Boolean))
  );
}

function mergeNormalizedTags(explicitTags, captionText) {
  return Array.from(
    new Set([
      ...(Array.isArray(explicitTags) ? explicitTags : []),
      ...extractHashtagsFromCaption(captionText),
    ].map((t) => String(t || '').replace(/^#+/, '').trim().toLowerCase()).filter(Boolean))
  );
}

function computeCommentsOffAt(windowKey) {
  if (windowKey === '24h') {
    return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  }
  if (windowKey === '7d') {
    return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  return null;
}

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
    const err = new Error(data.error || data.message || `Failed to create post (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    err.reason = data.reason;
    throw err;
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

export function getDefaultPublishDestination({ width, height, aspectRatio, durationMs } = {}) {
  const w = Number(width);
  const h = Number(height);
  const ratio =
    Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
      ? w / h
      : Number(aspectRatio) || 0.5625;
  const durSec =
    durationMs != null && Number.isFinite(Number(durationMs)) && Number(durationMs) > 0
      ? Number(durationMs) / 1000
      : 0;

  if (ratio >= 1.2) return 'long_form';
  if (ratio <= 0.8) {
    if (durSec > 90) return 'home';
    return 'reel';
  }
  return 'home';
}

function resolveDestinationRoute(postObj, fallbackDest) {
  const ct = String(postObj?.content_type || '').toLowerCase();
  if (ct === 'long_form' || (!ct && fallbackDest === 'long_form')) {
    return { path: postObj?.id ? `/theatre?post=${postObj.id}` : '/theatre', label: 'See in theatre' };
  }
  if (ct === 'reel' || (!ct && fallbackDest === 'reel')) {
    return { path: postObj?.id ? `/reels?post=${postObj.id}` : '/reels', label: 'See in reels' };
  }
  return { path: '/feed', label: 'See in feed' };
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
  useNoindex('noindex, follow');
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
  const [hideLikeCount, setHideLikeCount] = useState(false);
  const [replyPolicy, setReplyPolicy] = useState('everyone');
  const [commentsOffWindow, setCommentsOffWindow] = useState('');
  const [location, setLocation] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [portfolio, setPortfolio] = useState(false);
  const [cameraMode, setCameraMode] = useState(() => {
    try {
      const saved = window.localStorage?.getItem('drandee_upload_camera_mode');
      return ['reel', 'long_form', 'photo', 'text'].includes(saved) ? saved : 'reel';
    } catch {
      return 'reel';
    }
  });
  const handleCameraModeChange = useCallback((nextMode) => {
    const safeMode = ['reel', 'long_form', 'photo', 'text'].includes(nextMode) ? nextMode : 'reel';
    setCameraMode(safeMode);
    try {
      window.localStorage?.setItem('drandee_upload_camera_mode', safeMode);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [publishDestination, setPublishDestination] = useState('reel'); // 'reel' | 'long_form' | 'home'
  const shareToReels = publishDestination === 'reel';

  const [photoPreviews, setPhotoPreviews] = useState([]);
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(0);
  const [openAccordion, setOpenAccordion] = useState(null);
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [isSuggestingTags, setIsSuggestingTags] = useState(false);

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
  const [publishTimedOut, setPublishTimedOut] = useState(false);
  const [isRetryingPublish, setIsRetryingPublish] = useState(false);

  const framesCacheRef = useRef(new Map());
  const toastFiredForPostRef = useRef(new Set());
  const captionRef = useRef('');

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

  const notifyPostLive = useCallback(
    (postObj, kind = 'video') => {
      if (!postObj) return;
      const key = postObj.id != null ? String(postObj.id) : `local-${Date.now()}`;
      if (toastFiredForPostRef.current.has(key)) return;
      toastFiredForPostRef.current.add(key);
        const targetRoute = resolveDestinationRoute(postObj, publishDestination);
        dispatchNewPostPublished(postObj);
        publishToast.show({
          type: 'success',
          title:
            kind === 'photo'
              ? 'Posted · Your photo is live'
              : kind === 'text'
              ? 'Posted · Your post is live'
              : 'Posted · Your video is live',
          postId: postObj.id ?? null,
          action: {
            label: 'View',
            onClick: () => navigate(postObj.id ? `/post/${postObj.id}` : targetRoute.path),
          },
        });
      },
      [navigate, publishDestination]
  );

  const handleRetryPublishedPost = useCallback(async (postIdToRetry) => {
    if (!postIdToRetry || isRetryingPublish) return;
    setIsRetryingPublish(true);
    try {
      const res = await window.fetch(`${API_URL}/api/posts/${encodeURIComponent(postIdToRetry)}/retry`, {
        method: 'POST',
      });
      const data = await res?.json?.();
      if (res?.ok && data?.post) {
        setPublishTimedOut(false);
        setPublishedPost(data.post);
      }
    } catch {
      publishToast.show({
        type: 'error',
        title: "Couldn't publish. Tap to retry.",
        action: { onClick: () => handleRetryPublishedPost(postIdToRetry) },
      });
    } finally {
      setIsRetryingPublish(false);
    }
  }, [isRetryingPublish]);

  useEffect(() => {
    const postId = publishedPost?.id;
    const status = String(publishedPost?.status || 'ready').toLowerCase();
    if (!postId || status !== 'processing') {
      return undefined;
    }

    let cancelled = false;
    const startedAt = Date.now();
    let pollInterval = null;
    let timeoutTimer = null;

    const stopTimers = () => {
      if (pollInterval) {
        window.clearInterval(pollInterval);
        pollInterval = null;
      }
      if (timeoutTimer) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };

    const runPoll = async () => {
      if (cancelled) return;
      if (Date.now() - startedAt >= 30000) {
        stopTimers();
        if (!cancelled) setPublishTimedOut(true);
        return;
      }
      try {
        const res = await window.fetch(`${API_URL}/api/posts/${encodeURIComponent(postId)}`);
        if (!res?.ok) return;
        const data = await res.json();
        const fresh = data?.post;
        if (cancelled || !fresh) return;
        const nextStatus = String(fresh.status || 'ready').toLowerCase();
        if (nextStatus === 'ready' || nextStatus === 'scheduled') {
          stopTimers();
          setPublishTimedOut(false);
          setPublishedPost(fresh);
          notifyPostLive(fresh, mediaMode);
        } else if (nextStatus === 'failed') {
          stopTimers();
          setPublishTimedOut(false);
          setPublishedPost(fresh);
          publishToast.show({
            type: 'error',
            title: "Couldn't publish. Tap to retry.",
            action: { onClick: () => handleRetryPublishedPost(fresh.id) },
          });
        }
      } catch {
        // transient network error; continue until 30s timeout
      }
    };

    pollInterval = window.setInterval(runPoll, 4000);
    timeoutTimer = window.setTimeout(() => {
      stopTimers();
      if (!cancelled) setPublishTimedOut(true);
    }, 30000);

    return () => {
      cancelled = true;
      stopTimers();
    };
  }, [handleRetryPublishedPost, mediaMode, notifyPostLive, publishedPost?.id, publishedPost?.status]);

  // Body scroll enabled ONLY on Details/Posted when no modal lock is active; release all locks leaving /upload
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return undefined;
    if (step === 'camera') {
      document.body.classList.remove('upload-scroll-enabled');
    } else {
      document.body.classList.add('upload-scroll-enabled');
    }
    return () => {
      document.body.classList.remove('upload-scroll-enabled');
    };
  }, [step]);

  useEffect(() => {
    if (pendingWarningMessage) {
      lockScroll('mobile-data-modal');
      return () => unlockScroll('mobile-data-modal');
    }
    unlockScroll('mobile-data-modal');
    return undefined;
  }, [pendingWarningMessage]);

  useEffect(() => {
    return () => {
      unlockAllScroll();
    };
  }, []);

  // Push sticky bar above the mobile virtual keyboard via visualViewport
  const [keyboardInset, setKeyboardInset] = useState(0);
  useEffect(() => {
    if (step !== 'details' || typeof window === 'undefined' || !window.visualViewport) {
      setKeyboardInset(0);
      return undefined;
    }
    const vv = window.visualViewport;
    const syncViewport = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      setKeyboardInset(inset > 40 ? inset : 0);
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      setKeyboardInset(0);
    };
  }, [step]);

  const handleChunkUploadSuccess = useCallback(
    async (uploadResp) => {
      setUploadedMediaResult(uploadResp);
      setPostError(null);
      setIsCreatingPost(true);
      try {
        const cleanCaption = (captionRef.current || caption).trim() || null;
        const normalizedTags = mergeNormalizedTags(tags, cleanCaption);
        const destContentType = publishDestination === 'home' ? 'video' : publishDestination;
        const destLegacyType = publishDestination === 'home' ? 'home' : publishDestination;
        const created = await createPostFn({
          post_type: 'video',
          videoUrl: uploadResp.videoUrl,
          video_url: uploadResp.videoUrl,
          thumbnailUrl: uploadResp.thumbnailUrl || null,
          thumbnail_url: uploadResp.thumbnailUrl || null,
          type: destLegacyType,
          content_type: destContentType,
          destination: publishDestination,
          caption: cleanCaption,
          tags: normalizedTags,
          visibility,
          category: category || null,
          allowComments,
          commentsEnabled: allowComments,
          allowReuse,
          reuseEnabled: allowReuse,
          hide_like_count: hideLikeCount,
          reply_policy: allowComments ? replyPolicy : 'no_one',
          location: location.trim() || null,
          portfolio,
          scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : null,
          comments_off_at: allowComments ? computeCommentsOffAt(commentsOffWindow) : null,
          width: videoMeta.width,
          height: videoMeta.height,
          aspectRatio,
          duration: videoMeta.durationMs ? Math.round(videoMeta.durationMs / 1000) : null,
          durationMs: videoMeta.durationMs || null,
          shareToReels: publishDestination === 'reel',
        });
        if (checksum) removeUploadDraft(checksum);
        setPublishTimedOut(false);
        setPublishedPost(created);
        if (!created?.status || created.status === 'ready' || created.status === 'scheduled') {
          notifyPostLive(created, 'video');
        }
      } catch (err) {
        const msg = mapUploadErrorMessage(err);
        setPostError(msg);
        publishToast.show({
          type: 'error',
          title: "Couldn't publish. Tap to retry.",
        });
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
      commentsOffWindow,
      createPostFn,
      hideLikeCount,
      location,
      notifyPostLive,
      portfolio,
      publishDestination,
      replyPolicy,
      scheduledAt,
      tags,
      videoMeta.durationMs,
      videoMeta.height,
      videoMeta.width,
      visibility,
    ]
  );

  const chunkUpload = useChunkedUpload({
    emitProgressState: false,
    ...uploadHookOptions,
    checksumFn: async () => checksum || checksumFn(selectedFile),
    probeFn: async () => latestProbeMetaRef.current,
    onSuccess: handleChunkUploadSuccess,
  });

  const buildDraftPayload = useCallback(
    () => ({
      caption: captionRef.current || caption,
      visibility,
      selectedFrameIndex,
      trimRange,
      coverText,
      tags,
      category,
      allowComments,
      allowReuse,
      publishDestination,
    }),
    [allowComments, allowReuse, caption, category, coverText, publishDestination, selectedFrameIndex, tags, trimRange, visibility]
  );

  const latestDraftPayloadRef = useRef(buildDraftPayload());
  latestDraftPayloadRef.current = buildDraftPayload();

  useEffect(() => {
    if (step !== 'details' || !checksum) return undefined;
    const id = window.setInterval(() => {
      saveUploadDraft(checksum, latestDraftPayloadRef.current);
    }, 10000);
    return () => window.clearInterval(id);
  }, [step, checksum]);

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
    async (filesInput) => {
      const fileList = Array.isArray(filesInput) ? filesInput.slice(0, 4) : [filesInput].filter(Boolean);
      if (fileList.length === 0) return;
      for (const f of fileList) {
        if (Number(f.size || 0) > MAX_VIDEO_BYTES) {
          setCameraErrorNotice('Photo too large (max 50MB)');
          return;
        }
      }
      setCameraErrorNotice('');
      const probed = await Promise.all(fileList.map((f) => probePhotoFn(f)));
      const firstMeta = probed[0];
      const photoChecksum = await checksumFn(fileList[0]);
      setMediaMode('photo');
      setSelectedFile(fileList[0]);
      setPhotoPreviews(probed.map((p) => p.dataUrl).filter(Boolean));
      setSelectedPhotoIndex(0);
      setPreviewUrl(firstMeta.dataUrl);
      setChecksum(photoChecksum);
      setVideoMeta({
        durationMs: 0,
        width: firstMeta.width || 1080,
        height: firstMeta.height || 1920,
        thumbnailDataUrl: firstMeta.dataUrl,
      });
      setFrames([]);
      setOpenAccordion(null);
      setPublishDestination('home');
      setDraftToast('');
      setPostError(null);
      setPublishedPost(null);
      setStep('details');
    },
    [checksumFn, probePhotoFn]
  );

  const openVideoInDetails = useCallback(
    async (file, options = {}) => {
      setCameraErrorNotice('');
      const capturedMode = options?.mode || null;
      const fromCamera = Boolean(options?.fromCamera);
      const effectiveMode = capturedMode || cameraMode;
      const skipDurationLimit = effectiveMode === 'long_form';
      const meta = await probeVideoFn(file);
      const durCheck = validateVideoFile(file, meta?.durationMs ?? null, { skipDurationLimit });
      if (!durCheck.ok) {
        setCameraErrorNotice(durCheck.error);
        return;
      }

      const fileChecksum = await checksumFn(file);
      const frameCacheKey = `${file.name || 'video'}:${file.size || 0}:${file.lastModified || 0}:${fileChecksum}`;
      let extracted = framesCacheRef.current.get(frameCacheKey);
      if (!extracted) {
        extracted = await extractFramesFn(file, meta?.durationMs ?? 0, {
          frameCount: 6,
          fallbackThumb: meta?.thumbnailDataUrl || null,
        });
        framesCacheRef.current.set(frameCacheKey, extracted);
      }

      const w = Number(meta?.width || 720);
      const h = Number(meta?.height || 1280);
      const ratio = w > 0 && h > 0 ? w / h : 0.5625;
      const rawDurSec = Math.max(1, Math.round((meta?.durationMs || 1000) / 1000));
      const totalSec = skipDurationLimit ? rawDurSec : Math.min(90, rawDurSec);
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
      const hintDest = getDefaultPublishDestination({
        width: w,
        height: h,
        aspectRatio: ratio,
        durationMs: meta?.durationMs,
      });
      const defaultDest = fromCamera
        ? (effectiveMode === 'long_form' ? 'long_form' : 'reel')
        : effectiveMode === 'long_form'
        ? 'long_form'
        : hintDest;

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
        setPublishDestination(
          ['reel', 'long_form', 'home'].includes(existingDraft.publishDestination)
            ? existingDraft.publishDestination
            : defaultDest
        );
        setDraftToast('Draft restored');
      } else {
        setPublishDestination(defaultDest);
        setSelectedFrameIndex(0);
        setTrimRange({ startSec: 0, endSec: totalSec });
        setDraftToast('');
      }

      setPostError(null);
      setPublishedPost(null);
      setStep('details');
    },
    [cameraMode, checksumFn, extractFramesFn, probeVideoFn]
  );

  const handleIncomingFile = useCallback(
    async (file, { skipMobileWarning = false, mode = null, fromCamera = false } = {}) => {
      if (!file) return;
      setCameraErrorNotice('');

      if (isPhotoFile(file)) {
        await openPhotoInDetails(file);
        return;
      }

      const skipDurationLimit = (mode || cameraMode) === 'long_form';
      const initialCheck = validateVideoFile(file, null, { skipDurationLimit });
      if (!initialCheck.ok) {
        setCameraErrorNotice(initialCheck.error);
        return;
      }

      if (initialCheck.warning && !skipMobileWarning) {
        setPendingWarningFile(file);
        setPendingWarningMessage(initialCheck.warning);
        return;
      }

      await openVideoInDetails(file, { mode, fromCamera });
    },
    [cameraMode, openPhotoInDetails, openVideoInDetails]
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
    const allPhotos = pickedFiles.every((f) => isPhotoFile(f));
    if (allPhotos) {
      await openPhotoInDetails(pickedFiles.slice(0, 4));
      return;
    }
    const nextItems = pickedFiles.map((f, idx) => ({
      id: `picked-${Date.now()}-${idx}`,
      name: f.name,
      sizeBytes: f.size,
      kind: isPhotoFile(f) ? 'photo' : 'video',
      mimeType: f.type,
      thumbUrl: typeof URL?.createObjectURL === 'function' ? URL.createObjectURL(f) : '',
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
        const cleanCaption = (captionRef.current || caption).trim() || null;
        const normalizedTags = mergeNormalizedTags(tags, cleanCaption);
        const multiUrls = photoPreviews.length > 1
          ? [finalPhotoDataUrl, ...photoPreviews.slice(1)]
          : [finalPhotoDataUrl];
        const created = await createPostFn({
          post_type: 'photo',
          imageDataUrl: finalPhotoDataUrl,
          imageDataUrls: multiUrls,
          thumbnailUrl: finalPhotoDataUrl,
          type: multiUrls.length > 1 ? 'carousel' : 'image',
          caption: cleanCaption,
          tags: normalizedTags,
          visibility,
          category: category || null,
          allowComments,
          commentsEnabled: allowComments,
          allowReuse,
          reuseEnabled: allowReuse,
          hide_like_count: hideLikeCount,
          reply_policy: allowComments ? replyPolicy : 'no_one',
          location: location.trim() || null,
          portfolio,
          scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : null,
          comments_off_at: allowComments ? computeCommentsOffAt(commentsOffWindow) : null,
          width: videoMeta.width,
          height: videoMeta.height,
          aspectRatio,
          shareToReels: false,
        });
        if (checksum) removeUploadDraft(checksum);
        setUploadedMediaResult({ thumbnailUrl: finalPhotoDataUrl });
        setPublishTimedOut(false);
        setPublishedPost(created);
        if (!created?.status || created.status === 'ready' || created.status === 'scheduled') {
          notifyPostLive(created, 'photo');
        }
      } catch (err) {
        setPostError(mapUploadErrorMessage(err));
        publishToast.show({
          type: 'error',
          title: "Couldn't publish. Tap to retry.",
        });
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
    captionRef.current = '';
    setTags([]);
    setTagInput('');
    setVisibility('public');
    setCategory('');
    setAllowComments(true);
    setAllowReuse(true);
    setHideLikeCount(false);
    setReplyPolicy('everyone');
    setCommentsOffWindow('');
    setLocation('');
    setScheduledAt('');
    setPortfolio(false);
    setPhotoPreviews([]);
    setSelectedPhotoIndex(0);
    setOpenAccordion(null);
    setShowSettingsSheet(false);
    setPublishDestination('reel');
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

  const handleSuggestTags = async () => {
    if (isSuggestingTags) return;
    setIsSuggestingTags(true);
    try {
      const keywords = (captionRef.current || caption).trim() || tags.join(' ') || category || 'drandee creative video';
      const res = await window.fetch(`${API_URL}/api/ai-caption/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keywords, tone: 'engaging' }),
      });
      const data = await res?.json?.();
      const suggested = Array.isArray(data?.hashtags) ? data.hashtags : tagSuggestions.slice(0, 4);
      for (const t of suggested) {
        addTag(t);
      }
    } catch {
      for (const t of tagSuggestions.slice(0, 3)) {
        addTag(t);
      }
    } finally {
      setIsSuggestingTags(false);
    }
  };

  const handleToggleAccordion = (key) => {
    setOpenAccordion((prev) => (prev === key ? null : key));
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

  // POSTED SUCCESS / PROCESSING SCREEN
  if (publishedPost) {
    const shareCover = uploadedMediaResult?.thumbnailUrl || composedThumbUrl || baseSelectedFrameUrl;
    const pubStatus = String(publishedPost.status || 'ready').toLowerCase();
    const isProcessingState = pubStatus === 'processing';
    const isFailedState = pubStatus === 'failed';
    const publishedOwnerId =
      publishedPost.creatorId ?? publishedPost.user_id ?? publishedPost.creator?.id ?? null;
    const isPublishedOwner = Boolean(
      user?.id && (!publishedOwnerId || String(user.id) === String(publishedOwnerId))
    );

    return (
      <main className="upload-posted-page" aria-label="Post published">
        <section className="upload-posted-card">
          <h1 style={{ margin: 0, textAlign: 'center', fontSize: 22, fontWeight: 700 }}>
            {isProcessingState
              ? publishTimedOut
                ? "Still processing — we'll notify you when it's live"
                : 'Processing…'
              : isFailedState
              ? "Couldn't publish"
              : 'Posted'}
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
          {isFailedState && (
            <p role="alert" style={{ margin: 0, textAlign: 'center', color: '#ff073a', fontSize: 13 }}>
              {publishedPost.publish_error || "Couldn't publish. Tap to retry."}
            </p>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            {(isProcessingState || isFailedState) ? (
              <>
                <button
                  type="button"
                  className="upload-btn upload-btn--secondary"
                  onClick={() => navigate('/feed')}
                >
                  Go home
                </button>
                {(publishTimedOut || isFailedState) && isPublishedOwner && (
                  <button
                    type="button"
                    className="upload-btn upload-btn--primary"
                    disabled={isRetryingPublish}
                    onClick={() => handleRetryPublishedPost(publishedPost.id)}
                  >
                    {isRetryingPublish ? 'Retrying…' : 'Retry'}
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="upload-btn upload-btn--secondary"
                  onClick={handleResetToCamera}
                >
                  Upload another
                </button>
                {(() => {
                  const destCta = resolveDestinationRoute(publishedPost, publishDestination);
                  return (
                    <button
                      type="button"
                      className="upload-btn upload-btn--primary"
                      onClick={() => navigate(destCta.path, { state: { post: publishedPost } })}
                    >
                      {destCta.label}
                    </button>
                  );
                })()}
              </>
            )}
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

  return (
    <>
      {/* STEP 1: FULL-SCREEN CAMERA (lazy-loaded) */}
      {step === 'camera' && (
        <Suspense fallback={<div className="upload-camera-skeleton" aria-busy="true" />}>
          <CameraStage
            cameraMode={cameraMode}
            onCameraModeChange={handleCameraModeChange}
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
            onCaptureComplete={(file, meta) => handleIncomingFile(file, meta)}
            onSelectGalleryItem={handleSelectGalleryItem}
            onPickGalleryFiles={handlePickGalleryFiles}
            uploadHookOptions={uploadHookOptions}
            onTextPostPublished={() => navigate('/feed')}
            cameraErrorNotice={cameraErrorNotice}
          />
        </Suspense>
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

            {/* TOP 55%: 9:16 PREVIEW WITH OVERLAID THIN 6-FRAME COVER STRIP */}
            <section className="upload-details__preview-zone" data-testid="details-preview-zone">
              <div className="upload-details__preview-box" data-testid="details-preview">
                {mediaMode === 'photo' ? (
                  <>
                    <img
                      src={photoPreviews[selectedPhotoIndex] || previewUrl}
                      alt="Selected preview"
                      className="upload-details__preview-media"
                      style={{ filter: filterCss }}
                      data-testid="details-photo-preview"
                    />
                    {photoPreviews.length > 1 && (
                      <div className="upload-details__photo-strip" aria-label="Selected photos">
                        {photoPreviews.map((pUrl, idx) => (
                          <button
                            key={idx}
                            type="button"
                            className={`upload-details__photo-pill${selectedPhotoIndex === idx ? ' upload-details__photo-pill--active' : ''}`}
                            onClick={() => setSelectedPhotoIndex(idx)}
                            aria-label={`Preview photo ${idx + 1}`}
                          >
                            {idx + 1}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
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
                    {frames.length > 0 && (
                      <div
                        className="upload-details__cover-overlay-strip"
                        role="group"
                        aria-label="Select cover frame"
                        data-testid="details-cover-filmstrip"
                      >
                        {frames.map((frame, idx) => (
                          <button
                            key={frame.index ?? idx}
                            type="button"
                            className={`upload-details__frame-btn upload-details__frame-btn--mini${selectedFrameIndex === idx ? ' upload-details__frame-btn--selected' : ''}`}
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
                  </>
                )}
                {coverText && (
                  <div className="upload-details__overlay-text">{coverText}</div>
                )}
              </div>
            </section>

            {/* BOTTOM 45%: CALM SCROLLABLE ROWS */}
            <div className="upload-details__rows" data-testid="details-scroll-rows">
              {/* Row 1: Caption */}
              <DetailsCaptionCard
                externalCaption={caption}
                captionRef={captionRef}
                onDebouncedCaptionChange={setCaption}
              />

              {/* Row 2: Tags + AI suggest */}
              <section className="upload-details__section">
                <div className="upload-details__label-row">
                  <span className="upload-details__label">Tags</span>
                  <button
                    type="button"
                    className="upload-details__chip"
                    onClick={handleSuggestTags}
                    disabled={isSuggestingTags}
                    aria-label="AI suggest tags"
                  >
                    {isSuggestingTags ? 'Suggesting…' : 'AI suggest'}
                  </button>
                </div>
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
                  {Array.from(new Set([...tags, ...tagSuggestions])).map((tag) => {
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

              {/* Row 3: Cover text accordion */}
              <section className="upload-details__row-card">
                <button
                  type="button"
                  className="upload-details__row-trigger"
                  aria-expanded={openAccordion === 'cover'}
                  onClick={() => handleToggleAccordion('cover')}
                >
                  <span className="upload-details__label">Cover</span>
                  <span className="upload-details__meta">
                    {coverText ? `"${coverText.slice(0, 16)}"` : 'Add text'}
                  </span>
                </button>
                <div className={`upload-details__row-body${openAccordion === 'cover' ? ' upload-details__row-body--open' : ''}`}>
                  <div className="upload-details__label-row" style={{ marginBottom: 8 }}>
                    <button
                      type="button"
                      className={`upload-details__chip${showCoverTextInput ? ' upload-details__chip--active' : ''}`}
                      onClick={() => setShowCoverTextInput((v) => !v)}
                    >
                      Add text
                    </button>
                  </div>
                  {(showCoverTextInput || openAccordion === 'cover') && (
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
                </div>
              </section>

              {/* Row 4: Audio accordion */}
              <section className="upload-details__row-card">
                <button
                  type="button"
                  className="upload-details__row-trigger"
                  aria-expanded={openAccordion === 'audio'}
                  onClick={() => {
                    handleToggleAccordion('audio');
                    if (openAccordion !== 'audio') {
                      handleToggleAudioList();
                    }
                  }}
                >
                  <span className="upload-details__label">Audio</span>
                  <span className="upload-details__meta">
                    {selectedAudio ? selectedAudio.name : 'Original audio'}
                  </span>
                </button>
                <div className={`upload-details__row-body${openAccordion === 'audio' ? ' upload-details__row-body--open' : ''}`}>
                  <div className="upload-details__chips">
                    <button
                      type="button"
                      className={`upload-details__chip${!selectedAudio ? ' upload-details__chip--active' : ''}`}
                      onClick={() => setSelectedAudio(null)}
                    >
                      Original audio
                    </button>
                    {audioTracks.slice(0, 6).map((track) => (
                      <button
                        key={track.id}
                        type="button"
                        className={`upload-details__chip${selectedAudio?.id === track.id ? ' upload-details__chip--active' : ''}`}
                        onClick={() => setSelectedAudio(track)}
                      >
                        {track.name}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Row 5: Trim accordion (videos only) */}
              {mediaMode === 'video' && (
                <section className="upload-details__row-card">
                  <button
                    type="button"
                    className="upload-details__row-trigger"
                    aria-expanded={openAccordion === 'trim'}
                    onClick={() => handleToggleAccordion('trim')}
                  >
                    <span className="upload-details__label">Trim</span>
                    <span className="upload-details__meta">
                      {trimmedDurationSec}s ({trimRange.startSec}s - {trimRange.endSec}s)
                    </span>
                  </button>
                  <div className={`upload-details__row-body${openAccordion === 'trim' ? ' upload-details__row-body--open' : ''}`}>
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
                  </div>
                </section>
              )}

              {/* Row 6: Adjust accordion */}
              <section className="upload-details__row-card">
                <button
                  type="button"
                  className="upload-details__row-trigger"
                  aria-expanded={openAccordion === 'adjust'}
                  onClick={() => handleToggleAccordion('adjust')}
                >
                  <span className="upload-details__label">Adjust</span>
                  <span className="upload-details__meta">
                    {adjustments.brightness === 100 && adjustments.contrast === 100 && adjustments.saturation === 100
                      ? 'Natural'
                      : 'Edited'}
                  </span>
                </button>
                <div className={`upload-details__row-body${openAccordion === 'adjust' ? ' upload-details__row-body--open' : ''}`}>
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
                </div>
              </section>

              {/* Row 7: Destination segmented control + Settings > sheet trigger */}
              {mediaMode === 'video' && (
                <section className="upload-details__section" data-testid="publish-destination-control">
                  <div className="upload-details__label-row">
                    <span className="upload-details__label" id="publish-to-label">Publish to</span>
                  </div>
                  <div className="upload-details__chips" role="group" aria-labelledby="publish-to-label">
                    {[
                      { id: 'reel', label: 'Reels' },
                      { id: 'long_form', label: 'Long-form / Theatre' },
                      { id: 'home', label: 'Home only' },
                    ].map((opt) => {
                      const active = publishDestination === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          data-testid={`publish-dest-${opt.id}`}
                          className={`upload-details__chip${active ? ' upload-details__chip--active' : ''}`}
                          onClick={() => setPublishDestination(opt.id)}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="upload-details__meta" style={{ margin: 0 }}>
                    Reels: short vertical. Theatre: full landscape video.
                  </p>
                  {publishDestination === 'reel' && aspectRatio >= 1.2 && (
                    <div
                      role="alert"
                      data-testid="reels-landscape-warning"
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: '#F59E0B',
                        background: 'rgba(245, 158, 11, 0.1)',
                        border: '1px solid rgba(245, 158, 11, 0.35)',
                        borderRadius: 10,
                        padding: '8px 12px',
                      }}
                    >
                      This is landscape. It will still post, but Reels is portrait.
                    </div>
                  )}
                </section>
              )}

              <section className="upload-details__row-card">
                <button
                  type="button"
                  className="upload-details__row-trigger"
                  onClick={() => setShowSettingsSheet(true)}
                  data-testid="open-post-settings"
                >
                  <span className="upload-details__label">Settings &gt;</span>
                  <span className="upload-details__meta">
                    {visibility.charAt(0).toUpperCase() + visibility.slice(1)} · {allowComments ? 'Comments on' : 'Comments off'}
                  </span>
                </button>
              </section>
            </div>
          </div>

          <PostSettingsSheet
            isOpen={showSettingsSheet}
            onClose={() => setShowSettingsSheet(false)}
            visibility={visibility}
            onVisibilityChange={setVisibility}
            allowComments={allowComments}
            onAllowCommentsChange={setAllowComments}
            allowReuse={allowReuse}
            onAllowReuseChange={setAllowReuse}
            hideLikeCount={hideLikeCount}
            onHideLikeCountChange={setHideLikeCount}
            replyPolicy={replyPolicy}
            onReplyPolicyChange={setReplyPolicy}
            commentsOffWindow={commentsOffWindow}
            onCommentsOffWindowChange={setCommentsOffWindow}
            category={category}
            onCategoryChange={setCategory}
            categories={categories}
            location={location}
            onLocationChange={setLocation}
            shareToReels={shareToReels}
            onShareToReelsChange={(nextChecked) => setPublishDestination(nextChecked ? 'reel' : 'home')}
            isPortraitVideo={isPortraitVideo}
            scheduledAt={scheduledAt}
            onScheduledAtChange={setScheduledAt}
            portfolio={portfolio}
            onPortfolioChange={setPortfolio}
            onSaveDraft={() => {
              if (checksum) saveUploadDraft(checksum, buildDraftPayload());
              setDraftToast('Draft saved');
              setShowSettingsSheet(false);
            }}
          />

          {/* 7) STICKY BOTTOM BAR: Back + Post / compact progress / Retry */}
          <footer
            className="upload-sticky-bar"
            data-testid="details-sticky-bar"
            style={keyboardInset > 0 ? { bottom: `${keyboardInset}px` } : undefined}
          >
            <div className="upload-sticky-bar__inner">
              {showCompactProgress ? (
                <StickyUploadBarProgress
                  subscribeProgress={chunkUpload.subscribeProgress}
                  initialProgressRef={chunkUpload.progressRef}
                  isCreating={photoUploading || isCreatingPost}
                  paused={chunkUpload.paused}
                  onCancel={() => {
                    chunkUpload.cancelUpload();
                    setPhotoUploading(false);
                  }}
                />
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

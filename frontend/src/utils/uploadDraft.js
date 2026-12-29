export const UPLOAD_DRAFT_PREFIX = 'drandee_draft:';
export const DEFAULT_UPLOAD_CATEGORIES = [
  'Tech',
  'AI',
  'Photography',
  'Music',
  'Comedy',
  'Education',
  'Gaming',
  'Travel',
  'Food',
  'Fitness',
];

export const DEFAULT_TAG_SUGGESTIONS = [
  'comedy',
  'music',
  'tech',
  'travel',
  'fitness',
  'photography',
  'gaming',
  'food',
];

function getDefaultStorage() {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage || null;
  } catch {
    return null;
  }
}

export function getDraftStorageKey(checksum) {
  return `${UPLOAD_DRAFT_PREFIX}${String(checksum || '').trim().toLowerCase()}`;
}

export function saveUploadDraft(
  checksum,
  draft,
  { now = Date.now(), storage = getDefaultStorage() } = {}
) {
  if (!storage || !checksum || !draft) return null;
  const key = getDraftStorageKey(checksum);
  const payload = {
    v: 1,
    checksum: String(checksum).trim().toLowerCase(),
    caption: String(draft.caption || ''),
    visibility: draft.visibility || 'public',
    selectedFrameIndex: Number.isInteger(draft.selectedFrameIndex)
      ? Math.max(0, draft.selectedFrameIndex)
      : 0,
    trimRange: {
      startSec: Number(draft.trimRange?.startSec ?? 0),
      endSec: Number(draft.trimRange?.endSec ?? 0),
    },
    coverText: String(draft.coverText || '').slice(0, 40),
    tags: Array.isArray(draft.tags) ? draft.tags : [],
    category: String(draft.category || ''),
    allowComments: draft.allowComments !== false,
    allowReuse: draft.allowReuse !== false,
    publishDestination: draft.publishDestination || null,
    updatedAt: new Date(now).toISOString(),
  };

  try {
    storage.setItem(key, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

export function loadUploadDraft(
  checksum,
  { maxAgeMs = 7 * 24 * 60 * 60 * 1000, now = Date.now(), storage = getDefaultStorage() } = {}
) {
  if (!storage || !checksum) return null;
  const key = getDraftStorageKey(checksum);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 1) {
      storage.removeItem(key);
      return null;
    }
    const updatedMs = parsed.updatedAt ? Date.parse(parsed.updatedAt) : NaN;
    if (Number.isFinite(updatedMs) && now - updatedMs > maxAgeMs) {
      storage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // ignore storage error
    }
    return null;
  }
}

export function removeUploadDraft(checksum, { storage = getDefaultStorage() } = {}) {
  if (!storage || !checksum) return;
  try {
    storage.removeItem(getDraftStorageKey(checksum));
  } catch {
    // ignore storage removal failure
  }
}

function seekVideoElement(video, sec) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 1200);
    video.addEventListener('seeked', done, { once: true });
    try {
      video.currentTime = sec;
    } catch {
      done();
    }
  });
}

/**
 * Extracts `frameCount` (6) preview frames along the timeline using a hidden <video> + <canvas>.
 * Falls back gracefully to [fallbackThumb] * frameCount in headless/JSDOM environments.
 */
export async function extractTimelineFrames(
  file,
  durationMs,
  { frameCount = 6, fallbackThumb = null } = {}
) {
  const buildFallbackFrames = () =>
    Array.from({ length: frameCount }, (_, idx) => ({
      index: idx,
      timeSec: Number((((durationMs || 0) / 1000) * ((idx + 0.5) / frameCount)).toFixed(1)),
      dataUrl: fallbackThumb || '',
    }));

  if (
    !file ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return buildFallbackFrames();
  }

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.width = '1px';
  video.style.height = '1px';

  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 640;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) {
    return buildFallbackFrames();
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener('loadedmetadata', done);
        video.removeEventListener('error', done);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, 2500);
      video.addEventListener('loadedmetadata', done, { once: true });
      video.addEventListener('error', done, { once: true });
      video.src = objectUrl;
    });

    const durSec =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : Math.max(1, (durationMs || 0) / 1000);
    const vw = video.videoWidth || 360;
    const vh = video.videoHeight || 640;
    if (!video.videoWidth || !video.videoHeight) {
      return buildFallbackFrames();
    }

    const fractions = [0.05, 0.22, 0.4, 0.58, 0.76, 0.92].slice(0, frameCount);
    const frames = [];
    for (let i = 0; i < fractions.length; i += 1) {
      const targetSec = Math.max(0, Math.min(durSec - 0.05, durSec * fractions[i]));
      await seekVideoElement(video, targetSec);
      ctx.fillStyle = '#080808';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const scale = Math.max(canvas.width / vw, canvas.height / vh);
      const drawW = vw * scale;
      const drawH = vh * scale;
      ctx.drawImage(video, (canvas.width - drawW) / 2, (canvas.height - drawH) / 2, drawW, drawH);
      let dataUrl = fallbackThumb || '';
      try {
        dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      } catch {
        dataUrl = fallbackThumb || '';
      }
      frames.push({
        index: i,
        timeSec: Number(targetSec.toFixed(1)),
        dataUrl,
      });
    }
    return frames;
  } finally {
    try {
      video.pause?.();
      video.removeAttribute('src');
      video.load?.();
    } catch {
      // ignore cleanup error
    }
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Draws optional coverText (max 40 chars) onto a base thumbnail frame via 2D canvas.
 */
export async function renderCoverWithText(frameDataUrl, coverText) {
  const cleanText = String(coverText || '').trim().slice(0, 40);
  if (!frameDataUrl || !cleanText || typeof document === 'undefined' || typeof Image === 'undefined') {
    return frameDataUrl || null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width || 720;
        canvas.height = img.height || 1280;
        const ctx = canvas.getContext?.('2d');
        if (!ctx) {
          resolve(frameDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const bannerHeight = Math.max(88, Math.round(canvas.height * 0.14));
        const bannerY = Math.round((canvas.height - bannerHeight) / 2);
        ctx.fillStyle = 'rgba(8, 8, 8, 0.74)';
        ctx.fillRect(0, bannerY, canvas.width, bannerHeight);

        const fontSize = Math.max(24, Math.round(canvas.width * 0.055));
        ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cleanText, canvas.width / 2, bannerY + bannerHeight / 2, canvas.width - 48);

        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        resolve(frameDataUrl);
      }
    };
    img.onerror = () => resolve(frameDataUrl);
    img.src = frameDataUrl;
  });
}

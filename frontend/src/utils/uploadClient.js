import { API_URL } from '../api';
import {
  loadUploadResume,
  removeUploadResume,
  saveUploadResume,
} from './uploadResume';

export const MAX_VIDEO_BYTES = 52428800; // 50 MB
export const MOBILE_DATA_WARN_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_VIDEO_DURATION_SEC = 90;
export const MAX_VIDEO_DURATION_MS = 90000;
export const SAMPLE_WINDOW_BYTES = 4 * 1024 * 1024; // 4 MB
export const DEFAULT_CHUNK_SIZE = 5242880; // 5 MB
export const CHUNK_RETRY_DELAYS_MS = [1000, 3000, 9000];
export const THUMB_TARGET_WIDTH = 720;
export const THUMB_TARGET_HEIGHT = 1280;
export const THUMB_MIN_LUMA = 12;
export const THUMB_JPEG_QUALITY = 0.8;

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/mov',
]);

export function createAbortError(message = 'Upload aborted') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(createAbortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function readBlobAsUint8Array(blob) {
  if (!blob) return new Uint8Array(0);
  if (typeof blob.arrayBuffer === 'function') {
    const ab = await blob.arrayBuffer();
    return new Uint8Array(ab);
  }
  if (typeof Response !== 'undefined') {
    const ab = await new Response(blob).arrayBuffer();
    return new Uint8Array(ab);
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result || 0));
      reader.onerror = () => reject(reader.error || new Error('Failed reading blob'));
      reader.readAsArrayBuffer(blob);
    });
  }
  throw new Error('Unable to read file slice');
}

function toLowerHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Pure JS SHA-256 fallback for environments where crypto.subtle is unavailable (e.g. insecure origin / JSDOM).
 */
function fallbackSha256Hex(inputBytes) {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const len = inputBytes.length;
  const totalBits = len * 8;
  const padLen = ((56 - ((len + 1) % 64)) + 64) % 64;
  const padded = new Uint8Array(len + 1 + padLen + 8);
  padded.set(inputBytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(totalBits / 0x100000000) >>> 0, false);
  view.setUint32(padded.length - 4, totalBits >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, H[i], false);
  }
  return toLowerHex(out);
}

/**
 * Sampled SHA-256 checksum: hashes first 4MB + last 4MB + byte size.
 * Never loads the whole file into memory. Returns lowercase hex.
 */
export async function computeSampledChecksum(file) {
  if (!file || typeof file.size !== 'number' || typeof file.slice !== 'function') {
    throw new Error('Valid File/Blob object is required for checksum');
  }

  const size = file.size;
  const headEnd = Math.min(SAMPLE_WINDOW_BYTES, size);
  const headBytes = await readBlobAsUint8Array(file.slice(0, headEnd));

  let tailBytes = new Uint8Array(0);
  if (size > SAMPLE_WINDOW_BYTES) {
    const tailStart = Math.max(headEnd, size - SAMPLE_WINDOW_BYTES);
    tailBytes = await readBlobAsUint8Array(file.slice(tailStart, size));
  }

  const sizeTag = new Uint8Array(8);
  const sizeView = new DataView(sizeTag.buffer);
  sizeView.setUint32(0, Math.floor(size / 0x100000000) >>> 0, false);
  sizeView.setUint32(4, size >>> 0, false);

  const combined = new Uint8Array(headBytes.length + tailBytes.length + sizeTag.length);
  combined.set(headBytes, 0);
  combined.set(tailBytes, headBytes.length);
  combined.set(sizeTag, headBytes.length + tailBytes.length);

  const cryptoApi = typeof window !== 'undefined' ? window.crypto : null;
  const subtle = cryptoApi?.subtle || null;
  if (subtle && typeof subtle.digest === 'function') {
    const digest = await subtle.digest('SHA-256', combined);
    return toLowerHex(digest);
  }

  return fallbackSha256Hex(combined);
}

/**
 * Validates file size, mime, optional duration, and emits mobile data warning (>25MB).
 */
export function validateVideoFile(file, durationMs = null, options = {}) {
  if (!file) {
    return { ok: false, code: 'NO_FILE', error: 'Please select a video file' };
  }

  if (file.size > MAX_VIDEO_BYTES) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      error: 'Video too large (max 50MB)',
    };
  }

  const cleanMime = String(file.type || '').split(';')[0].trim().toLowerCase();
  const hasAllowedExt = /\.(mp4|mov|webm)$/i.test(String(file.name || ''));
  if (cleanMime ? !ALLOWED_VIDEO_MIMES.has(cleanMime) : !hasAllowedExt) {
    return {
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      error: 'Unsupported video format. Please choose MP4, MOV, or WebM.',
    };
  }

  const skipDurationLimit = Boolean(options?.skipDurationLimit);
  if (
    !skipDurationLimit &&
    durationMs !== null &&
    durationMs !== undefined &&
    Number(durationMs) > MAX_VIDEO_DURATION_MS
  ) {
    return {
      ok: false,
      code: 'DURATION_TOO_LONG',
      error: 'Max 90 seconds',
    };
  }

  let warning = null;
  if (file.size > MOBILE_DATA_WARN_BYTES) {
    const mb = Math.max(26, Math.round(file.size / (1024 * 1024)));
    warning = `~${mb}MB on mobile data. Continue?`;
  }

  return { ok: true, warning };
}

function measureCanvasMeanLuma(ctx, width, height) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData?.data;
  if (!data || data.length === 0) return 255;

  let sum = 0;
  let samples = 0;
  // Stride across 16-pixel steps for minimal CPU load on 4GB laptops/mobile
  const step = 16 * 4;
  for (let i = 0; i < data.length; i += step) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    samples += 1;
  }
  return samples > 0 ? sum / samples : 255;
}

function drawContainedOrCoveredFrame(ctx, video, canvasW, canvasH) {
  const vw = video.videoWidth || canvasW;
  const vh = video.videoHeight || canvasH;
  ctx.fillStyle = '#080808';
  ctx.fillRect(0, 0, canvasW, canvasH);
  if (vw <= 0 || vh <= 0) return;

  const scale = Math.max(canvasW / vw, canvasH / vh);
  const drawW = vw * scale;
  const drawH = vh * scale;
  const dx = (canvasW - drawW) / 2;
  const dy = (canvasH - drawH) / 2;
  ctx.drawImage(video, dx, dy, drawW, drawH);
}

function seekVideoTo(video, targetSec) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 1500);
    video.addEventListener('seeked', done, { once: true });
    try {
      video.currentTime = targetSec;
    } catch {
      done();
    }
  });
}

/**
 * Extracts width, height, durationMs, and a 720x1280 JPEG thumbnail (quality 0.8) from a hidden <video>.
 * Seeks to 0.5s first; if mean luma < 12 (black frame), retries at 25% then 50% duration.
 */
export async function probeVideoAndExtractThumbnail(file) {
  if (
    !file ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return { durationMs: 0, width: null, height: null, thumbnailDataUrl: null };
  }

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.width = '1px';
  video.style.height = '1px';

  const objectUrl = URL.createObjectURL(file);

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onMeta);
        video.removeEventListener('error', onErr);
        clearTimeout(timer);
      };
      const onMeta = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onErr = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Unable to read video metadata'));
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      }, 4000);
      video.addEventListener('loadedmetadata', onMeta, { once: true });
      video.addEventListener('error', onErr, { once: true });
      video.src = objectUrl;
    });

    const width = Number(video.videoWidth) > 0 ? Math.round(video.videoWidth) : null;
    const height = Number(video.videoHeight) > 0 ? Math.round(video.videoHeight) : null;
    const durSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const durationMs = Math.round(durSec * 1000);

    if (durationMs > MAX_VIDEO_DURATION_MS) {
      const err = new Error('Max 90 seconds');
      err.code = 'DURATION_TOO_LONG';
      throw err;
    }

    let thumbnailDataUrl = null;
    const canvas = document.createElement('canvas');
    canvas.width = THUMB_TARGET_WIDTH;
    canvas.height = THUMB_TARGET_HEIGHT;
    const ctx = canvas.getContext?.('2d');

    if (ctx && width && height) {
      const seekPoints = durSec > 0
        ? [Math.min(0.5, durSec * 0.9), durSec * 0.25, durSec * 0.5]
        : [0.5];

      for (let i = 0; i < seekPoints.length; i += 1) {
        await seekVideoTo(video, seekPoints[i]);
        drawContainedOrCoveredFrame(ctx, video, THUMB_TARGET_WIDTH, THUMB_TARGET_HEIGHT);
        const luma = measureCanvasMeanLuma(ctx, THUMB_TARGET_WIDTH, THUMB_TARGET_HEIGHT);
        thumbnailDataUrl = canvas.toDataURL('image/jpeg', THUMB_JPEG_QUALITY);
        if (luma >= THUMB_MIN_LUMA) break;
      }
    }

    return { durationMs, width, height, thumbnailDataUrl };
  } finally {
    try {
      video.pause?.();
      video.removeAttribute('src');
      video.load?.();
    } catch {
      // ignore video cleanup errors
    }
    URL.revokeObjectURL(objectUrl);
  }
}

async function parseJsonSafe(res) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

function buildApiEndpoint(path, apiBase) {
  const base = apiBase !== undefined ? String(apiBase || '').replace(/\/+$/, '') : API_URL;
  return `${base}${path}`;
}

export async function initUpload(
  { fileName, sizeBytes, mimeType, checksum, chunksTotal },
  { fetchImpl = (...a) => window.fetch(...a), signal, apiBase } = {}
) {
  const res = await fetchImpl(buildApiEndpoint('/api/upload/init', apiBase), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, sizeBytes, mimeType, checksum, chunksTotal }),
    signal,
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || data.message || `Init upload failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    err.reason = data.reason;
    err.retryAfter = data.retryAfter;
    throw err;
  }
  return data;
}

export async function uploadChunk(
  publicId,
  index,
  blob,
  {
    fetchImpl = (...a) => window.fetch(...a),
    signal,
    apiBase,
    retryDelaysMs = CHUNK_RETRY_DELAYS_MS,
    sleepImpl = defaultSleep,
  } = {}
) {
  const url = buildApiEndpoint(`/api/upload/${encodeURIComponent(publicId)}/chunk?index=${index}`, apiBase);
  const maxRetries = Array.isArray(retryDelaysMs) ? retryDelaysMs.length : 0;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    try {
      const res = await fetchImpl(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: blob,
        signal,
      });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        return data;
      }

      const retryable = res.status >= 500 || res.status === 429 || res.status === 408;
      const err = new Error(data.error || data.message || `Chunk ${index} failed (${res.status})`);
      err.status = res.status;
      err.code = data.code;
      err.reason = data.reason;
      if (!retryable || attempt >= maxRetries) {
        throw err;
      }
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }
      if (attempt >= maxRetries || (err.status && err.status < 500 && err.status !== 429 && err.status !== 408)) {
        throw err;
      }
    }

    const delayMs = retryDelaysMs[attempt] ?? 1000;
    await sleepImpl(delayMs, signal);
  }

  throw new Error(`Chunk ${index} failed after retries`);
}

export function mapUploadErrorMessage(err) {
  const reason = String(err?.reason || '').toUpperCase();
  const code = String(err?.code || '').toUpperCase();
  const status = Number(err?.status || 0);

  if (reason === 'STORAGE_NOT_READY' || code === 'STORAGE_NOT_READY') {
    return 'Uploads are temporarily unavailable.';
  }
  if (reason === 'PERMISSION_DENIED' || code === 'PERMISSION_DENIED') {
    return 'Server storage permission error. Contact support.';
  }
  if (
    reason === 'PAYLOAD_TOO_LARGE' ||
    reason === 'FILE_TOO_LARGE' ||
    code === 'PAYLOAD_TOO_LARGE' ||
    code === 'FILE_TOO_LARGE' ||
    status === 413
  ) {
    return 'This video is too large (max 50MB).';
  }
  return err?.message || 'Upload failed';
}

export async function completeUpload(
  publicId,
  { durationMs, width, height, thumbnailDataUrl },
  { fetchImpl = (...a) => window.fetch(...a), signal, apiBase } = {}
) {
  const res = await fetchImpl(buildApiEndpoint(`/api/upload/${encodeURIComponent(publicId)}/complete`, apiBase), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ durationMs, width, height, thumbnailDataUrl }),
    signal,
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || data.message || `Complete upload failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    err.reason = data.reason;
    throw err;
  }
  return data;
}

export async function getStatus(
  publicId,
  { fetchImpl = (...a) => window.fetch(...a), signal, apiBase } = {}
) {
  const res = await fetchImpl(buildApiEndpoint(`/api/upload/${encodeURIComponent(publicId)}/status`, apiBase), {
    method: 'GET',
    signal,
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || data.message || `Get status failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export async function cancelUpload(
  publicId,
  { fetchImpl = (...a) => window.fetch(...a), signal, apiBase } = {}
) {
  const res = await fetchImpl(buildApiEndpoint(`/api/upload/${encodeURIComponent(publicId)}/cancel`, apiBase), {
    method: 'POST',
    signal,
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || data.message || `Cancel upload failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

/**
 * Runs a complete chunked upload with sampled checksum, resume verification against server /status,
 * chunk slicing (never full file in RAM), 3x retry backoff, monotonic progress/speed/ETA, and AbortSignal.
 */
export async function uploadVideoFileChunked({
  file,
  signal,
  fetchImpl = (...a) => window.fetch(...a),
  apiBase,
  storage,
  now = () => Date.now(),
  retryDelaysMs = CHUNK_RETRY_DELAYS_MS,
  sleepImpl = defaultSleep,
  probeFn = probeVideoAndExtractThumbnail,
  checksumFn = computeSampledChecksum,
  onStageChange,
  onProgress,
  onResumed,
  onSessionReady,
} = {}) {
  const initialValidation = validateVideoFile(file, null);
  if (!initialValidation.ok) {
    const err = new Error(initialValidation.error);
    err.code = initialValidation.code;
    throw err;
  }

  onStageChange?.('uploading');

  const meta = await probeFn(file);
  const metaValidation = validateVideoFile(file, meta?.durationMs ?? null);
  if (!metaValidation.ok) {
    const err = new Error(metaValidation.error);
    err.code = metaValidation.code;
    throw err;
  }

  const checksum = await checksumFn(file);
  const sizeBytes = Number(file.size || 0);
  const mimeType = String(file.type || 'video/mp4').split(';')[0].trim().toLowerCase() || 'video/mp4';
  let chunkSize = DEFAULT_CHUNK_SIZE;
  let chunksTotal = Math.max(1, Math.ceil(sizeBytes / chunkSize));

  let publicId = null;
  let startIndex = 0;
  let expiresAt = null;
  let resumedPercent = 0;

  const stored = loadUploadResume({
    checksum,
    sizeBytes,
    lastModified: file.lastModified ?? 0,
    now: now(),
    storage,
  });

  if (stored?.publicId) {
    try {
      const serverStatus = await getStatus(stored.publicId, { fetchImpl, signal, apiBase });
      if (serverStatus?.status === 'open') {
        publicId = stored.publicId;
        chunkSize = Number(stored.chunkSize || DEFAULT_CHUNK_SIZE);
        chunksTotal = Number(serverStatus.chunksTotal || stored.chunksTotal || chunksTotal);
        expiresAt = serverStatus.expiresAt || stored.expiresAt;
        // Always trust server chunksDone over local chunksDone
        startIndex = Math.max(0, Math.min(chunksTotal, Number(serverStatus.chunksDone || 0)));
        if (startIndex > 0 && chunksTotal > 0) {
          resumedPercent = Math.min(99, Math.round((startIndex / chunksTotal) * 100));
          onResumed?.(resumedPercent);
        }
      } else {
        removeUploadResume(checksum, { storage });
      }
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      removeUploadResume(checksum, { storage });
    }
  }

  if (!publicId) {
    const initResp = await initUpload(
      {
        fileName: file.name || 'video.mp4',
        sizeBytes,
        mimeType,
        checksum,
        chunksTotal,
      },
      { fetchImpl, signal, apiBase }
    );

    if (initResp.dedupe) {
      onProgress?.({ uploadedBytes: sizeBytes, totalBytes: sizeBytes, percent: 100, bytesPerSec: 0, etaSeconds: 0 });
      onStageChange?.('done');
      return initResp;
    }

    publicId = initResp.publicId;
    chunkSize = Number(initResp.chunkSize || DEFAULT_CHUNK_SIZE);
    chunksTotal = Number(initResp.chunksTotal || chunksTotal);
    expiresAt = initResp.expiresAt;
    startIndex = 0;

    saveUploadResume(
      {
        publicId,
        fileName: file.name || 'video.mp4',
        sizeBytes,
        lastModified: file.lastModified ?? 0,
        mimeType,
        checksum,
        chunkSize,
        chunksTotal,
        chunksDone: [],
        mediaId: null,
        expiresAt,
      },
      { now: now(), storage }
    );
  }

  onSessionReady?.({ publicId, checksum, chunksTotal, chunkSize, expiresAt });

  let maxUploadedBytes = Math.min(sizeBytes, startIndex * chunkSize);
  let maxPercent = chunksTotal > 0 ? Math.min(99, Math.round((maxUploadedBytes / sizeBytes) * 100)) : 0;
  if (sizeBytes === 0) maxPercent = 0;

  onProgress?.({
    uploadedBytes: maxUploadedBytes,
    totalBytes: sizeBytes,
    percent: maxPercent,
    bytesPerSec: 0,
    etaSeconds: null,
  });

  const startedTransferAt = now();
  let bytesSentThisRun = 0;
  const completedList = Array.from({ length: startIndex }, (_, idx) => idx);

  for (let index = startIndex; index < chunksTotal; index += 1) {
    if (signal?.aborted) {
      throw createAbortError();
    }

    const sliceStart = index * chunkSize;
    const sliceEnd = Math.min(sizeBytes, (index + 1) * chunkSize);
    const chunkBlob = file.slice(sliceStart, sliceEnd);

    const chunkResp = await uploadChunk(publicId, index, chunkBlob, {
      fetchImpl,
      signal,
      apiBase,
      retryDelaysMs,
      sleepImpl,
    });

    const sliceBytes = Math.max(0, sliceEnd - sliceStart);
    bytesSentThisRun += sliceBytes;
    const serverChunksDone = Number(chunkResp?.chunksDone ?? index + 1);
    const nextBytes = Math.min(sizeBytes, Math.max(sliceEnd, serverChunksDone * chunkSize));
    maxUploadedBytes = Math.max(maxUploadedBytes, nextBytes);

    const elapsedSec = Math.max(0.001, (now() - startedTransferAt) / 1000);
    const bytesPerSec = Math.round(bytesSentThisRun / elapsedSec);
    const remainingBytes = Math.max(0, sizeBytes - maxUploadedBytes);
    const etaSeconds = bytesPerSec > 0 ? Math.ceil(remainingBytes / bytesPerSec) : null;

    const rawPercent = sizeBytes > 0 ? Math.round((maxUploadedBytes / sizeBytes) * 100) : 100;
    maxPercent = Math.max(maxPercent, Math.min(99, rawPercent));

    if (!completedList.includes(index)) completedList.push(index);
    saveUploadResume(
      {
        publicId,
        fileName: file.name || 'video.mp4',
        sizeBytes,
        lastModified: file.lastModified ?? 0,
        mimeType,
        checksum,
        chunkSize,
        chunksTotal,
        chunksDone: completedList,
        mediaId: null,
        expiresAt,
      },
      { now: now(), storage }
    );

    onProgress?.({
      uploadedBytes: maxUploadedBytes,
      totalBytes: sizeBytes,
      percent: maxPercent,
      bytesPerSec,
      etaSeconds,
    });
  }

  onStageChange?.('processing');

  const completeResp = await completeUpload(
    publicId,
    {
      durationMs: meta?.durationMs ?? 0,
      width: meta?.width ?? null,
      height: meta?.height ?? null,
      thumbnailDataUrl: meta?.thumbnailDataUrl ?? null,
    },
    { fetchImpl, signal, apiBase }
  );

  removeUploadResume(checksum, { storage });
  onProgress?.({
    uploadedBytes: sizeBytes,
    totalBytes: sizeBytes,
    percent: 100,
    bytesPerSec: 0,
    etaSeconds: 0,
  });
  onStageChange?.('done');

  return completeResp;
}

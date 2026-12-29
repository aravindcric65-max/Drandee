'use strict';

const fs = require('fs');
const path = require('path');
const {
  DEFAULT_BUCKET,
  resolveStorageConfig,
  mapPutFailureReason,
  runRawHttpProbe,
  createSupabaseStorageAdapter,
  decodeThumbBuffer,
  validateSupabaseConfig,
  cleanEnvString,
  formatKeyPrefix,
  isValidServiceKey,
  runStartupStorageCheck,
  runStorageDoctor,
  decodeSupabaseKeyRole,
} = require('./storageSupabase');

const MIME_TO_EXT = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/mov': '.mov',
  'video/webm': '.webm',
};

function resolveVideoExt(mimeType, filePath) {
  const cleanMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : '';
  if (MIME_TO_EXT[cleanMime]) return MIME_TO_EXT[cleanMime];
  const ext = path.extname(String(filePath || '')).toLowerCase();
  return ext === '.mp4' || ext === '.mov' || ext === '.webm' ? ext : '.mp4';
}

function buildLocalPublicUrl(fileName, explicitBaseUrl) {
  const cleanName = path.basename(String(fileName || ''));
  const rel = `/media/${cleanName}`;
  const envBase = (explicitBaseUrl ?? process.env.PUBLIC_MEDIA_BASE_URL ?? '').trim().replace(/\/+$/, '');
  return envBase ? `${envBase}${rel}` : rel;
}

/**
 * Local disk storage adapter for development / offline testing (NODE_ENV !== 'production' only).
 */
function createLocalStorageAdapter(options = {}) {
  if (process.env.NODE_ENV === 'production' && !options.allowInTests) {
    throw new Error('Local storage adapter cannot be used in production');
  }

  const uploadDir = options.uploadDir || path.join(__dirname, '../uploads');
  const publicMediaBase = options.publicMediaBase;
  const fsModule = options.fsModule || fs;

  async function ensureDir() {
    await fsModule.promises.mkdir(uploadDir, { recursive: true });
  }

  async function putVideo(filePath, { mediaUuid, mimeType } = {}) {
    if (!filePath || !mediaUuid) {
      throw new Error('filePath and mediaUuid are required');
    }
    await ensureDir();
    const ext = resolveVideoExt(mimeType, filePath);
    const destName = `${mediaUuid}${ext}`;
    const destPath = path.join(uploadDir, destName);

    if (path.resolve(filePath) !== path.resolve(destPath)) {
      try {
        await fsModule.promises.rename(filePath, destPath);
      } catch (err) {
        if (err && err.code === 'EXDEV') {
          await fsModule.promises.copyFile(filePath, destPath);
          await fsModule.promises.unlink(filePath).catch(() => {});
        } else {
          throw err;
        }
      }
    }

    return {
      url: buildLocalPublicUrl(destName, publicMediaBase),
      key: destName,
    };
  }

  async function putThumb(bufferOrDataUrl, { mediaUuid } = {}) {
    if (!mediaUuid) {
      throw new Error('mediaUuid is required');
    }
    await ensureDir();
    const buf = decodeThumbBuffer(bufferOrDataUrl);
    const thumbFileName = `${mediaUuid}-thumb.jpg`;
    const thumbPath = path.join(uploadDir, thumbFileName);
    await fsModule.promises.writeFile(thumbPath, buf);

    return {
      url: buildLocalPublicUrl(thumbFileName, publicMediaBase),
      key: thumbFileName,
    };
  }

  async function deleteAsset(key) {
    if (!key || typeof key !== 'string') return;
    const targetPath = path.join(uploadDir, path.basename(key));
    await fsModule.promises.unlink(targetPath).catch(() => {});
  }

  async function assetExists(keyOrUrl) {
    if (!keyOrUrl || typeof keyOrUrl !== 'string') return false;
    const raw = keyOrUrl.trim();
    if (!raw) return false;
    const fileName = path.basename(raw.split('?')[0]);
    if (!fileName) return false;
    try {
      await fsModule.promises.access(path.join(uploadDir, fileName), fs.constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  async function runDiagnostics() {
    let canWrite = false;
    try {
      await ensureDir();
      await fsModule.promises.access(uploadDir, fs.constants.W_OK);
      canWrite = true;
    } catch {
      canWrite = false;
    }
    return {
      bucket: 'local-uploads',
      configured: true,
      keyRole: 'local',
      publicUrlSample: buildLocalPublicUrl('health/check.txt', publicMediaBase),
      canWrite,
      canRead: canWrite,
      publicUrlOk: canWrite,
      detectedReason: canWrite ? 'NONE' : 'PERMISSION_DENIED',
    };
  }

  return {
    provider: 'local',
    bucket: 'local-uploads',
    DEFAULT_BUCKET,
  resolveStorageConfig,
  mapPutFailureReason,
  runRawHttpProbe,
  putVideo,
    putThumb,
    deleteAsset,
    assetExists,
    runDiagnostics,
  };
}

function createStorageAdapter(options = {}) {
  const isProd = process.env.NODE_ENV === 'production';
  const requested = options.provider || process.env.STORAGE_PROVIDER;

  if (isProd) {
    return createSupabaseStorageAdapter(options);
  }

  if (requested === 'supabase') {
    return createSupabaseStorageAdapter(options);
  }

  return createLocalStorageAdapter(options);
}

/**
 * Validates required storage environment variables at startup in production.
 */
function assertStorageConfigured(env = process.env) {
  if (env.NODE_ENV === 'production') {
    validateSupabaseConfig(env);
  }
}

let cachedDefault = null;
let cachedSignature = null;

function getStoredStorage(options = {}) {
  if (Object.keys(options).length > 0 && (options.supabaseUrl || options.supabaseServiceRoleKey || options.client)) {
    try {
      return createSupabaseStorageAdapter(options);
    } catch {
      return null;
    }
  }

  const isProd = process.env.NODE_ENV === 'production';
  const requested = options.provider || process.env.STORAGE_PROVIDER;
  const usesSupabase = isProd || requested === 'supabase';

  if (usesSupabase) {
    const rawUrl = cleanEnvString(options.supabaseUrl ?? process.env.SUPABASE_URL);
    const rawKey = cleanEnvString(options.supabaseServiceRoleKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY);
    const rawBucket = cleanEnvString(options.bucket ?? process.env.SUPABASE_BUCKET) || DEFAULT_BUCKET;
    if (!rawUrl || !isValidServiceKey(rawKey)) {
      return null;
    }
    let resolvedOrigin = rawUrl;
    try {
      const resolved = resolveStorageConfig({
        supabaseUrl: rawUrl,
        supabaseServiceRoleKey: rawKey,
        bucket: rawBucket,
        logger: { warn: () => {} },
      });
      resolvedOrigin = resolved.origin;
    } catch {
      return null;
    }
    const sig = `${resolvedOrigin}|${rawKey}|${rawBucket}`;
    if (!cachedDefault || cachedSignature !== sig) {
      try {
        cachedDefault = createSupabaseStorageAdapter(options);
        cachedSignature = sig;
      } catch {
        return null;
      }
    }
    return cachedDefault;
  }

  const rawKey = cleanEnvString(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (rawKey && !isValidServiceKey(rawKey)) {
    return null;
  }

  if (!cachedDefault || cachedSignature !== 'local') {
    cachedDefault = createStorageAdapter(options);
    cachedSignature = 'local';
  }
  return cachedDefault;
}

function getStorage(options = {}) {
  if (Object.keys(options).length > 0) {
    return createStorageAdapter(options);
  }
  if (process.env.NODE_ENV === 'production') {
    assertStorageConfigured(process.env);
  }
  if (!cachedDefault) {
    cachedDefault = createStorageAdapter();
  }
  return cachedDefault;
}

function resetDefaultStorage() {
  cachedDefault = null;
  cachedSignature = null;
}

async function putVideo(filePath, meta) {
  return getStorage().putVideo(filePath, meta);
}

async function putThumb(bufferOrDataUrl, meta) {
  return getStorage().putThumb(bufferOrDataUrl, meta);
}

async function deleteAsset(key) {
  return getStorage().deleteAsset(key);
}

async function assetExists(keyOrUrl) {
  const s = getStorage();
  if (typeof s.assetExists === 'function') {
    return s.assetExists(keyOrUrl);
  }
  return false;
}

module.exports = {
  DEFAULT_BUCKET,
  resolveStorageConfig,
  mapPutFailureReason,
  runRawHttpProbe,
  putVideo,
  putThumb,
  deleteAsset,
  assetExists,
  getStorage,
  getStoredStorage,
  resetDefaultStorage,
  createStorageAdapter,
  createLocalStorageAdapter,
  createSupabaseStorageAdapter,
  assertStorageConfigured,
  runStartupStorageCheck,
  runStorageDoctor,
  decodeSupabaseKeyRole,
  isValidServiceKey,
  cleanEnvString,
  formatKeyPrefix,
};

'use strict';

const fs = require('fs');
const path = require('path');

const STREAM_FALLBACK_MAX_BUFFER_BYTES = 20 * 1024 * 1024; // 20 MB cap for Buffer fallback
const TUS_CHUNK_BYTES = 6 * 1024 * 1024; // 6 MB chunk for TUS resumable uploads (>20 MB fallback)
const DEFAULT_MAX_VIDEO_BYTES = 52428800; // 50 MB
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const THUMB_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i;

const MIME_TO_EXT = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/mov': 'mov',
  'video/webm': 'webm',
};

function sanitizeSegment(value, fallback = 'unknown') {
  const cleaned = String(value ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || fallback;
}

function normalizeMimeType(rawMime) {
  if (typeof rawMime !== 'string') return '';
  return rawMime.split(';')[0].trim().toLowerCase();
}

function resolveVideoExt(mimeType, filePath) {
  const cleanMime = normalizeMimeType(mimeType);
  if (MIME_TO_EXT[cleanMime]) return MIME_TO_EXT[cleanMime];
  const ext = path.extname(String(filePath || '')).toLowerCase().replace(/^\./, '');
  if (ext === 'mp4' || ext === 'mov' || ext === 'webm') return ext;
  return 'mp4';
}

function resolveMaxUploadBytes(env = process.env) {
  const raw = Number(env.UPLOAD_MAX_BYTES);
  if (Number.isFinite(raw) && raw > 0) {
    return Math.min(DEFAULT_MAX_VIDEO_BYTES, Math.floor(raw));
  }
  return DEFAULT_MAX_VIDEO_BYTES;
}

function sanitizeErrorMessage(rawMessage, secretKey) {
  let msg = String(rawMessage || 'Storage operation failed');
  if (secretKey && typeof secretKey === 'string') {
    msg = msg.split(secretKey).join('[REDACTED]');
  }
  return msg;
}

const DEFAULT_BUCKET = 'drandee_media';

function cleanEnvString(rawValue) {
  let s = String(rawValue ?? '').replace(/[\r\n]+/g, '').trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function resolveStorageConfig(envOrOptions = {}) {
  const rawUrlInput =
    envOrOptions.supabaseUrl ?? envOrOptions.SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';
  const strippedUrl = cleanEnvString(rawUrlInput);
  const rawBucketInput =
    envOrOptions.bucket ?? envOrOptions.SUPABASE_BUCKET ?? process.env.SUPABASE_BUCKET ?? '';
  const bucket = cleanEnvString(rawBucketInput) || DEFAULT_BUCKET;
  const rawKeyInput =
    envOrOptions.supabaseServiceRoleKey ??
    envOrOptions.supabaseSecretKey ??
    envOrOptions.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    '';
  const cleanedKey = cleanEnvString(rawKeyInput);

  if (!strippedUrl) {
    const err = new Error('Missing SUPABASE_URL');
    err.reason = 'INVALID_URL';
    throw err;
  }

  let parsed;
  try {
    parsed = new URL(strippedUrl);
  } catch {
    const err = new Error('Invalid SUPABASE_URL');
    err.reason = 'INVALID_URL';
    throw err;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const err = new Error('Invalid SUPABASE_URL protocol');
    err.reason = 'INVALID_URL';
    throw err;
  }

  const urlPath = parsed.pathname.replace(/\/+$/, '');
  const origin = parsed.origin;
  const logger = envOrOptions.logger || console;
  const warnFn =
    typeof logger.warn === 'function'
      ? (...args) => logger.warn(...args)
      : typeof logger.log === 'function'
      ? (...args) => logger.log(...args)
      : (...args) => console.warn(...args);

  if (urlPath && urlPath !== '' && urlPath !== '/') {
    warnFn(`⚠️ SUPABASE_URL has a path '${urlPath}'.`);
    warnFn('   Use only https://<ref>.supabase.co');
  }

  return {
    origin,
    urlPath,
    bucket,
    key: cleanedKey,
  };
}

function formatKeyPrefix(rawKey) {
  const clean = cleanEnvString(rawKey);
  if (!clean) return '(empty)';
  return `${clean.slice(0, 10)}…`;
}

function decodeSupabaseKeyRole(rawKey) {
  const key = cleanEnvString(rawKey);
  if (!key) return 'unknown';
  if (key.startsWith('sb_secret_')) return 'service_role';
  if (key.startsWith('sb_publishable_')) return 'anon';
  if (key.startsWith('eyJ')) {
    const parts = key.split('.');
    if (parts.length !== 3 || !parts[1]) return 'unknown';
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
      const payload = JSON.parse(Buffer.from(b64 + pad, 'base64').toString('utf8'));
      return (payload && payload.role) || 'unknown';
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

function isValidServiceKey(rawKey) {
  const key = cleanEnvString(rawKey);
  if (!key) return false;
  if (key.startsWith('sb_secret_')) return true;
  if (key.startsWith('eyJ')) {
    return decodeSupabaseKeyRole(key) === 'service_role';
  }
  return false;
}

function classifyStorageReason(errLike, statusCode) {
  const msg = String(errLike?.message || errLike?.error || '');
  const code = Number(statusCode ?? errLike?.statusCode ?? errLike?.status);

  if (/wrong key|service_role/i.test(msg)) {
    return 'WRONG_KEY_ROLE';
  }
  if (/bucket.*private|private.*bucket/i.test(msg)) {
    return 'BUCKET_PRIVATE';
  }
  if (
    code === 403 ||
    code === 401 ||
    /permission|forbidden|unauthorized|not authorized|row-level security|rls|jwt/i.test(msg)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (code === 404 || /bucket.*not found|not found/i.test(msg)) {
    return 'BUCKET_NOT_FOUND';
  }
  if (code === 413 || /too large|payload|entity/i.test(msg)) {
    return 'FILE_TOO_LARGE';
  }
  if (code === 409 || /already exists|duplicate/i.test(msg)) {
    return 'ALREADY_EXISTS';
  }
  if (code === 429 || /rate|too many/i.test(msg)) {
    return 'RATE_LIMITED';
  }
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|network/i.test(msg)) {
    return 'NETWORK';
  }
  if (Number.isFinite(code) && code > 0) {
    return `HTTP_${code}`;
  }
  return 'STORAGE_ERROR';
}

function toStorageError(errLike, fallbackMessage, secretKey) {
  if (errLike instanceof Error && errLike.reason && (errLike.statusCode != null || errLike.status != null)) {
    return errLike;
  }
  const rawStatus = errLike?.statusCode ?? errLike?.status ?? null;
  const parsedStatus = rawStatus !== null && rawStatus !== undefined && rawStatus !== '' ? Number(rawStatus) : null;
  const statusCode = Number.isFinite(parsedStatus) ? parsedStatus : null;
  const message = sanitizeErrorMessage(errLike?.message || errLike?.error || fallbackMessage, secretKey);
  const err = new Error(message);
  err.statusCode = statusCode;
  err.status = statusCode;
  err.reason = errLike?.reason || classifyStorageReason(errLike, statusCode);
  return err;
}

function decodeThumbBuffer(bufferOrDataUrl) {
  if (Buffer.isBuffer(bufferOrDataUrl)) {
    if (bufferOrDataUrl.length === 0 || bufferOrDataUrl.length > MAX_THUMBNAIL_BYTES) {
      throw new Error('Thumbnail buffer is empty or exceeds 2MB limit');
    }
    return bufferOrDataUrl;
  }

  if (bufferOrDataUrl instanceof Uint8Array) {
    const buf = Buffer.from(bufferOrDataUrl);
    if (buf.length === 0 || buf.length > MAX_THUMBNAIL_BYTES) {
      throw new Error('Thumbnail buffer is empty or exceeds 2MB limit');
    }
    return buf;
  }

  if (typeof bufferOrDataUrl === 'string') {
    const match = THUMB_DATA_URL_RE.exec(bufferOrDataUrl.trim());
    if (!match) {
      throw new Error('Invalid thumbnail data URL');
    }
    const b64 = match[2].replace(/\s+/g, '');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length === 0 || buf.length > MAX_THUMBNAIL_BYTES) {
      throw new Error('Thumbnail exceeds 2MB limit');
    }
    return buf;
  }

  throw new Error('Thumbnail must be a Buffer or image data URL');
}

function validateSupabaseConfig(env = process.env) {
  const rawUrl = cleanEnvString(env.SUPABASE_URL);
  const supabaseServiceRoleKey = cleanEnvString(env.SUPABASE_SERVICE_ROLE_KEY);
  const bucket = cleanEnvString(env.SUPABASE_BUCKET) || DEFAULT_BUCKET;

  const missing = [];
  if (!rawUrl) missing.push('SUPABASE_URL');
  if (!supabaseServiceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

  if (missing.length > 0) {
    const err = new Error(
      `Missing required Supabase Storage environment variables: ${missing.join(', ')}`
    );
    err.reason = 'STORAGE_NOT_READY';
    throw err;
  }

  const resolved = resolveStorageConfig({
    SUPABASE_URL: rawUrl,
    SUPABASE_SERVICE_ROLE_KEY: supabaseServiceRoleKey,
    SUPABASE_BUCKET: bucket,
    logger: env.logger,
  });

  const keyRole = decodeSupabaseKeyRole(resolved.key);
  if (!isValidServiceKey(resolved.key)) {
    const err = new Error(`⚠️ Supabase key role is ${keyRole}. Storage is disabled.`);
    err.reason = keyRole === 'anon' ? 'WRONG_KEY_ROLE' : 'STORAGE_NOT_READY';
    throw err;
  }

  return {
    supabaseUrl: resolved.origin,
    origin: resolved.origin,
    urlPath: resolved.urlPath,
    supabaseServiceRoleKey: resolved.key,
    supabaseSecretKey: resolved.key,
    keyRole,
    bucket: resolved.bucket,
  };
}

/**
 * Identifies transport/SDK errors caused specifically by streaming request bodies
 * being unsupported in the current fetch/SDK runtime (distinct from HTTP/API errors).
 */
function isStreamUnsupportedError(err) {
  if (!err || typeof err !== 'object') return false;
  if (typeof err.status === 'number' || typeof err.statusCode === 'number') return false;
  const msg = String(err.message || '');
  return (
    /duplex/i.test(msg) ||
    /ReadableStream/i.test(msg) ||
    /stream.*not supported/i.test(msg) ||
    /RequestInit:.*body/i.test(msg) ||
    /Failed to execute 'fetch'.*body/i.test(msg)
  );
}

/**
 * TUS resumable upload fallback for files > 20MB when streaming directly via
 * supabase-js upload() fails due to runtime stream incompatibility.
 * Reads the file in 6MB chunks via file descriptor so RAM stays flat.
 */
async function uploadLargeFileViaTus({
  filePath,
  sizeBytes,
  bucket,
  key,
  contentType,
  supabaseUrl,
  supabaseSecretKey,
  fetchImpl,
  fsModule,
}) {
  const tusEndpoint = `${supabaseUrl}/storage/v1/upload/resumable`;
  const encodeMeta = (obj) =>
    Object.entries(obj)
      .map(([k, v]) => `${k} ${Buffer.from(String(v), 'utf8').toString('base64')}`)
      .join(',');

  const createRes = await fetchImpl(tusEndpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${supabaseSecretKey}`,
      apikey: supabaseSecretKey,
      'Tus-Resumable': '1.0.0',
      'Upload-Length': String(sizeBytes),
      'Upload-Metadata': encodeMeta({
        bucketName: bucket,
        objectName: key,
        contentType,
        cacheControl: '31536000',
      }),
    },
  });

  if (!createRes.ok) {
    throw toStorageError(
      { message: `Supabase TUS session creation failed (${createRes.status})`, statusCode: createRes.status },
      'Supabase TUS session creation failed',
      supabaseSecretKey
    );
  }

  const locationHeader = createRes.headers.get('location') || '';
  const uploadUrl = locationHeader.startsWith('http')
    ? locationHeader
    : `${supabaseUrl}${locationHeader.startsWith('/') ? '' : '/'}${locationHeader}`;

  const handle = await fsModule.promises.open(filePath, 'r');
  let offset = 0;
  const chunkBuf = Buffer.allocUnsafe(Math.min(TUS_CHUNK_BYTES, Math.max(1, sizeBytes)));

  try {
    while (offset < sizeBytes) {
      const toRead = Math.min(chunkBuf.length, sizeBytes - offset);
      const { bytesRead } = await handle.read(chunkBuf, 0, toRead, offset);
      if (bytesRead <= 0) break;

      const slice = bytesRead === chunkBuf.length ? chunkBuf : chunkBuf.subarray(0, bytesRead);
      const patchRes = await fetchImpl(uploadUrl, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${supabaseSecretKey}`,
          apikey: supabaseSecretKey,
          'Tus-Resumable': '1.0.0',
          'Upload-Offset': String(offset),
          'Content-Type': 'application/offset+octet-stream',
        },
        body: slice,
      });

      if (!patchRes.ok) {
        throw toStorageError(
          { message: `Supabase TUS chunk upload failed (${patchRes.status})`, statusCode: patchRes.status },
          'Supabase TUS chunk upload failed',
          supabaseSecretKey
        );
      }

      offset += bytesRead;
    }
  } finally {
    await handle.close().catch(() => {});
  }
}

async function runSupabaseDiagnostics({
  client,
  bucket = 'drandee-media',
  fetchImpl = global.fetch,
  secretKey = '',
  keyRole: providedKeyRole = null,
} = {}) {
  const sampleKey = 'health/check.txt';
  const keyRole = providedKeyRole || decodeSupabaseKeyRole(secretKey);
  const configured = Boolean(client && (keyRole === 'service_role' || isValidServiceKey(secretKey)));
  let publicUrlSample = null;
  let canWrite = false;
  let canRead = false;
  let listOk = false;
  let listError = null;
  let listStatus = null;
  let writeError = null;
  let writeStatus = null;
  let publicHttpStatus = null;
  let networkFailed = false;

  if (!configured) {
    return {
      bucket,
      configured: false,
      keyRole,
      canWrite: false,
      canRead: false,
      publicUrlOk: false,
      detectedReason: keyRole === 'anon' ? 'WRONG_KEY_ROLE' : 'STORAGE_NOT_READY',
      publicUrlSample: null,
      listOk: false,
      listError: 'Supabase service_role/secret key missing or invalid',
      writeError: 'Supabase service_role/secret key missing or invalid',
      publicHttpStatus: null,
    };
  }

  try {
    const pub = client.storage.from(bucket).getPublicUrl(sampleKey);
    publicUrlSample = pub?.data?.publicUrl || null;
  } catch {
    publicUrlSample = null;
  }

  try {
    const listRes = await client.storage.from(bucket).list('', { limit: 1 });
    if (listRes?.error) {
      listStatus = Number(listRes.error.statusCode ?? listRes.error.status ?? 0) || null;
      listError = sanitizeErrorMessage(listRes.error.message || 'List failed', secretKey);
    } else {
      listOk = true;
    }
  } catch (err) {
    listStatus = Number(err?.statusCode ?? err?.status ?? 0) || null;
    listError = sanitizeErrorMessage(err?.message || 'List failed', secretKey);
    if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|network/i.test(listError)) {
      networkFailed = true;
    }
  }

  try {
    const healthBlob = Buffer.alloc(1024, '0');
    const upRes = await client.storage.from(bucket).upload(sampleKey, healthBlob, {
      contentType: 'text/plain',
      upsert: true,
      cacheControl: '60',
    });
    if (upRes?.error) {
      writeStatus = Number(upRes.error.statusCode ?? upRes.error.status ?? 0) || null;
      writeError = sanitizeErrorMessage(upRes.error.message || 'Write failed', secretKey);
    } else {
      canWrite = true;
    }
  } catch (err) {
    writeStatus = Number(err?.statusCode ?? err?.status ?? 0) || null;
    writeError = sanitizeErrorMessage(err?.message || 'Write failed', secretKey);
    if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|network/i.test(writeError)) {
      networkFailed = true;
    }
  }

  if (publicUrlSample && typeof fetchImpl === 'function') {
    try {
      const getRes = await fetchImpl(publicUrlSample, { method: 'GET' });
      publicHttpStatus = Number(getRes?.status || 0);
      canRead = publicHttpStatus === 200;
    } catch {
      canRead = false;
      networkFailed = true;
    }
  }

  let detectedReason = 'NONE';
  const combinedErr = `${listError || ''} ${writeError || ''}`;
  if (
    writeStatus === 404 ||
    listStatus === 404 ||
    /bucket.*not found/i.test(combinedErr)
  ) {
    detectedReason = 'BUCKET_NOT_FOUND';
  } else if (
    writeStatus === 401 ||
    writeStatus === 403 ||
    listStatus === 401 ||
    listStatus === 403 ||
    /permission|forbidden|unauthorized|rls|row-level security|jwt/i.test(combinedErr)
  ) {
    detectedReason = 'PERMISSION_DENIED';
  } else if (networkFailed && !canWrite) {
    detectedReason = 'NETWORK';
  } else if (canWrite && !canRead) {
    detectedReason = 'BUCKET_PRIVATE';
  } else if (!canWrite || !listOk) {
    detectedReason = writeError && /not found/i.test(writeError)
      ? 'BUCKET_NOT_FOUND'
      : writeError
      ? 'PERMISSION_DENIED'
      : 'NETWORK';
  } else if (!canRead) {
    detectedReason = 'BUCKET_PRIVATE';
  }

  return {
    bucket,
    configured,
    keyRole,
    publicUrlSample,
    canWrite,
    canRead,
    publicUrlOk: canRead,
    detectedReason,
    listOk,
    listError,
    writeError,
    publicHttpStatus,
  };
}

function createSupabaseStorageAdapter(options = {}) {
  const fsModule = options.fsModule || fs;
  const fetchImpl = options.fetchImpl || global.fetch;

  const providedKey = options.supabaseServiceRoleKey ?? options.supabaseSecretKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
const resolvedForAdapter = options.client
  ? {
      supabaseUrl: cleanEnvString(options.supabaseUrl || process.env.SUPABASE_URL).replace(/\/+$/, ''),
      urlPath: '',
      supabaseServiceRoleKey: cleanEnvString(providedKey),
      keyRole: decodeSupabaseKeyRole(providedKey),
      bucket: cleanEnvString(options.bucket || process.env.SUPABASE_BUCKET) || DEFAULT_BUCKET,
    }
  : validateSupabaseConfig({
      SUPABASE_URL: options.supabaseUrl ?? process.env.SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: providedKey,
      SUPABASE_BUCKET: options.bucket ?? process.env.SUPABASE_BUCKET ?? DEFAULT_BUCKET,
    });

const bucket = resolvedForAdapter.bucket;
const supabaseUrl = resolvedForAdapter.supabaseUrl;
const supabaseSecretKey = resolvedForAdapter.supabaseServiceRoleKey;
const keyRole = resolvedForAdapter.keyRole;

let client = options.client || null;
if (!client) {
  const createClientFn = options.createClientFn || require('@supabase/supabase-js').createClient;
  client = createClientFn(supabaseUrl, supabaseSecretKey, {
    auth: { persistSession: false },
  });
}

  function resolvePublicUrl(objectKey) {
    const pub = client.storage.from(bucket).getPublicUrl(objectKey);
    const url = pub?.data?.publicUrl;
    if (!url || typeof url !== 'string') {
      throw toStorageError({ message: 'Supabase Storage failed to generate public URL', statusCode: 500 }, 'Public URL generation failed', supabaseSecretKey);
    }
    return url;
  }

  async function putVideo(filePath, { userId, mediaUuid, mimeType } = {}) {
    if (!filePath || typeof filePath !== 'string') {
      throw toStorageError({ message: 'filePath is required for putVideo', reason: 'INVALID_INPUT' }, 'filePath is required', supabaseSecretKey);
    }
    if (!mediaUuid) {
      throw toStorageError({ message: 'mediaUuid is required for putVideo', reason: 'INVALID_INPUT' }, 'mediaUuid is required', supabaseSecretKey);
    }

    const cleanMime = normalizeMimeType(mimeType);
    if (!cleanMime.startsWith('video/')) {
      throw toStorageError(
        { message: `Unsupported mimeType "${cleanMime || 'empty'}": must start with video/`, statusCode: 415, reason: 'UNSUPPORTED_MEDIA_TYPE' },
        'Unsupported video mimeType',
        supabaseSecretKey
      );
    }

    const maxBytes = resolveMaxUploadBytes();
    const fileStat = await fsModule.promises.stat(filePath);
    const fileBytes = Number(fileStat.size || 0);
    if (fileBytes > maxBytes) {
      throw toStorageError(
        { message: `Video size ${fileBytes} exceeds max ${maxBytes} bytes`, statusCode: 413, reason: 'FILE_TOO_LARGE' },
        'Video exceeds 50MB limit',
        supabaseSecretKey
      );
    }

    const ext = resolveVideoExt(cleanMime, filePath);
    const safeUser = sanitizeSegment(userId, 'user');
    const key = `videos/${safeUser}/${mediaUuid}.${ext}`;

    const stream = fsModule.createReadStream(filePath);
    let uploadData = null;

    try {
      const result = await client.storage.from(bucket).upload(key, stream, {
        contentType: cleanMime,
        upsert: false,
        cacheControl: '31536000',
        duplex: 'half',
      });

      if (result?.error) {
        if (isStreamUnsupportedError(result.error)) {
          throw result.error;
        }
        throw toStorageError(result.error, 'Supabase video upload failed', supabaseSecretKey);
      }
      uploadData = result?.data || { path: key };
    } catch (err) {
      if (!isStreamUnsupportedError(err)) {
        throw toStorageError(err, 'Supabase video upload failed', supabaseSecretKey);
      }

      // Stream fallback: Buffer ONLY for <= 20MB; TUS resumable stream for > 20MB
      if (fileBytes <= STREAM_FALLBACK_MAX_BUFFER_BYTES) {
        const buffer = await fsModule.promises.readFile(filePath);
        const fallbackRes = await client.storage.from(bucket).upload(key, buffer, {
          contentType: cleanMime,
          upsert: false,
          cacheControl: '31536000',
        });
        if (fallbackRes?.error) {
          throw toStorageError(fallbackRes.error, 'Supabase fallback video upload failed', supabaseSecretKey);
        }
        uploadData = fallbackRes?.data || { path: key };
      } else {
        if (typeof fetchImpl !== 'function') {
          throw toStorageError({ message: 'TUS resumable fallback requires global fetch', statusCode: 500 }, 'TUS fetch unavailable', supabaseSecretKey);
        }
        await uploadLargeFileViaTus({
          filePath,
          sizeBytes: fileBytes,
          bucket,
          key,
          contentType: cleanMime,
          supabaseUrl,
          supabaseSecretKey,
          fetchImpl,
          fsModule,
        });
        uploadData = { path: key };
      }
    } finally {
      if (typeof stream.destroy === 'function') {
        stream.destroy();
      }
    }

    const storedKey = uploadData?.path || key;
    return {
      url: resolvePublicUrl(storedKey),
      key: storedKey,
    };
  }

  async function putThumb(bufferOrDataUrl, { userId, mediaUuid } = {}) {
    if (!mediaUuid) {
      throw toStorageError({ message: 'mediaUuid is required for putThumb', reason: 'INVALID_INPUT' }, 'mediaUuid is required', supabaseSecretKey);
    }
    const buf = decodeThumbBuffer(bufferOrDataUrl);
    const safeUser = sanitizeSegment(userId, 'user');
    const key = `thumbs/${safeUser}/${mediaUuid}.jpg`;

    const result = await client.storage.from(bucket).upload(key, buf, {
      contentType: 'image/jpeg',
      upsert: false,
      cacheControl: '31536000',
    });

    if (result?.error) {
      throw toStorageError(result.error, 'Supabase thumbnail upload failed', supabaseSecretKey);
    }

    const storedKey = result?.data?.path || key;
    return {
      url: resolvePublicUrl(storedKey),
      key: storedKey,
    };
  }

  async function deleteAsset(key) {
    if (!key || typeof key !== 'string') return;
    const result = await client.storage.from(bucket).remove([key]);
    if (result?.error) {
      throw toStorageError(result.error, 'Supabase deleteAsset failed', supabaseSecretKey);
    }
  }

  async function assetExists(keyOrUrl) {
    if (!keyOrUrl || typeof keyOrUrl !== 'string') return false;
    const raw = keyOrUrl.trim();
    if (!raw) return false;
    if (/^https?:\/\//i.test(raw)) {
      if (typeof fetchImpl === 'function') {
        try {
          const res = await fetchImpl(raw, { method: 'HEAD' });
          if (res && (res.ok || res.status === 200)) return true;
        } catch {
          // fall back to storage list check if key can be parsed
        }
      }
      const marker = `/storage/v1/object/public/${bucket}/`;
      const idx = raw.indexOf(marker);
      if (idx === -1) return false;
      const keyPart = raw.slice(idx + marker.length).split('?')[0];
      return assetExists(keyPart);
    }
    const cleanKey = raw.replace(/^\/+/, '');
    const slashIdx = cleanKey.lastIndexOf('/');
    const folder = slashIdx === -1 ? '' : cleanKey.slice(0, slashIdx);
    const filename = slashIdx === -1 ? cleanKey : cleanKey.slice(slashIdx + 1);
    try {
      const listRes = await client.storage.from(bucket).list(folder, { limit: 10, search: filename });
      if (listRes?.error) return false;
      return Array.isArray(listRes?.data) && listRes.data.some((item) => item?.name === filename);
    } catch {
      return false;
    }
  }

  async function runDiagnostics() {
    return runSupabaseDiagnostics({
      client,
      bucket,
      fetchImpl,
      secretKey: supabaseSecretKey,
      keyRole,
    });
  }

  return {
    provider: 'supabase',
    bucket,
    putVideo,
    putThumb,
    deleteAsset,
    assetExists,
    exists: assetExists,
    getPublicUrl: resolvePublicUrl,
    getSignedUrl: async (objectKey, opts = {}) => signStorageObject({ objectKey, bucket, ...opts }),
    runDiagnostics,
  };
}

const FIX_HINTS = {
  INVALID_URL: 'Fix hint: Set SUPABASE_URL to only https://<project-ref>.supabase.co (no path or quotes).',
  BAD_URL_OR_BUCKET: 'Fix hint: Verify SUPABASE_URL is the project API URL (not DB/pooler) and key/bucket belong to the same project.',
  ENDPOINT_NOT_FOUND: 'Fix hint: Remove any extra path from SUPABASE_URL so it is https://<project-ref>.supabase.co.',
  WRONG_KEY_ROLE: 'Fix hint: Paste the service_role or sb_secret_ key in SUPABASE_SERVICE_ROLE_KEY on Render.',
  STORAGE_NOT_READY: 'Fix hint: Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (sb_secret_... or service_role JWT) on Render.',
  BUCKET_NOT_FOUND: 'Fix hint: Create public bucket in Supabase Dashboard -> Storage matching SUPABASE_BUCKET.',
  BUCKET_PRIVATE: 'Fix hint: Mark the Supabase Storage bucket as Public in Storage -> Bucket settings.',
  PERMISSION_DENIED: 'Fix hint: Verify SUPABASE_SERVICE_ROLE_KEY and Supabase Storage policies.',
  NETWORK: 'Fix hint: Check SUPABASE_URL DNS and outbound network connectivity from the server.',
};

function mapPutFailureReason(status, bodyText = '') {
  const code = Number(status || 0);
  const body = String(bodyText || '');

  if (code === 400) {
    if (/invalid\s*path/i.test(body)) return 'BAD_URL_OR_BUCKET';
    if (/bucket\s*not\s*found/i.test(body)) return 'BUCKET_NOT_FOUND';
    return 'BAD_URL_OR_BUCKET';
  }
  if (code === 401 || code === 403) {
    return 'PERMISSION_DENIED';
  }
  if (code === 404) {
    if (/bucket\s*not\s*found/i.test(body)) return 'BUCKET_NOT_FOUND';
    return 'ENDPOINT_NOT_FOUND';
  }
  if (/bucket\s*not\s*found/i.test(body)) return 'BUCKET_NOT_FOUND';
  if (/invalid\s*path/i.test(body)) return 'BAD_URL_OR_BUCKET';
  if (/permission|forbidden|unauthorized|rls|row-level security|jwt/i.test(body)) {
    return 'PERMISSION_DENIED';
  }
  return 'STORAGE_UPLOAD_FAILED';
}

async function runRawHttpProbe({
  baseUrl,
  origin,
  bucket,
  key,
  fetchImpl = global.fetch,
  logger = console,
} = {}) {
  const errFn =
    typeof logger?.error === 'function'
      ? (...args) => logger.error(...args)
      : (...args) => console.error(...args);
  const targetBase = cleanEnvString(baseUrl || origin).replace(/\/+$/, '');
  const putUrl = `${targetBase}/storage/v1/object/${bucket}/health/check.txt`;
  const getUrl = `${targetBase}/storage/v1/object/public/${bucket}/health/check.txt`;

  let putStatus = null;
  let getStatus = null;
  let putBodySnippet = '';
  let getBodySnippet = '';
  let writeError = null;
  let networkFailed = false;

  if (typeof fetchImpl !== 'function') {
    return {
      putStatus: null,
      getStatus: null,
      putOk: false,
      getOk: false,
      putBodySnippet: '',
      getBodySnippet: '',
      writeError: 'fetch is unavailable',
      detectedReason: 'NETWORK',
      publicUrlSample: getUrl,
    };
  }

  try {
    const putRes = await fetchImpl(putUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'text/plain',
        'x-upsert': 'true',
      },
      body: 'ok',
    });
    putStatus = Number(putRes?.status || 0);
    const rawPutBody = typeof putRes?.text === 'function' ? await putRes.text().catch(() => '') : '';
    putBodySnippet = sanitizeErrorMessage(rawPutBody, key).replace(/\s+/g, ' ').trim().slice(0, 200);
    if (putStatus >= 400 && putStatus < 500 && putBodySnippet) {
      errFn(`[storage] raw PUT ${putStatus} response: ${putBodySnippet}`);
    }
    if (putStatus < 200 || putStatus >= 300) {
      writeError = putBodySnippet || `HTTP ${putStatus}`;
    }
  } catch (err) {
    putStatus = 0;
    networkFailed = true;
    writeError = sanitizeErrorMessage(err?.message || 'Raw PUT failed', key);
  }

  try {
    const getRes = await fetchImpl(getUrl, { method: 'GET' });
    getStatus = Number(getRes?.status || 0);
    const rawGetBody = typeof getRes?.text === 'function' ? await getRes.text().catch(() => '') : '';
    getBodySnippet = sanitizeErrorMessage(rawGetBody, key).replace(/\s+/g, ' ').trim().slice(0, 200);
    if (getStatus >= 400 && getStatus < 500 && getBodySnippet) {
      errFn(`[storage] raw GET ${getStatus} response: ${getBodySnippet}`);
    }
  } catch {
    getStatus = 0;
    networkFailed = true;
  }

  const putOk = putStatus >= 200 && putStatus < 300;
  const getOk = getStatus >= 200 && getStatus < 300;

  let detectedReason = 'NONE';
  if (networkFailed && !putStatus) {
    detectedReason = 'NETWORK';
  } else if (!putOk) {
    detectedReason = mapPutFailureReason(putStatus, putBodySnippet);
  } else if (!getOk) {
    detectedReason = 'BUCKET_PRIVATE';
  }

  return {
    putStatus,
    getStatus,
    putOk,
    getOk,
    putBodySnippet,
    getBodySnippet,
    writeError,
    detectedReason,
    publicUrlSample: getUrl,
  };
}

function formatDoctorStatus(status, bodySnippet = '') {
  if (status === null || status === undefined) return 'none';
  if (status === 0) return 'network_error';
  if (status >= 400 && bodySnippet) return `${status} ${bodySnippet}`;
  return String(status);
}

function formatDoctorBox(diag) {
  const lines = [
    '── STORAGE DOCTOR ──',
    `origin: ${diag.origin || diag.urlOrigin || '(none)'}`,
    `urlPath: ${diag.urlPath ? diag.urlPath : '(none)'}`,
    `bucket: ${diag.bucket || DEFAULT_BUCKET}`,
    `keyPrefix: ${diag.keyPrefix || 'none'}`,
    `configured: ${diag.configured ? '✅' : '❌'}`,
    `keyRole: ${diag.keyRole || 'unknown'}`,
    `PUT status: ${formatDoctorStatus(diag.putStatus, diag.putBodySnippet)}`,
    `GET status: ${formatDoctorStatus(diag.getStatus)}`,
    `canWrite: ${diag.canWrite ? '✅' : '❌'}`,
    `publicRead: ${diag.publicUrlOk ? '✅' : '❌'}`,
    `detectedReason: ${diag.detectedReason || 'NONE'}`,
    '────────────────────',
  ];
  if (diag.detectedReason && diag.detectedReason !== 'NONE' && FIX_HINTS[diag.detectedReason]) {
    lines.push(FIX_HINTS[diag.detectedReason]);
  }
  return lines.join('\n');
}

/**
 * Non-blocking startup Storage Doctor check for Supabase storage + bucket publicity.
 * Uses raw HTTP probes (bypassing SDK) and heals extra path segments on SUPABASE_URL.
 * Logs box summary clearly without crashing boot or leaking secrets.
 */
async function runStorageDoctor(options = {}) {
  const logger = options.logger || console;
  const logFn = typeof logger.log === 'function' ? (...a) => logger.log(...a) : (...a) => console.log(...a);
  const errFn = typeof logger.error === 'function' ? (...a) => logger.error(...a) : (...a) => console.error(...a);
  const fetchImpl = options.fetchImpl || global.fetch;

  const bucket = cleanEnvString(options.bucket ?? process.env.SUPABASE_BUCKET) || DEFAULT_BUCKET;
  const rawKey = cleanEnvString(
    options.supabaseServiceRoleKey ?? options.supabaseSecretKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  );
  const keyRole = decodeSupabaseKeyRole(rawKey);
  const keyPrefix = formatKeyPrefix(rawKey);
  const rawUrl = cleanEnvString(options.supabaseUrl ?? process.env.SUPABASE_URL);

  let resolved;
  try {
    resolved = resolveStorageConfig({
      supabaseUrl: rawUrl,
      supabaseServiceRoleKey: rawKey,
      bucket,
      logger,
    });
  } catch (err) {
    const diag = {
      origin: null,
      urlOrigin: null,
      urlPath: '',
      bucket,
      keyPrefix,
      configured: false,
      keyRole,
      canWrite: false,
      canRead: false,
      publicUrlOk: false,
      putStatus: null,
      getStatus: null,
      putBodySnippet: '',
      detectedReason: rawUrl
        ? err?.reason || 'INVALID_URL'
        : keyRole === 'anon'
        ? 'WRONG_KEY_ROLE'
        : 'STORAGE_NOT_READY',
      publicUrlSample: null,
      listOk: false,
      listError: err?.message || 'Missing or invalid SUPABASE_URL',
      writeError: err?.message || 'Missing or invalid SUPABASE_URL',
      publicHttpStatus: null,
      healed: false,
    };
    errFn('❌ Supabase storage FAILED', err?.message || 'Missing or invalid SUPABASE_URL');
    logFn(formatDoctorBox(diag));
    return diag;
  }

  if (!isValidServiceKey(resolved.key)) {
    const detectedReason = keyRole === 'anon' ? 'WRONG_KEY_ROLE' : 'STORAGE_NOT_READY';
    const msg = `⚠️ Supabase key role is ${keyRole}. Storage is disabled.`;
    const diag = {
      origin: resolved.origin,
      urlOrigin: resolved.origin,
      urlPath: resolved.urlPath,
      bucket: resolved.bucket,
      keyPrefix,
      configured: false,
      keyRole,
      canWrite: false,
      canRead: false,
      publicUrlOk: false,
      putStatus: null,
      getStatus: null,
      putBodySnippet: '',
      detectedReason,
      publicUrlSample: null,
      listOk: false,
      listError: msg,
      writeError: msg,
      publicHttpStatus: null,
      healed: false,
    };
    errFn('❌ Supabase storage FAILED', msg);
    logFn(formatDoctorBox(diag));
    return diag;
  }

  const attempt1Base = resolved.urlPath ? `${resolved.origin}${resolved.urlPath}` : resolved.origin;
  let probe = await runRawHttpProbe({
    baseUrl: attempt1Base,
    origin: resolved.origin,
    bucket: resolved.bucket,
    key: resolved.key,
    fetchImpl,
    logger,
  });

  let healed = false;
  let healedClient = null;
  if (resolved.urlPath) {
    if (!options.supabaseUrl && process.env.SUPABASE_URL) {
      process.env.SUPABASE_URL = resolved.origin;
    }
    try {
      const createClientFn = options.createClientFn || require('@supabase/supabase-js').createClient;
      healedClient = createClientFn(resolved.origin, resolved.key, {
        auth: { persistSession: false },
      });
    } catch {
      healedClient = null;
    }
    probe = await runRawHttpProbe({
      baseUrl: resolved.origin,
      origin: resolved.origin,
      bucket: resolved.bucket,
      key: resolved.key,
      fetchImpl,
      logger,
    });
    if (probe.putOk && probe.getOk) {
      probe.detectedReason = 'NONE';
      healed = true;
      logFn('✅ healed SUPABASE_URL path');
    }
  }

  let sdkDiag = null;
  try {
    const adapter = createSupabaseStorageAdapter({
      ...options,
      ...(healedClient ? { client: healedClient } : {}),
      supabaseUrl: resolved.origin,
      supabaseServiceRoleKey: resolved.key,
      bucket: resolved.bucket,
    });
    sdkDiag = await adapter.runDiagnostics();
  } catch {
    sdkDiag = null;
  }

  const canWrite = probe.putOk || Boolean(sdkDiag?.canWrite);
  const canRead = probe.getOk;
  const listOk = sdkDiag ? sdkDiag.listOk : probe.putOk;
  let detectedReason = probe.detectedReason;

  if (healed && probe.putOk && probe.getOk) {
    detectedReason = 'NONE';
  } else if (!probe.putOk && sdkDiag?.canWrite && !canRead) {
    detectedReason = 'BUCKET_PRIVATE';
  } else if (!probe.putOk && !sdkDiag?.canWrite && probe.putStatus > 0) {
    detectedReason = probe.detectedReason;
  } else if (sdkDiag && sdkDiag.detectedReason && sdkDiag.detectedReason !== 'NONE' && probe.putOk) {
    detectedReason = sdkDiag.detectedReason;
  }

  if (detectedReason === 'BAD_URL_OR_BUCKET' && probe.putStatus === 400) {
    errFn('❌ Storage API rejects a clean origin. Possible causes:');
    errFn('  1) SUPABASE_URL is a DB/pooler URL, not the project URL');
    errFn('  2) The secret key belongs to a DIFFERENT project');
    errFn('  3) The bucket belongs to a different project');
  }

  if (listOk && detectedReason === 'NONE') {
    logFn('✅ Supabase storage OK');
  } else if (!probe.putOk || !listOk) {
    errFn('❌ Supabase storage FAILED', probe.writeError || sdkDiag?.listError || `HTTP ${probe.putStatus}`);
  }

  if (canWrite && !canRead) {
    errFn(`❌ Bucket is private — set ${resolved.bucket} to Public`);
  }

  const diag = {
    origin: resolved.origin,
    urlOrigin: resolved.origin,
    urlPath: resolved.urlPath,
    bucket: resolved.bucket,
    keyPrefix,
    configured: true,
    keyRole,
    canWrite,
    canRead,
    publicUrlOk: canRead,
    putStatus: probe.putStatus,
    getStatus: probe.getStatus,
    putBodySnippet: probe.putBodySnippet,
    detectedReason,
    publicUrlSample: probe.publicUrlSample,
    listOk,
    listError: sdkDiag?.listError || null,
    writeError: probe.writeError,
    publicHttpStatus: probe.getStatus,
    healed,
  };

  logFn(formatDoctorBox(diag));
  return diag;
}

async function signStorageObject({
  objectKey,
  expiresInSec = 3600,
  bucket,
  origin,
  key,
  fetchImpl = global.fetch,
} = {}) {
  if (!objectKey || typeof objectKey !== 'string') {
    throw new Error('signStorageObject requires objectKey');
  }
  const cleanKey = objectKey.replace(/^\/+/, '');
  const resolved = !origin || !key || !bucket ? resolveStorageConfig() : null;
  const targetOrigin = (origin || resolved?.origin || '').replace(/\/+$/, '');
  const targetKey = key || resolved?.key || '';
  const targetBucket = bucket || resolved?.bucket || DEFAULT_BUCKET;
  if (!targetOrigin || !targetKey || !targetBucket) {
    throw new Error('Supabase storage is not configured for signed URL generation');
  }
  const safeExpiresIn = Math.max(3600, Number(expiresInSec) || 3600);
  const encodedPath = cleanKey.split('/').map((seg) => encodeURIComponent(seg)).join('/');
  const endpoint = `${targetOrigin}/storage/v1/object/sign/${encodeURIComponent(targetBucket)}/${encodedPath}`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      apikey: targetKey,
      Authorization: `Bearer ${targetKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: safeExpiresIn }),
  });
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`Signed URL generation failed (${res.status}): ${bodyText.slice(0, 160)}`);
  }
  const data = await res.json();
  const signedPath = data?.signedURL || data?.signedUrl || '';
  if (!signedPath) {
    throw new Error('Supabase sign endpoint did not return signedURL');
  }
  if (/^https?:\/\//i.test(signedPath)) return signedPath;
  const normalizedPath = signedPath.startsWith('/storage/v1')
    ? signedPath
    : `/storage/v1${signedPath.startsWith('/') ? '' : '/'}${signedPath}`;
  return `${targetOrigin}${normalizedPath}`;
}

const runStartupStorageCheck = runStorageDoctor;

module.exports = {
  DEFAULT_BUCKET,
  resolveStorageConfig,
  mapPutFailureReason,
  runRawHttpProbe,
  createSupabaseStorageAdapter,
  signStorageObject,
  validateSupabaseConfig,
  cleanEnvString,
  formatKeyPrefix,
  decodeSupabaseKeyRole,
  isValidServiceKey,
  isStreamUnsupportedError,
  decodeThumbBuffer,
  classifyStorageReason,
  toStorageError,
  runSupabaseDiagnostics,
  runStorageDoctor,
  runStartupStorageCheck,
  formatDoctorBox,
  STREAM_FALLBACK_MAX_BUFFER_BYTES,
  DEFAULT_MAX_VIDEO_BYTES,
};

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
  const supabaseUrl = cleanEnvString(env.SUPABASE_URL).replace(/\/+$/, '');
  const supabaseServiceRoleKey = cleanEnvString(env.SUPABASE_SERVICE_ROLE_KEY);
  const bucket = cleanEnvString(env.SUPABASE_BUCKET) || 'drandee-media';

  const missing = [];
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!supabaseServiceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

  if (missing.length > 0) {
    const err = new Error(
      `Missing required Supabase Storage environment variables: ${missing.join(', ')}`
    );
    err.reason = 'STORAGE_NOT_READY';
    throw err;
  }

  const keyRole = decodeSupabaseKeyRole(supabaseServiceRoleKey);
  if (!isValidServiceKey(supabaseServiceRoleKey)) {
    const err = new Error(`⚠️ Supabase key role is ${keyRole}. Storage is disabled.`);
    err.reason = keyRole === 'anon' ? 'WRONG_KEY_ROLE' : 'STORAGE_NOT_READY';
    throw err;
  }

  return {
    supabaseUrl,
    supabaseServiceRoleKey,
    supabaseSecretKey: supabaseServiceRoleKey,
    keyRole,
    bucket,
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
  const envConfig = options.client
    ? {
        supabaseUrl: cleanEnvString(options.supabaseUrl || process.env.SUPABASE_URL).replace(/\/+$/, ''),
        supabaseServiceRoleKey: cleanEnvString(providedKey),
        keyRole: decodeSupabaseKeyRole(providedKey),
        bucket: cleanEnvString(options.bucket || process.env.SUPABASE_BUCKET) || 'drandee-media',
      }
    : validateSupabaseConfig({
        SUPABASE_URL: options.supabaseUrl ?? process.env.SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY: providedKey,
        SUPABASE_BUCKET: options.bucket ?? process.env.SUPABASE_BUCKET ?? 'drandee-media',
      });

  const bucket = envConfig.bucket;
  const supabaseUrl = envConfig.supabaseUrl;
  const supabaseSecretKey = envConfig.supabaseServiceRoleKey;
  const keyRole = envConfig.keyRole;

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
    runDiagnostics,
  };
}

const FIX_HINTS = {
  WRONG_KEY_ROLE: 'Fix hint: Paste the service_role or sb_secret_ key in SUPABASE_SERVICE_ROLE_KEY on Render.',
  STORAGE_NOT_READY: 'Fix hint: Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (sb_secret_... or service_role JWT) on Render.',
  BUCKET_NOT_FOUND: 'Fix hint: Create public bucket in Supabase Dashboard -> Storage matching SUPABASE_BUCKET.',
  BUCKET_PRIVATE: 'Fix hint: Mark the Supabase Storage bucket as Public in Storage -> Bucket settings.',
  PERMISSION_DENIED: 'Fix hint: Verify SUPABASE_SERVICE_ROLE_KEY and Supabase Storage policies.',
  NETWORK: 'Fix hint: Check SUPABASE_URL DNS and outbound network connectivity from the server.',
};

function formatDoctorBox(diag) {
  const lines = [
    '── STORAGE DOCTOR ──',
    `bucket: ${diag.bucket || 'drandee-media'}`,
    `configured: ${diag.configured ? '✅' : '❌'}`,
    `keyRole: ${diag.keyRole || 'unknown'}`,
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
 * Logs box summary clearly without crashing boot or leaking secrets.
 */
async function runStorageDoctor(options = {}) {
  const logger = options.logger || console;
  const bucket = cleanEnvString(options.bucket || process.env.SUPABASE_BUCKET) || 'drandee-media';
  const rawKey = cleanEnvString(
    options.supabaseServiceRoleKey ?? options.supabaseSecretKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  );
  const keyRole = decodeSupabaseKeyRole(rawKey);
  const rawUrl = cleanEnvString(options.supabaseUrl ?? process.env.SUPABASE_URL);

  let adapter = null;
  try {
    adapter = createSupabaseStorageAdapter(options);
  } catch (err) {
    const diag = {
      bucket,
      configured: Boolean(rawUrl && isValidServiceKey(rawKey)),
      keyRole,
      canWrite: false,
      canRead: false,
      publicUrlOk: false,
      detectedReason: keyRole === 'anon' ? 'WRONG_KEY_ROLE' : 'STORAGE_NOT_READY',
      publicUrlSample: null,
      listOk: false,
      listError: err?.message || 'Missing configuration',
      writeError: err?.message || 'Missing configuration',
      publicHttpStatus: null,
    };
    logger.error('❌ Supabase storage FAILED', err?.message || 'Missing configuration');
    logger.log(formatDoctorBox(diag));
    return diag;
  }

  try {
    const diag = await adapter.runDiagnostics();

    if (diag.listOk && diag.detectedReason === 'NONE') {
      logger.log('✅ Supabase storage OK');
    } else if (!diag.listOk) {
      logger.error('❌ Supabase storage FAILED', diag.listError || 'list check failed');
    }

    if (diag.canWrite && !diag.canRead) {
      logger.error(`❌ Bucket is private — set ${adapter.bucket} to Public`);
    }

    logger.log(formatDoctorBox(diag));
    return diag;
  } catch (err) {
    const diag = {
      bucket: adapter.bucket || bucket,
      configured: true,
      keyRole,
      canWrite: false,
      canRead: false,
      publicUrlOk: false,
      detectedReason: 'NETWORK',
      publicUrlSample: null,
      listOk: false,
      listError: err?.message || 'Startup self-check failed',
      writeError: err?.message || 'Startup self-check failed',
      publicHttpStatus: null,
    };
    logger.error('❌ Supabase storage FAILED', err?.message || 'Startup self-check failed');
    logger.log(formatDoctorBox(diag));
    return diag;
  }
}

const runStartupStorageCheck = runStorageDoctor;

module.exports = {
  createSupabaseStorageAdapter,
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

'use strict';

const fs = require('fs');
const path = require('path');

const STREAM_FALLBACK_MAX_BUFFER_BYTES = 20 * 1024 * 1024; // 20 MB cap for Buffer fallback
const TUS_CHUNK_BYTES = 6 * 1024 * 1024; // 6 MB chunk for TUS resumable uploads (>20 MB fallback)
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
  if (typeof rawMime !== 'string') return 'video/mp4';
  return rawMime.split(';')[0].trim().toLowerCase() || 'video/mp4';
}

function resolveVideoExt(mimeType, filePath) {
  const cleanMime = normalizeMimeType(mimeType);
  if (MIME_TO_EXT[cleanMime]) return MIME_TO_EXT[cleanMime];
  const ext = path.extname(String(filePath || '')).toLowerCase().replace(/^\./, '');
  if (ext === 'mp4' || ext === 'mov' || ext === 'webm') return ext;
  return 'mp4';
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
  const supabaseUrl = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseSecretKey = String(env.SUPABASE_SECRET_KEY || '').trim();
  const bucket = String(env.SUPABASE_BUCKET || 'drandee-media').trim();

  const missing = [];
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!supabaseSecretKey) missing.push('SUPABASE_SECRET_KEY');
  if (!bucket) missing.push('SUPABASE_BUCKET');

  if (missing.length > 0) {
    throw new Error(
      `Missing required Supabase Storage environment variables: ${missing.join(', ')}`
    );
  }

  return { supabaseUrl, supabaseSecretKey, bucket };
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
    throw new Error(`Supabase TUS session creation failed (${createRes.status})`);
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
        throw new Error(`Supabase TUS chunk upload failed (${patchRes.status})`);
      }

      offset += bytesRead;
    }
  } finally {
    await handle.close().catch(() => {});
  }
}

function createSupabaseStorageAdapter(options = {}) {
  const fsModule = options.fsModule || fs;
  const fetchImpl = options.fetchImpl || global.fetch;

  const envConfig = options.client
    ? {
        supabaseUrl: String(options.supabaseUrl || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
        supabaseSecretKey: String(options.supabaseSecretKey || process.env.SUPABASE_SECRET_KEY || '').trim(),
        bucket: String(options.bucket || process.env.SUPABASE_BUCKET || 'drandee-media').trim() || 'drandee-media',
      }
    : validateSupabaseConfig({
        SUPABASE_URL: options.supabaseUrl ?? process.env.SUPABASE_URL,
        SUPABASE_SECRET_KEY: options.supabaseSecretKey ?? process.env.SUPABASE_SECRET_KEY,
        SUPABASE_BUCKET: options.bucket ?? process.env.SUPABASE_BUCKET ?? 'drandee-media',
      });

  const bucket = envConfig.bucket;
  const supabaseUrl = envConfig.supabaseUrl;
  const supabaseSecretKey = envConfig.supabaseSecretKey;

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
      throw new Error('Supabase Storage failed to generate public URL');
    }
    return url;
  }

  async function putVideo(filePath, { userId, mediaUuid, mimeType } = {}) {
    if (!filePath || typeof filePath !== 'string') {
      throw new Error('filePath is required for putVideo');
    }
    if (!mediaUuid) {
      throw new Error('mediaUuid is required for putVideo');
    }

    const cleanMime = normalizeMimeType(mimeType);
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
        throw result.error instanceof Error
          ? result.error
          : new Error(result.error.message || 'Supabase video upload failed');
      }
      uploadData = result?.data || { path: key };
    } catch (err) {
      if (!isStreamUnsupportedError(err)) {
        throw err instanceof Error ? err : new Error(String(err));
      }

      // Stream fallback: Buffer ONLY for <= 20MB; TUS resumable stream for > 20MB
      const stat = await fsModule.promises.stat(filePath);
      const sizeBytes = Number(stat.size || 0);
      if (sizeBytes <= STREAM_FALLBACK_MAX_BUFFER_BYTES) {
        const buffer = await fsModule.promises.readFile(filePath);
        const fallbackRes = await client.storage.from(bucket).upload(key, buffer, {
          contentType: cleanMime,
          upsert: false,
          cacheControl: '31536000',
        });
        if (fallbackRes?.error) {
          throw fallbackRes.error instanceof Error
            ? fallbackRes.error
            : new Error(fallbackRes.error.message || 'Supabase fallback video upload failed');
        }
        uploadData = fallbackRes?.data || { path: key };
      } else {
        if (typeof fetchImpl !== 'function') {
          throw new Error('TUS resumable fallback requires global fetch');
        }
        await uploadLargeFileViaTus({
          filePath,
          sizeBytes,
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
      throw new Error('mediaUuid is required for putThumb');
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
      throw result.error instanceof Error
        ? result.error
        : new Error(result.error.message || 'Supabase thumbnail upload failed');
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
      throw result.error instanceof Error
        ? result.error
        : new Error(result.error.message || 'Supabase deleteAsset failed');
    }
  }

  return {
    provider: 'supabase',
    bucket,
    putVideo,
    putThumb,
    deleteAsset,
  };
}

module.exports = {
  createSupabaseStorageAdapter,
  validateSupabaseConfig,
  isStreamUnsupportedError,
  decodeThumbBuffer,
  STREAM_FALLBACK_MAX_BUFFER_BYTES,
};

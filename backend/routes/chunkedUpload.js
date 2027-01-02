'use strict';

const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const defaultAuthMiddleware = require('../middleware/auth');
const { normalizeMediaUrl } = require('../utils/mediaUrl');
const {
  getStoredStorage,
  runStorageDoctor,
  decodeSupabaseKeyRole,
  isValidServiceKey,
  cleanEnvString,
} = require('../lib/storage');
const { createSharedPostLimiter, sharedUploadAndPostLimiter } = require('../utils/textPostModeration');
const { verifyVideoFileMagic, verifyImageBuffer } = require('../utils/magicBytes');
const { recordUploadRejection } = require('../utils/securityMonitor');
const { logger } = require('../utils/logger');

const DEFAULT_MAX_FILE_BYTES = 52428800; // 50 MB (Supabase free plan cap)
const MAX_FILE_BYTES = DEFAULT_MAX_FILE_BYTES;
const CHUNK_SIZE_BYTES = 5242880; // 5 MB
const DEFAULT_MAX_DURATION_MS = 90000; // 90 s
const MAX_DURATION_MS = DEFAULT_MAX_DURATION_MS;
const MAX_OPEN_SESSIONS = 2;
const MAX_UPLOADS_PER_MINUTE = 3;
const MAX_UPLOADS_PER_DAY = 5;
const MINUTE_WINDOW_MS = 60 * 1000;
const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function resolveMaxFileBytes(options = {}) {
  const fromOpt = Number(options.maxFileBytes);
  if (Number.isFinite(fromOpt) && fromOpt > 0) return Math.floor(fromOpt);
  const fromEnv = Number(process.env.UPLOAD_MAX_BYTES);
  if (Number.isFinite(fromEnv) && fromEnv > 0) return Math.floor(fromEnv);
  return DEFAULT_MAX_FILE_BYTES;
}

function resolveMaxDurationMs(options = {}) {
  const fromOpt = Number(options.maxDurationMs);
  if (Number.isFinite(fromOpt) && fromOpt > 0) return Math.floor(fromOpt);
  const fromEnv = Number(process.env.UPLOAD_MAX_DURATION_MS);
  if (Number.isFinite(fromEnv) && fromEnv > 0) return Math.floor(fromEnv);
  return DEFAULT_MAX_DURATION_MS;
}

function formatMbLabel(bytes) {
  const mb = bytes / (1024 * 1024);
  return Number.isInteger(mb) ? `${mb}MB` : `${mb.toFixed(1)}MB`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_MIME_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/mov',
]);

const MIME_TO_EXT = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/mov': '.mov',
  'video/webm': '.webm',
};

const EXT_TO_MIME_EXT = {
  '.mp4': '.mp4',
  '.mov': '.mov',
  '.webm': '.webm',
};

/**
 * Converts a user id (numeric users.id or UUID) deterministically to a valid UUID string
 * for media.user_id (uuid column).
 */
function toMediaUserUuid(userId) {
  const str = String(userId ?? '').trim();
  if (UUID_RE.test(str)) return str.toLowerCase();
  if (/^\d+$/.test(str) && str.length <= 12) {
    return `00000000-0000-4000-8000-${str.padStart(12, '0')}`;
  }
  const hex = crypto.createHash('sha256').update(`drandee-user:${str}`).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function normalizeMimeType(rawMime) {
  if (typeof rawMime !== 'string') return '';
  return rawMime.split(';')[0].trim().toLowerCase();
}

function resolveVideoExtension(mimeType, fileName) {
  const cleanMime = normalizeMimeType(mimeType);
  if (MIME_TO_EXT[cleanMime]) return MIME_TO_EXT[cleanMime];
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return EXT_TO_MIME_EXT[ext] || '.mp4';
}

function normalizeReturnedMediaUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/media/')) {
    const envBase = (process.env.PUBLIC_MEDIA_BASE_URL || '').trim().replace(/\/+$/, '');
    return envBase ? `${envBase}${trimmed}` : trimmed;
  }
  return normalizeMediaUrl(trimmed) || trimmed;
}

async function countUploadedChunkParts(sessionDir, chunksTotal) {
  let entries = [];
  try {
    entries = await fs.promises.readdir(sessionDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return 0;
    throw err;
  }
  const uniqueIndices = new Set();
  for (const name of entries) {
    const match = /^(\d+)\.part$/.exec(name);
    if (!match) continue;
    const idx = Number(match[1]);
    if (Number.isInteger(idx) && idx >= 0 && idx < chunksTotal) {
      uniqueIndices.add(idx);
    }
  }
  return uniqueIndices.size;
}

/**
 * Streams each chunk file sequentially into destPath so the whole file is never loaded into RAM.
 */
async function streamConcatenateChunks(sessionDir, chunksTotal, destPath) {
  const out = fs.createWriteStream(destPath);
  let writeError = null;
  const onOutError = (err) => {
    if (!writeError) writeError = err;
  };
  out.once('error', onOutError);

  try {
    for (let i = 0; i < chunksTotal; i += 1) {
      if (writeError) throw writeError;
      const partPath = path.join(sessionDir, `${i}.part`);
      await new Promise((resolve, reject) => {
        const inp = fs.createReadStream(partPath);
        const fail = (err) => {
          inp.destroy();
          reject(err);
        };
        inp.once('error', fail);
        inp.once('end', () => {
          if (writeError) reject(writeError);
          else resolve();
        });
        inp.pipe(out, { end: false });
      });
    }

    await new Promise((resolve, reject) => {
      if (writeError) return reject(writeError);
      out.once('error', reject);
      out.once('finish', resolve);
      out.end();
      return undefined;
    });
  } catch (err) {
    out.removeListener('error', onOutError);
    out.destroy();
    await fs.promises.unlink(destPath).catch(() => {});
    throw err;
  }
}

/**
 * In-memory per-user sliding window limiter (no Redis in Phase 1).
 * Tracks accepted upload init timestamps within a 24h window.
 */
function createInMemoryUploadRateLimiter({ now = () => Date.now() } = {}) {
  return createSharedPostLimiter({ now });
}

function createChunkedUploadRouter(pool, options = {}) {
  const router = express.Router();
  const auth = options.authMiddleware || defaultAuthMiddleware;
  const now = options.now || (() => Date.now());
  const uploadDir = options.uploadDir || path.join(__dirname, '../uploads');
  const publicMediaBase = options.publicMediaBase;
  const limiter = options.rateLimiter || (options.now ? createSharedPostLimiter({ now }) : sharedUploadAndPostLimiter);
  function resolveStorage() {
    if (options.storage) return options.storage;
    return getStoredStorage({ uploadDir, publicMediaBase });
  }
  const maxFileBytes = resolveMaxFileBytes(options);
  const maxDurationMs = resolveMaxDurationMs(options);

  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  function requireAuthenticatedUser(req, res) {
    const userId = req.auth?.userId;
    if (userId === null || userId === undefined || userId === '') {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Authentication required',
      });
      return null;
    }
    return userId;
  }

  async function loadOwnedSession(publicId, userId, res) {
    if (!UUID_RE.test(String(publicId || ''))) {
      res.status(400).json({
        success: false,
        code: 'INVALID_SESSION_ID',
        error: 'Invalid upload session id',
      });
      return null;
    }

    const result = await pool.query(
      `SELECT id, public_id, user_id, file_name, media_type, size_bytes, checksum,
              chunks_total, chunks_done, media_id, status, expires_at, created_at, updated_at
       FROM upload_sessions
       WHERE public_id = $1
       LIMIT 1`,
      [publicId]
    );

    if (result.rows.length === 0) {
      res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        error: 'Upload session not found',
      });
      return null;
    }

    const session = result.rows[0];
    if (String(session.user_id) !== String(userId)) {
      res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        error: 'Access denied',
      });
      return null;
    }

    return session;
  }

  // ───────────────────────────────────────────────────────────────
  // 0. GET /api/upload/_diag (admin-only storage diagnostics)
  // ───────────────────────────────────────────────────────────────
  router.get('/_diag', auth, async (req, res) => {
    const hasIdentity = Boolean(req.auth?.firebaseUid || req.auth?.userId);
    if (!hasIdentity) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Authentication required',
      });
    }

    const adminUids = String(options.adminUids ?? process.env.ADMIN_UIDS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const callerUid = req.auth?.firebaseUid ? String(req.auth.firebaseUid).trim() : '';

    if (!callerUid || !adminUids.includes(callerUid)) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        error: 'Admin access required',
      });
    }

    try {
      const envKeyRole = decodeSupabaseKeyRole(process.env.SUPABASE_SERVICE_ROLE_KEY);
      const envKeyValid = isValidServiceKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
      const bucketDefault = cleanEnvString(process.env.SUPABASE_BUCKET) || 'drandee-media';

      let diag;
      const storage = resolveStorage();
      if (!storage) {
        const doctorRes = await runStorageDoctor({
          logger: { log: () => {}, error: () => {} },
        });
        diag = {
          bucket: doctorRes.bucket || bucketDefault,
          configured: false,
          keyRole: envKeyRole,
          canWrite: false,
          canRead: false,
          publicUrlOk: false,
          detectedReason:
            doctorRes.detectedReason || (envKeyRole === 'anon' ? 'WRONG_KEY_ROLE' : 'STORAGE_NOT_READY'),
        };
      } else {
        diag = typeof storage.runDiagnostics === 'function'
          ? await storage.runDiagnostics()
          : {
              bucket: storage.bucket || bucketDefault,
              configured: true,
              keyRole: envKeyRole,
              canWrite: false,
              canRead: false,
              publicUrlOk: false,
              detectedReason: 'NONE',
            };
      }

      if (process.env.NODE_ENV === 'production' && (!envKeyValid) && !options.storage) {
        diag = {
          ...diag,
          configured: false,
          keyRole: envKeyRole,
          detectedReason: envKeyRole === 'anon' ? 'WRONG_KEY_ROLE' : 'STORAGE_NOT_READY',
        };
      }

      return res.status(200).json({
        bucket: diag.bucket || bucketDefault,
        configured: Boolean(diag.configured ?? (Boolean(cleanEnvString(process.env.SUPABASE_URL)) && envKeyValid)),
        canWrite: Boolean(diag.canWrite),
        canRead: Boolean(diag.canRead),
        publicUrlOk: Boolean(diag.publicUrlOk ?? diag.canRead),
        detectedReason: diag.detectedReason || (diag.canWrite && diag.canRead ? 'NONE' : 'BUCKET_PRIVATE'),
        keyRole: diag.keyRole || (options.storage ? 'service_role' : envKeyRole),
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        code: 'DIAG_FAILED',
        error: err?.message || 'Storage diagnostics failed',
      });
    }
  });

  // ───────────────────────────────────────────────────────────────
  // 1. POST /api/upload/init
  // ───────────────────────────────────────────────────────────────
  router.post('/init', auth, async (req, res) => {
    const userId = requireAuthenticatedUser(req, res);
    if (!userId) return;

    const { fileName, sizeBytes, mimeType, checksum, chunksTotal } = req.body || {};

    const parsedSize = Number(sizeBytes);
    if (!Number.isFinite(parsedSize) || parsedSize <= 0) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        error: 'Valid positive sizeBytes is required',
      });
    }

    if (parsedSize > maxFileBytes) {
      return res.status(413).json({
        success: false,
        code: 'FILE_TOO_LARGE',
        error: `File exceeds ${formatMbLabel(maxFileBytes)} maximum size limit`,
      });
    }

    const cleanMime = normalizeMimeType(mimeType);
    if (!ALLOWED_MIME_TYPES.has(cleanMime)) {
      return res.status(415).json({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        error: 'Unsupported video format. Allowed: mp4, mov, webm, quicktime',
      });
    }

    const safeFileName = typeof fileName === 'string' && fileName.trim()
      ? path.basename(fileName.trim()).slice(0, 255)
      : `upload${resolveVideoExtension(cleanMime, '')}`;

    const computedChunks = chunksTotal !== undefined && chunksTotal !== null
      ? Number(chunksTotal)
      : Math.ceil(parsedSize / CHUNK_SIZE_BYTES);

    if (!Number.isInteger(computedChunks) || computedChunks < 1 || computedChunks > 1000) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        error: 'chunksTotal must be a positive integer',
      });
    }

    const cleanChecksum = typeof checksum === 'string' && checksum.trim() ? checksum.trim() : null;

    try {
      // Dedupe: reuse existing ready media row for same (user, checksum)
      if (cleanChecksum) {
        const mediaUserUuid = toMediaUserUuid(userId);
        const existingRes = await pool.query(
          `SELECT id, video_url, thumbnail_url
           FROM media
           WHERE user_id = $1 AND checksum = $2 AND upload_status = 'ready'
           LIMIT 1`,
          [mediaUserUuid, cleanChecksum]
        );
        if (existingRes.rows.length > 0) {
          const existing = existingRes.rows[0];
          return res.status(200).json({
            dedupe: true,
            mediaId: existing.id,
            videoUrl: normalizeReturnedMediaUrl(existing.video_url),
            thumbnailUrl: normalizeReturnedMediaUrl(existing.thumbnail_url),
          });
        }
      }

      // Sliding-window rate limit check (3/min/user, 5/day/user)
      const rateDecision = limiter.check(userId);
      if (!rateDecision.allowed) {
        res.setHeader('Retry-After', String(rateDecision.retryAfter));
        return res.status(429).json({
          success: false,
          code: rateDecision.code,
          error: rateDecision.message,
          retryAfter: rateDecision.retryAfter,
        });
      }

      // Concurrent open sessions cap (max 2 open sessions)
      const currentMs = now();
      const nowDate = new Date(currentMs);
      const openRes = await pool.query(
        `SELECT COUNT(*)::int AS open_count, MIN(expires_at) AS earliest_expires
         FROM upload_sessions
         WHERE user_id = $1 AND status = 'open' AND expires_at > $2`,
        [userId, nowDate]
      );
      const openCount = Number(openRes.rows[0]?.open_count || 0);
      if (openCount >= MAX_OPEN_SESSIONS) {
        const earliestRaw = openRes.rows[0]?.earliest_expires;
        const earliestMs = earliestRaw ? new Date(earliestRaw).getTime() : currentMs + 60 * 1000;
        const retryAfter = Math.max(1, Math.ceil((earliestMs - currentMs) / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        return res.status(429).json({
          success: false,
          code: 'TOO_MANY_OPEN_SESSIONS',
          error: 'Maximum of 2 concurrent open upload sessions reached',
          retryAfter,
        });
      }

      const publicId = crypto.randomUUID();
      const expiresAt = new Date(currentMs + SESSION_TTL_MS);

      await pool.query(
        `INSERT INTO upload_sessions
           (public_id, user_id, file_name, media_type, size_bytes, file_size, checksum, chunks_total, chunks_done, status, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, 'open', $9)
         RETURNING public_id, chunks_total, expires_at`,
        [
          publicId,
          userId,
          safeFileName,
          cleanMime,
          parsedSize,
          parsedSize,
          cleanChecksum,
          computedChunks,
          expiresAt,
        ]
      );

      limiter.record(userId);

      return res.status(200).json({
        publicId,
        chunkSize: CHUNK_SIZE_BYTES,
        chunksTotal: computedChunks,
        expiresAt: expiresAt.toISOString(),
      });
    } catch (err) {
      console.error('Upload init error:', err);
      return res.status(500).json({
        success: false,
        code: 'SERVER_ERROR',
        error: 'Failed to initialize upload session',
      });
    }
  });

  // ───────────────────────────────────────────────────────────────
  // 2. PUT /api/upload/:publicId/chunk?index=N
  // ───────────────────────────────────────────────────────────────
  router.put(
    '/:publicId/chunk',
    auth,
    express.raw({ type: '*/*', limit: CHUNK_SIZE_BYTES }),
    async (req, res) => {
      const userId = requireAuthenticatedUser(req, res);
      if (!userId) return;

      const { publicId } = req.params;
      const rawIndex = req.query?.index;
      if (rawIndex === undefined || rawIndex === null || !/^\d+$/.test(String(rawIndex))) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_CHUNK_INDEX',
          error: 'Query parameter index must be a non-negative integer',
        });
      }
      const chunkIndex = Number(rawIndex);

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({
          success: false,
          code: 'EMPTY_CHUNK',
          error: 'Chunk payload is empty',
        });
      }
      if (req.body.length > CHUNK_SIZE_BYTES) {
        return res.status(413).json({
          success: false,
          code: 'CHUNK_TOO_LARGE',
          error: 'Chunk exceeds 5MB limit',
        });
      }

      try {
        const session = await loadOwnedSession(publicId, userId, res);
        if (!session) return;

        const currentMs = now();
        if (session.expires_at && new Date(session.expires_at).getTime() <= currentMs) {
          if (session.status === 'open') {
            await pool.query(
              `UPDATE upload_sessions SET status = 'expired', updated_at = NOW() WHERE public_id = $1`,
              [publicId]
            ).catch(() => {});
          }
          return res.status(410).json({
            success: false,
            code: 'SESSION_EXPIRED',
            error: 'Upload session has expired',
          });
        }

        if (session.status !== 'open') {
          return res.status(409).json({
            success: false,
            code: 'INVALID_SESSION_STATUS',
            error: `Upload session is ${session.status}`,
          });
        }

        const chunksTotal = Number(session.chunks_total || 0);
        if (chunkIndex < 0 || chunkIndex >= chunksTotal) {
          return res.status(400).json({
            success: false,
            code: 'INVALID_CHUNK_INDEX',
            error: 'Chunk index out of range',
          });
        }

        const sessionDir = path.join(uploadDir, publicId);
        await fs.promises.mkdir(sessionDir, { recursive: true });

        const chunkPath = path.join(sessionDir, `${chunkIndex}.part`);
        const tmpPartPath = path.join(sessionDir, `${chunkIndex}.${crypto.randomUUID()}.tmp`);
        await fs.promises.writeFile(tmpPartPath, req.body);
        await fs.promises.rename(tmpPartPath, chunkPath);

        const chunksDone = await countUploadedChunkParts(sessionDir, chunksTotal);

        await pool.query(
          `UPDATE upload_sessions
           SET chunks_done = $1, updated_at = NOW()
           WHERE public_id = $2 AND user_id = $3`,
          [chunksDone, publicId, userId]
        );

        return res.status(200).json({
          received: chunkIndex,
          chunksDone,
        });
      } catch (err) {
        console.error('Chunk upload error:', err);
        return res.status(500).json({
          success: false,
          code: 'SERVER_ERROR',
          error: 'Failed to store upload chunk',
        });
      }
    }
  );

  // ───────────────────────────────────────────────────────────────
  // 3. POST /api/upload/:publicId/complete
  // ───────────────────────────────────────────────────────────────
  router.post('/:publicId/complete', auth, async (req, res) => {
    const userId = requireAuthenticatedUser(req, res);
    if (!userId) return;

    const { publicId } = req.params;
    const { durationMs, width, height, thumbnailDataUrl } = req.body || {};

    try {
      const session = await loadOwnedSession(publicId, userId, res);
      if (!session) return;

      const currentMs = now();
      if (session.expires_at && new Date(session.expires_at).getTime() <= currentMs) {
        if (session.status === 'open') {
          await pool.query(
            `UPDATE upload_sessions SET status = 'expired', updated_at = NOW() WHERE public_id = $1`,
            [publicId]
          ).catch(() => {});
        }
        return res.status(410).json({
          success: false,
          code: 'SESSION_EXPIRED',
          error: 'Upload session has expired',
        });
      }

      if (session.status !== 'open') {
        return res.status(409).json({
          success: false,
          code: 'INVALID_SESSION_STATUS',
          error: `Upload session is ${session.status}`,
        });
      }

      const chunksTotal = Number(session.chunks_total || 0);
      const sessionDir = path.join(uploadDir, publicId);
      const missingChunks = [];
      for (let i = 0; i < chunksTotal; i += 1) {
        try {
          await fs.promises.access(path.join(sessionDir, `${i}.part`));
        } catch {
          missingChunks.push(i);
        }
      }

      if (missingChunks.length > 0) {
        return res.status(409).json({
          success: false,
          code: 'MISSING_CHUNKS',
          missingChunks,
          error: 'Missing uploaded chunks',
        });
      }

      const parsedDuration =
        durationMs !== undefined && durationMs !== null ? Number(durationMs) : 0;
      if (!Number.isFinite(parsedDuration) || parsedDuration < 0) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_INPUT',
          error: 'durationMs must be a non-negative number',
        });
      }
      if (parsedDuration > maxDurationMs) {
        return res.status(422).json({
          success: false,
          code: 'DURATION_TOO_LONG',
          error: `Video duration exceeds ${Math.round(maxDurationMs / 1000)} seconds limit`,
        });
      }

      const parsedWidth =
        width !== undefined && width !== null && Number.isFinite(Number(width)) && Number(width) > 0
          ? Math.round(Number(width))
          : null;
      const parsedHeight =
        height !== undefined && height !== null && Number.isFinite(Number(height)) && Number(height) > 0
          ? Math.round(Number(height))
          : null;

      const mediaUuid = crypto.randomUUID();
      const videoExt = resolveVideoExtension(session.media_type, session.file_name);
      const assembledFilePath = path.join(sessionDir, `assembled-${mediaUuid}${videoExt}`);
      const mediaUserUuid = toMediaUserUuid(userId);
      const cleanChecksum = session.checksum ? String(session.checksum) : null;
      const roundedDurationSec = Math.round(parsedDuration / 1000);
      const mimeForRow = normalizeMimeType(session.media_type);

      if (!mimeForRow.startsWith('video/')) {
        return res.status(415).json({
          success: false,
          code: 'UNSUPPORTED_MEDIA_TYPE',
          error: 'Only video/* uploads are allowed on /complete',
        });
      }

      const enforcedMaxBytes = Math.min(DEFAULT_MAX_FILE_BYTES, maxFileBytes);

      await streamConcatenateChunks(sessionDir, chunksTotal, assembledFilePath);

      const stat = await fs.promises.stat(assembledFilePath);
      const actualSizeBytes = Number(stat.size || 0);
      if (actualSizeBytes > enforcedMaxBytes) {
        await fs.promises.unlink(assembledFilePath).catch(() => {});
        return res.status(413).json({
          success: false,
          code: 'FILE_TOO_LARGE',
          error: `Assembled file exceeds ${formatMbLabel(enforcedMaxBytes)} maximum size limit`,
        });
      }

      const magicCheck = await verifyVideoFileMagic(assembledFilePath, mimeForRow, {
        runFfprobe: true,
        maxDurationMs,
      });
      if (!magicCheck.ok) {
        recordUploadRejection(magicCheck.reason || 'INVALID_FILE_MAGIC', logger);
        await fs.promises.unlink(assembledFilePath).catch(() => {});
        return res.status(415).json({
          success: false,
          code: magicCheck.reason || 'INVALID_FILE_MAGIC',
          error: 'Uploaded file signature does not match declared video type',
        });
      }

      const storage = resolveStorage();
      if (!storage) {
        const envKeyRole = decodeSupabaseKeyRole(process.env.SUPABASE_SERVICE_ROLE_KEY);
        const reason = envKeyRole === 'anon' ? 'WRONG_KEY_ROLE' : 'STORAGE_NOT_READY';
        console.error('[storage] FAIL', {
          reason,
          statusCode: 503,
          message: 'Storage is disabled or not ready',
          bucket: cleanEnvString(process.env.SUPABASE_BUCKET) || 'drandee_media',
          key: `videos/${mediaUserUuid}/${mediaUuid}${videoExt}`,
          bytes: actualSizeBytes,
          mime: mimeForRow,
        });
        await fs.promises.unlink(assembledFilePath).catch(() => {});
        return res.status(503).json({
          success: false,
          code: 'STORAGE_NOT_READY',
          reason: 'STORAGE_NOT_READY',
          error: 'Uploads are temporarily unavailable. Please try again shortly.',
        });
      }

      let videoResult;
      try {
        videoResult = await storage.putVideo(assembledFilePath, {
          userId: mediaUserUuid,
          mediaUuid,
          mimeType: mimeForRow,
        });
      } catch (storageErr) {
        const statusCode = storageErr?.statusCode ?? storageErr?.status ?? null;
        let message = storageErr?.message || 'Storage upload failed';
        const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (secretKey) {
          message = String(message).split(secretKey).join('[REDACTED]');
        }
        const reason =
          storageErr?.reason ||
          (Number(statusCode) === 403 || Number(statusCode) === 401
            ? 'PERMISSION_DENIED'
            : Number(statusCode) === 404 || /bucket.*not found/i.test(message)
            ? 'BUCKET_NOT_FOUND'
            : 'STORAGE_ERROR');
        console.error('[storage] FAIL', {
          reason,
          statusCode,
          message,
          bucket: storage?.bucket || process.env.SUPABASE_BUCKET || 'drandee-media',
          key: `videos/${mediaUserUuid}/${mediaUuid}${videoExt}`,
          bytes: actualSizeBytes,
          mime: mimeForRow,
        });
        await fs.promises.unlink(assembledFilePath).catch(() => {});

        const isNotReady =
          reason === 'STORAGE_NOT_READY' ||
          reason === 'WRONG_KEY_ROLE' ||
          reason === 'BUCKET_NOT_FOUND' ||
          reason === 'BUCKET_PRIVATE';
        if (isNotReady) {
          return res.status(503).json({
            success: false,
            code: 'STORAGE_NOT_READY',
            reason: 'STORAGE_NOT_READY',
            error: 'Uploads are temporarily unavailable. Please try again shortly.',
          });
        }

        return res.status(502).json({
          success: false,
          code: 'STORAGE_UPLOAD_FAILED',
          reason,
          error: 'Failed to store uploaded video',
        });
      }

      await fs.promises.unlink(assembledFilePath).catch(() => {});

      const videoUrl = videoResult?.url;
      if (!videoUrl) {
        console.error('[storage] FAIL', {
          reason: 'MISSING_PUBLIC_URL',
          statusCode: 502,
          message: 'Missing videoUrl from storage provider',
          bucket: storage?.bucket || process.env.SUPABASE_BUCKET || 'drandee-media',
          key: `videos/${mediaUserUuid}/${mediaUuid}${videoExt}`,
          bytes: actualSizeBytes,
          mime: mimeForRow,
        });
        return res.status(502).json({
          success: false,
          code: 'STORAGE_UPLOAD_FAILED',
          reason: 'MISSING_PUBLIC_URL',
          error: 'Storage provider did not return video URL',
        });
      }

      let thumbnailUrl = null;
      if (thumbnailDataUrl && typeof thumbnailDataUrl === 'string' && thumbnailDataUrl.trim()) {
        try {
          const thumbMatch = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(thumbnailDataUrl.trim());
          if (!thumbMatch) {
            throw new Error('Thumbnail must be a JPEG, PNG, or WebP image');
          }
          const rawThumbBuf = Buffer.from(thumbMatch[2].replace(/\s+/g, ''), 'base64');
          const imgCheck = verifyImageBuffer(rawThumbBuf, thumbMatch[1], {
            maxBytes: 2 * 1024 * 1024,
            stripExif: true,
          });
          if (!imgCheck.ok) {
            throw new Error(imgCheck.error || 'Thumbnail failed security inspection');
          }
          const cleanThumbDataUrl = `data:${imgCheck.mime};base64,${imgCheck.cleanBuffer.toString('base64')}`;
          const thumbResult = await storage.putThumb(cleanThumbDataUrl, {
            userId: mediaUserUuid,
            mediaUuid,
          });
          thumbnailUrl = thumbResult?.url || null;
        } catch (thumbErr) {
          console.warn('Complete upload thumbnail warning:', thumbErr?.message || 'Thumbnail upload failed');
          thumbnailUrl = null;
        }
      }

      const mediaInsertRes = await pool.query(
        `INSERT INTO media
           (id, user_id, media_id, video_url, thumbnail_url, upload_status, status, mime_type, size_bytes, file_size, checksum, width, height, duration_ms, duration)
         VALUES
           ($1, $2, $3, $4, $5, 'ready', 'ready', $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id, video_url, thumbnail_url`,
        [
          mediaUuid,
          mediaUserUuid,
          mediaUuid,
          videoUrl,
          thumbnailUrl,
          mimeForRow,
          actualSizeBytes,
          actualSizeBytes,
          cleanChecksum,
          parsedWidth,
          parsedHeight,
          Math.round(parsedDuration),
          roundedDurationSec,
        ]
      );

      const insertedMedia = mediaInsertRes.rows[0] || {
        id: mediaUuid,
        video_url: videoUrl,
        thumbnail_url: thumbnailUrl,
      };

      await pool.query(
        `UPDATE upload_sessions
         SET status = 'complete',
             media_id = $1,
             chunks_done = $2,
             storage_url = $3,
             updated_at = NOW()
         WHERE public_id = $4 AND user_id = $5`,
        [insertedMedia.id, chunksTotal, insertedMedia.video_url, publicId, userId]
      );

      await fs.promises.rm(sessionDir, { recursive: true, force: true }).catch(() => {});

      return res.status(200).json({
        mediaId: insertedMedia.id,
        videoUrl: normalizeReturnedMediaUrl(insertedMedia.video_url) || videoUrl,
        thumbnailUrl: normalizeReturnedMediaUrl(insertedMedia.thumbnail_url) || thumbnailUrl,
      });
    } catch (err) {
      console.error('Complete upload error:', err);
      return res.status(500).json({
        success: false,
        code: 'SERVER_ERROR',
        error: 'Failed to complete upload',
      });
    }
  });

  // ───────────────────────────────────────────────────────────────
  // 4. GET /api/upload/:publicId/status
  // ───────────────────────────────────────────────────────────────
  router.get('/:publicId/status', auth, async (req, res) => {
    const userId = requireAuthenticatedUser(req, res);
    if (!userId) return;

    const { publicId } = req.params;
    try {
      const session = await loadOwnedSession(publicId, userId, res);
      if (!session) return;

      let effectiveStatus = session.status;
      if (effectiveStatus === 'open' && session.expires_at && new Date(session.expires_at).getTime() <= now()) {
        effectiveStatus = 'expired';
        await pool.query(
          `UPDATE upload_sessions SET status = 'expired', updated_at = NOW() WHERE public_id = $1`,
          [publicId]
        ).catch(() => {});
      }

      return res.status(200).json({
        status: effectiveStatus,
        chunksDone: Number(session.chunks_done || 0),
        chunksTotal: Number(session.chunks_total || 0),
        expiresAt: session.expires_at,
      });
    } catch (err) {
      console.error('Upload status error:', err);
      return res.status(500).json({
        success: false,
        code: 'SERVER_ERROR',
        error: 'Failed to get upload status',
      });
    }
  });

  // ───────────────────────────────────────────────────────────────
  // 5. POST /api/upload/:publicId/cancel
  // ───────────────────────────────────────────────────────────────
  router.post('/:publicId/cancel', auth, async (req, res) => {
    const userId = requireAuthenticatedUser(req, res);
    if (!userId) return;

    const { publicId } = req.params;
    try {
      const session = await loadOwnedSession(publicId, userId, res);
      if (!session) return;

      if (session.status === 'complete') {
        return res.status(409).json({
          success: false,
          code: 'ALREADY_COMPLETE',
          error: 'Completed upload session cannot be aborted',
        });
      }

      const sessionDir = path.join(uploadDir, publicId);
      await fs.promises.rm(sessionDir, { recursive: true, force: true });

      await pool.query(
        `UPDATE upload_sessions
         SET status = 'aborted', updated_at = NOW()
         WHERE public_id = $1 AND user_id = $2`,
        [publicId, userId]
      );

      return res.status(200).json({
        status: 'aborted',
        publicId,
      });
    } catch (err) {
      console.error('Upload cancel error:', err);
      return res.status(500).json({
        success: false,
        code: 'SERVER_ERROR',
        error: 'Failed to cancel upload',
      });
    }
  });

  // Route-local payload size error handler (express.raw limit)
  router.use((err, req, res, next) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413)) {
      return res.status(413).json({
        success: false,
        code: 'CHUNK_TOO_LARGE',
        error: 'Chunk exceeds 5MB limit',
      });
    }
    return next(err);
  });

  return router;
}

module.exports = {
  createChunkedUploadRouter,
  createInMemoryUploadRateLimiter,
  toMediaUserUuid,
  resolveMaxFileBytes,
  resolveMaxDurationMs,
  MAX_FILE_BYTES,
  DEFAULT_MAX_FILE_BYTES,
  CHUNK_SIZE_BYTES,
  MAX_DURATION_MS,
  DEFAULT_MAX_DURATION_MS,
  MAX_OPEN_SESSIONS,
  MAX_UPLOADS_PER_MINUTE,
  MAX_UPLOADS_PER_DAY,
};

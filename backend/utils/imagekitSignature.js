'use strict';

const crypto = require('crypto');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { logger } = require('./logger');

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;  // 10 MB
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB
const SIGNATURE_TTL_SECONDS = 600;         // 10 minutes
const ALLOWED_SIGNATURE_FIELDS = new Set(['fileName', 'fileType', 'fileSize']);

const PRODUCTION_SIGNATURE_ORIGINS = new Set([
  'https://drandee.in',
  'https://www.drandee.in',
]);

const signatureRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) =>
    req.auth?.userId ? `sig_user_${req.auth.userId}` : `sig_ip_${ipKeyGenerator(req.ip)}`,
  message: {
    success: false,
    error: 'Too many upload signature requests. Please try again later.',
  },
});

function signatureCorsGuard(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();

  const clean = String(origin).trim().replace(/\/+$/, '');
  const isProd = process.env.NODE_ENV === 'production';
  const allowed =
    PRODUCTION_SIGNATURE_ORIGINS.has(clean) ||
    (!isProd && clean === 'http://localhost:3000');

  if (!allowed) {
    logger.warn({ origin: clean }, 'Rejected upload signature origin');
    return res.status(403).json({
      success: false,
      error: 'Origin not permitted for upload signatures',
    });
  }

  res.setHeader('Access-Control-Allow-Origin', clean);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-ID');
  return next();
}

function createUploadSignatureHandler(pool) {
  return async (req, res) => {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        return res.status(401).json({ success: false, error: 'Authentication required' });
      }

      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ success: false, error: 'Invalid request body' });
      }

      const bodyKeys = Object.keys(req.body);
      const unexpectedKeys = bodyKeys.filter((k) => !ALLOWED_SIGNATURE_FIELDS.has(k));
      if (unexpectedKeys.length > 0) {
        return res.status(400).json({
          success: false,
          error: 'Unexpected fields in request',
        });
      }

      const { fileName, fileType, fileSize } = req.body;

      if (typeof fileType !== 'string' || !ALLOWED_UPLOAD_MIME_TYPES.has(fileType)) {
        return res.status(400).json({
          success: false,
          error: 'Unsupported fileType. Allowed: image/jpeg, image/png, image/webp, video/mp4, video/webm',
        });
      }

      const numericSize = Number(fileSize);
      if (!Number.isFinite(numericSize) || numericSize <= 0 || !Number.isInteger(numericSize)) {
        return res.status(400).json({
          success: false,
          error: 'fileSize must be a positive integer in bytes',
        });
      }

      const maxBytes = fileType.startsWith('image/') ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
      if (numericSize > maxBytes) {
        const maxMb = Math.round(maxBytes / (1024 * 1024));
        return res.status(400).json({
          success: false,
          error: `File size exceeds ${maxMb}MB limit for ${fileType.startsWith('image/') ? 'images' : 'videos'}`,
        });
      }

      if (fileName !== undefined && (typeof fileName !== 'string' || fileName.trim().length === 0 || fileName.length > 255)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid fileName',
        });
      }

      // Check account status before signing upload
      const userResult = await pool.query(
        'SELECT id, account_status, is_deleted FROM users WHERE id = $1 LIMIT 1',
        [userId]
      );
      if (userResult.rows.length === 0) {
        return res.status(403).json({ success: false, error: 'Account not permitted to upload' });
      }
      const userRow = userResult.rows[0];
      if (userRow.is_deleted === true || (userRow.account_status && userRow.account_status !== 'ACTIVE')) {
        return res.status(403).json({ success: false, error: 'Account is not allowed to upload' });
      }

      const publicKey = process.env.IMAGEKIT_PUBLIC_KEY;
      const privateKey = process.env.IMAGEKIT_PRIVATE_KEY;
      const urlEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || '').trim();
      if (!publicKey || !privateKey) {
        return res.status(503).json({ success: false, error: 'Media service not configured' });
      }

      const token = crypto.randomBytes(16).toString('hex');
      const expire = Math.floor(Date.now() / 1000) + SIGNATURE_TTL_SECONDS;
      const signature = crypto
        .createHmac('sha1', privateKey)
        .update(`${token}${expire}`)
        .digest('hex');
      const folder = `/drandee/uploads/${userId}`;

      return res.json({
        success: true,
        token,
        signature,
        expire,
        publicKey,
        folder,
        urlEndpoint: urlEndpoint || undefined,
      });
    } catch (error) {
      logger.error({ err: error.message }, 'Upload signature generation failed');
      return res.status(500).json({
        success: false,
        error: 'Failed to generate upload signature',
      });
    }
  };
}

async function verifyImageKitFileIfConfigured(imagekitInstance, fileId) {
  if (!imagekitInstance || !fileId) return { verified: true, skipped: true };
  try {
    const details = await imagekitInstance.getFileDetails(String(fileId));
    return { verified: Boolean(details && details.fileId), details };
  } catch (err) {
    logger.warn({ err: err.message, fileId }, 'ImageKit file verification failed');
    return { verified: false };
  }
}

function isVerifiedImageKitUrl(rawUrl, configuredEndpoint = process.env.IMAGEKIT_URL_ENDPOINT) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /^blob:/i.test(trimmed) || /^data:/i.test(trimmed)) return false;

  const normalizedEndpoint = String(configuredEndpoint || 'https://ik.imagekit.io/mkjqoslei/').trim();
  try {
    const parsedUrl = new URL(trimmed);
    const parsedEndpoint = new URL(normalizedEndpoint);
    if (parsedUrl.protocol !== 'https:') return false;
    if (parsedUrl.origin !== parsedEndpoint.origin) return false;
    const basePath = parsedEndpoint.pathname.replace(/\/+$/, '') + '/';
    return parsedUrl.pathname.startsWith(basePath) && parsedUrl.pathname.length > basePath.length;
  } catch {
    return false;
  }
}

function isLegacyOrLocalUploadUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  return /^\/?uploads\//i.test(trimmed) ||
    /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(trimmed) ||
    /^https?:\/\/(?:www\.)?drandee\.(?:in|onrender\.com)\/uploads\//i.test(trimmed) ||
    /^blob:/i.test(trimmed);
}

module.exports = {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  SIGNATURE_TTL_SECONDS,
  signatureRateLimiter,
  signatureCorsGuard,
  createUploadSignatureHandler,
  verifyImageKitFileIfConfigured,
  isVerifiedImageKitUrl,
  isLegacyOrLocalUploadUrl,
};

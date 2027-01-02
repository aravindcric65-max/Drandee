const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const crypto = require('crypto');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const authMiddleware = require('../middleware/auth');
const { normalizeMediaUrl } = require('../utils/mediaUrl');
const { createChunkedUploadRouter } = require('./chunkedUpload');
const { verifyImageBuffer } = require('../utils/magicBytes');
const {
  isVerifiedImageKitUrl,
  isLegacyOrLocalUploadUrl,
  verifyImageKitFileIfConfigured,
} = require('../utils/imagekitSignature');

// Ensure uploads directory exists only outside production (Render disk is ephemeral)
const uploadDir = path.join(__dirname, '../uploads');
if (process.env.NODE_ENV !== 'production' && !fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

function rejectLocalUploadInProduction(req, res, next) {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  }
  return next();
}

const SAFE_UPLOAD_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.webm', '.mov']);
const ALLOWED_AVATAR_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;  // 5 MB
const MAX_CHUNK_BYTES = 10 * 1024 * 1024;  // 10 MB

function getSafeExtension(filename, fallback = '.bin') {
  const raw = path.extname(String(filename || '')).toLowerCase();
  return SAFE_UPLOAD_EXTENSIONS.has(raw) ? raw : fallback;
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const ext = getSafeExtension(file.originalname, '.bin');
    cb(null, Date.now() + '-' + Math.round(Math.random() * 1E9) + ext);
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100 MB cap
    files: 1,
  },
});

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AVATAR_BYTES, files: 1 },
  fileFilter(req, file, cb) {
    if (ALLOWED_AVATAR_MIME_TYPES.has(file.mimetype)) return cb(null, true);
    return cb(new Error('Invalid avatar format. Allowed: JPEG, PNG, WebP.'));
  },
});

function detectMimeFromBuffer(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return 'image/webp'; // RIFF
  return null;
}

module.exports = (pool) => {
router.use(createChunkedUploadRouter(pool));

// ═════════════════════════════════════════════════════════
// HELPER: Normalize content type to canonical form
// ═════════════════════════════════════════════════════════
function normalizeContentType(mimeType, postType) {
  const pType = String(postType || '').toLowerCase();
  if (pType === 'carousel') return 'carousel';
  if (pType === 'text' || pType === 'discussion') return 'text';
  
  if (mimeType?.startsWith('video/')) return 'video';
  if (mimeType?.startsWith('image/')) return 'image';
  
  if (pType === 'video' || pType === 'reel') return 'video';
  if (pType === 'photo' || pType === 'image') return 'image';
  
  return 'text'; // fallback
}

// ═════════════════════════════════════════════════════════
// 1. CREATE UPLOAD SESSION
// ═════════════════════════════════════════════════════════

// Avatar Upload → ImageKit (in-memory, no disk write)
router.post('/avatar', authMiddleware, avatarUpload.single('avatar'), async (req, res) => {
  try {
    const userId = req.auth.userId;
    if (!userId) {
      return res.status(401).json({ success: false, error: { message: 'Authentication required' } });
    }
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ success: false, error: { message: 'No image uploaded' } });
    }

    // Strict magic-byte + polyglot + EXIF-stripping validation
    const imgCheck = verifyImageBuffer(req.file.buffer, req.file.mimetype, {
      maxBytes: MAX_AVATAR_BYTES,
      stripExif: true,
    });
    if (!imgCheck.ok) {
      return res.status(400).json({ success: false, error: { message: imgCheck.error || 'Invalid file format. Please upload a JPEG, PNG, or WebP image.' } });
    }
    const detectedMime = imgCheck.mime;

    // Size guard (multer limit handles most cases; this is belt-and-suspenders)
    if (req.file.size > MAX_AVATAR_BYTES) {
      return res.status(400).json({ success: false, error: { message: `Avatar must be under ${MAX_AVATAR_BYTES / (1024 * 1024)}MB.` } });
    }

    const imagekit = require('../config/imagekit');
    const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[detectedMime] || '.jpg';
    const fileName = `avatar_${userId}_${Date.now()}${ext}`;

    const result = await imagekit.upload({
      file: imgCheck.cleanBuffer,
      fileName,
      folder: '/drandee/avatars',
      useUniqueFileName: false,
      tags: [`user_${userId}`, 'avatar'],
    });

    return res.json({ success: true, url: result.url });
  } catch (error) {
    console.error('Avatar upload error:', error);
    res.status(500).json({ success: false, error: { message: 'Server error during avatar upload' } });
  }
});

router.post('/session', authMiddleware, async (req, res) => {
  const { mediaType, fileName, fileSize } = req.body;
  const userId = req.auth.userId; // From auth middleware
  
  // Validate authentication
  if (!userId) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' }
    });
  }
  
  // Validate input
  if (!mediaType || !fileName) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_INPUT', message: 'mediaType and fileName are required' }
    });
  }
  
    // Validate file size (max 100MB, positive integer when provided)
    const MAX_FILE_SIZE = 100 * 1024 * 1024;
    if (fileSize !== undefined && (!Number.isFinite(Number(fileSize)) || Number(fileSize) <= 0 || Number(fileSize) > MAX_FILE_SIZE)) {
      return res.status(400).json({
        success: false,
        error: { code: 'FILE_TOO_LARGE', message: 'File size must be between 1 byte and 100MB' }
      });
    }
  
  // Validate media type
  const ALLOWED_MEDIA_TYPES = [
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'image/jpeg',
    'image/png',
    'image/webp'
  ];
  
  if (!ALLOWED_MEDIA_TYPES.includes(mediaType)) {
    return res.status(400).json({
      success: false,
      error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported media type' }
    });
  }
  
  try {
    // Generate unique session ID
    const sessionId = crypto.randomUUID();
    
    // Generate storage key
    const ext = fileName.split('.').pop();
    const timestamp = Date.now();
    const storageKey = `uploads/${userId}/${timestamp}_${sessionId}.${ext}`;
    
    // Create upload session in database
    const result = await pool.query(
      `INSERT INTO upload_sessions 
       (id, user_id, status, media_type, file_name, file_size, storage_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, status, created_at, updated_at, expires_at`,
      [sessionId, userId, 'created', mediaType, fileName, fileSize, storageKey]
    );
    
    // Return upload target metadata (direct ImageKit in production, optional local dev fallback)
    const uploadUrl = await generatePresignedUrl(storageKey, mediaType, fileSize);
    const uploadMode = process.env.NODE_ENV === 'production' || Boolean(process.env.IMAGEKIT_PUBLIC_KEY)
      ? 'imagekit'
      : 'local';

    res.json({
      success: true,
      data: {
        sessionId,
        uploadMode,
        uploadUrl,
        storageKey,
        expiresAt: result.rows[0].expires_at,
        maxFileSize: MAX_FILE_SIZE,
        allowedTypes: ALLOWED_MEDIA_TYPES
      }
    });
  } catch (error) {
    console.error('Error creating upload session:', error);
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to create upload session' }
    });
  }
});

// ═════════════════════════════════════════════════════════
// 2. GET UPLOAD SESSION STATUS
// ═════════════════════════════════════════════════════════

router.get('/session/:sessionId/status', authMiddleware, async (req, res) => {
  const { sessionId } = req.params;
  const userId = req.auth.userId;
  
  if (!userId) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' }
    });
  }
  
  try {
    const result = await pool.query(
      'SELECT id, status, media_type, file_name, file_size, storage_url, processing_metadata, error_message, created_at, updated_at FROM upload_sessions WHERE id = $1 AND user_id = $2',
      [sessionId, userId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Upload session not found' }
      });
    }
    
    res.json({
      success: true,
      data: result.rows[0]
    });
  } catch (error) {
    console.error('Error getting session status:', error);
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to get session status' }
    });
  }
});

// ═════════════════════════════════════════════════════════
// 2.5. UPLOAD MEDIA TO LOCAL STORAGE (DEV ONLY)
// ═════════════════════════════════════════════════════════

router.post('/local/:sessionId', rejectLocalUploadInProduction, authMiddleware, upload.single('file'), async (req, res) => {
  const { sessionId } = req.params;
  const userId = req.auth.userId;
  const file = req.file;
  
  if (!userId) {
    return res.status(401).json({ success: false, error: { message: 'Authentication required' } });
  }
  if (!file) {
    return res.status(400).json({ success: false, error: { message: 'No file uploaded' } });
  }

  try {
    const result = await pool.query('SELECT * FROM upload_sessions WHERE id = $1 AND user_id = $2', [sessionId, userId]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: { message: 'Session not found' } });
    
    const storageUrl = normalizeMediaUrl(`/uploads/${file.filename}`);
    
    await pool.query(
      'UPDATE upload_sessions SET status = $1, storage_url = $2, updated_at = NOW() WHERE id = $3',
      ['ready', storageUrl, sessionId]
    );

    res.json({ success: true, data: { storageUrl, filename: file.filename } });
  } catch (error) {
    console.error('Error during local upload:', error);
    res.status(500).json({ success: false, error: { message: 'Upload failed' } });
  }
});

// ═════════════════════════════════════════════════════════
// 2.6. CHUNKED MEDIA UPLOAD
// ═════════════════════════════════════════════════════════

router.post('/chunk/:sessionId', rejectLocalUploadInProduction, authMiddleware, upload.single('chunk'), async (req, res) => {
  const { sessionId } = req.params;
  const { chunkIndex, totalChunks, fileName } = req.body;
  const userId = req.auth.userId;
  const file = req.file;
  
  if (!userId) {
    return res.status(401).json({ success: false, error: { message: 'Authentication required' } });
  }
  if (!file) {
    return res.status(400).json({ success: false, error: { message: 'No chunk uploaded' } });
  }

  const cIdx = Number(chunkIndex);
  const tChunks = Number(totalChunks);
  if (
    !Number.isInteger(cIdx) ||
    !Number.isInteger(tChunks) ||
    tChunks < 1 ||
    tChunks > 100 ||
    cIdx < 0 ||
    cIdx >= tChunks
  ) {
    await fs.promises.unlink(file.path).catch(() => {});
    return res.status(400).json({ success: false, error: { message: 'Invalid chunk index or count' } });
  }

  if (file.size > MAX_CHUNK_BYTES) {
    await fs.promises.unlink(file.path).catch(() => {});
    return res.status(400).json({ success: false, error: { message: 'Chunk exceeds 10MB limit' } });
  }

  try {
    const result = await pool.query('SELECT * FROM upload_sessions WHERE id = $1 AND user_id = $2', [sessionId, userId]);
    if (result.rows.length === 0) {
      await fs.promises.unlink(file.path).catch(() => {});
      return res.status(404).json({ success: false, error: { message: 'Session not found' } });
    }
    
    // Move chunk to a specific file (validated integer index prevents path traversal)
    const chunkPath = path.join(uploadDir, `${sessionId}_chunk_${cIdx}`);
    await fs.promises.rename(file.path, chunkPath);

    // If it's the last chunk, merge them
    if (cIdx === tChunks - 1) {
      const ext = getSafeExtension(fileName, '.mp4');
      const finalFilename = `${Date.now()}-${sessionId}${ext}`;
      const finalPath = path.join(uploadDir, finalFilename);
      
      const writeStream = fs.createWriteStream(finalPath);
      for (let i = 0; i < tChunks; i++) {
        const cp = path.join(uploadDir, `${sessionId}_chunk_${i}`);
        try {
          await fs.promises.access(cp);
        } catch {
          throw new Error(`Missing chunk ${i}`);
        }
        const data = await fs.promises.readFile(cp);
        writeStream.write(data);
        await fs.promises.unlink(cp).catch(() => {}); // Clean up chunk
      }
      writeStream.end();

      const storageUrl = normalizeMediaUrl(`/uploads/${finalFilename}`);
      
      await pool.query(
        'UPDATE upload_sessions SET status = $1, storage_url = $2, updated_at = NOW() WHERE id = $3',
        ['uploading', storageUrl, sessionId]
      );

      return res.json({ success: true, data: { storageUrl, filename: finalFilename, completed: true } });
    }

    res.json({ success: true, data: { chunkIndex, completed: false } });
  } catch (error) {
    console.error('Error during chunk upload:', error);
    res.status(500).json({ success: false, error: { message: 'Chunk upload failed' } });
  }
});

// ═════════════════════════════════════════════════════════
// 3. COMPLETE UPLOAD (after media uploaded to storage)
// ═════════════════════════════════════════════════════════

router.post('/session/:sessionId/complete', authMiddleware, async (req, res) => {
  const { sessionId } = req.params;
  const { processingMetadata, storageUrl, fileId } = req.body;
  const userId = req.auth.userId;
  
  if (!userId) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' }
    });
  }
  
  try {
    // Verify session ownership
    const sessionResult = await pool.query(
      'SELECT * FROM upload_sessions WHERE id = $1 AND user_id = $2',
      [sessionId, userId]
    );
    
    if (sessionResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Upload session not found' }
      });
    }
    
    const session = sessionResult.rows[0];
    
    // Validate session status
    if (session.status !== 'created' && session.status !== 'uploading' && session.status !== 'ready') {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_STATUS', message: 'Upload session is not in valid state' }
      });
    }

    const effectiveStorageUrl = (typeof storageUrl === 'string' && storageUrl.trim())
      ? storageUrl.trim()
      : session.storage_url;

    const isIkUrl = isVerifiedImageKitUrl(effectiveStorageUrl);

    if (!effectiveStorageUrl || isLegacyOrLocalUploadUrl(effectiveStorageUrl)) {
      if (process.env.NODE_ENV === 'production' || !effectiveStorageUrl || /^blob:/i.test(effectiveStorageUrl)) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_MEDIA_URL', message: 'Media must be uploaded to persistent storage.' }
        });
      }
    }

    // Any client-supplied external URL must belong to our configured ImageKit endpoint
    if (typeof storageUrl === 'string' && storageUrl.trim() && !isIkUrl) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_MEDIA_URL', message: 'Invalid media storage URL' }
      });
    }

    if (fileId && process.env.IMAGEKIT_PUBLIC_KEY && process.env.IMAGEKIT_PRIVATE_KEY && process.env.IMAGEKIT_URL_ENDPOINT) {
      const imagekit = require('../config/imagekit');
      const verification = await verifyImageKitFileIfConfigured(imagekit, fileId);
      if (!verification.verified) {
        return res.status(400).json({
          success: false,
          error: { code: 'UNVERIFIED_MEDIA', message: 'Uploaded media file could not be verified' }
        });
      }
    }

    const rawMeta = processingMetadata && typeof processingMetadata === 'object' ? { ...processingMetadata } : {};
    if (rawMeta.thumbnailUrl && (!isVerifiedImageKitUrl(rawMeta.thumbnailUrl) && (process.env.NODE_ENV === 'production' || isLegacyOrLocalUploadUrl(rawMeta.thumbnailUrl)))) {
      rawMeta.thumbnailUrl = null;
    }

    const finalNormalizedUrl = isIkUrl ? effectiveStorageUrl : normalizeMediaUrl(effectiveStorageUrl);
    const nextStatus = isIkUrl ? 'ready' : 'processing';

    await pool.query(
      `UPDATE upload_sessions 
       SET status = $1,
           storage_url = $2,
           processing_metadata = $3,
           updated_at = NOW()
       WHERE id = $4`,
      [nextStatus, finalNormalizedUrl, JSON.stringify(rawMeta), sessionId]
    );

    if (!isIkUrl) {
      const { addJob } = require('../worker.js');
      addJob('transcode_video', { sessionId, userId });
    }
    
    res.json({
      success: true,
      data: {
        sessionId,
        status: nextStatus,
        storageUrl: finalNormalizedUrl,
        thumbnailUrl: normalizeMediaUrl(rawMeta?.thumbnailUrl),
        duration: rawMeta?.duration,
        dimensions: rawMeta?.dimensions,
        aspectRatio: rawMeta?.aspectRatio
      }
    });
  } catch (error) {
    console.error('Error completing upload:', error);
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to complete upload' }
    });
  }
});

// ═════════════════════════════════════════════════════════
// 4. CREATE POST
// ═════════════════════════════════════════════════════════

router.post('/posts', authMiddleware, async (req, res) => {
  const {
    sessionId,
    type,
    caption,
    hashtags,
    visibility,
    locationContext
  } = req.body;
  
  const userId = req.auth.userId;
  
  // Validate authentication
  if (!userId) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' }
    });
  }
  
  // Validate input
  if (!type) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_INPUT', message: 'type is required' }
    });
  }

  // Text posts do not have a binary file upload session
  if (type !== 'text' && type !== 'discussion' && !sessionId) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_INPUT', message: 'sessionId is required for media posts' }
    });
  }
  
  // Validate content type — accepts both legacy ('photo', 'discussion', 'reel') and canonical forms
  const ALLOWED_TYPES = ['video', 'reel', 'image', 'photo', 'carousel', 'text', 'discussion'];
  if (!ALLOWED_TYPES.includes(type)) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_TYPE', message: 'Invalid content type' }
    });
  }
  
  // Validate caption for text posts and length for all posts
  const trimmedCaption = typeof caption === 'string' ? caption.trim() : '';
  if ((type === 'text' || type === 'discussion') && !trimmedCaption) {
    return res.status(400).json({
      success: false,
      error: { code: 'CAPTION_REQUIRED', message: 'Text post content cannot be empty' }
    });
  }
  if (trimmedCaption.length > 2000) {
    return res.status(400).json({
      success: false,
      error: { code: 'CAPTION_TOO_LONG', message: 'Caption must be less than 2000 characters' }
    });
  }

  // Normalize tags (remove #, trim, lowercase, unique)
  let normalizedTags = [];
  if (Array.isArray(hashtags) && hashtags.length > 0) {
    normalizedTags = [...new Set(
      hashtags
        .filter(tag => typeof tag === 'string')
        .map(tag => tag.replace(/^#+/, '').trim().toLowerCase())
        .filter(tag => tag.length > 0)
    )];
  }
  // Fallback: extract hashtags from caption text if no explicit tags provided
  if (normalizedTags.length === 0 && caption) {
    const extracted = (caption.match(/#([a-zA-Z0-9_]+)/g) || [])
      .map(t => t.replace('#', '').toLowerCase());
    normalizedTags = [...new Set(extracted)].slice(0, 30); // max 30 tags
  }
  
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    let content = {
      videoUrl: null,
      imageUrl: null,
      thumbnailUrl: null,
      duration: null,
      aspectRatio: '1:1',
      dimensions: null,
      images: null
    };

    if (type !== 'text' && type !== 'discussion') {
      // Verify upload session
      const sessionResult = await client.query(
        'SELECT * FROM upload_sessions WHERE id = $1 AND user_id = $2 AND status = $3',
        [sessionId, userId, 'ready']
      );
      
      if (sessionResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_SESSION', message: 'Upload session not found or not ready' }
        });
      }
      
      const session = sessionResult.rows[0];
      if (process.env.NODE_ENV === 'production' && !isVerifiedImageKitUrl(session.storage_url)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_MEDIA_URL', message: 'Post media must be stored on ImageKit.' }
        });
      }

      content = {
        videoUrl: session.media_type.startsWith('video') ? session.storage_url : null,
        imageUrl: session.media_type.startsWith('image') ? session.storage_url : null,
        thumbnailUrl: session.processing_metadata?.thumbnailUrl,
        duration: session.processing_metadata?.duration,
        aspectRatio: session.processing_metadata?.aspectRatio || '9:16',
        dimensions: session.processing_metadata?.dimensions,
        images: session.processing_metadata?.images || null // For carousel
      };
    }
    
    // Fetch full creator details to return a complete post object and for the insert
    const creatorResult = await client.query(
      'SELECT id, username, name, profile_pic, identity_level FROM users WHERE id = $1',
      [userId]
    );
    const creator = creatorResult.rows[0];
    if (!creator) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        success: false,
        error: { code: 'USER_NOT_FOUND', message: 'Creator account not found' }
      });
    }
    
    // Determine canonical content_type
    let canonicalContentType = 'text';
    if (type !== 'text' && type !== 'discussion' && sessionId) {
      const sessionResult = await client.query('SELECT media_type FROM upload_sessions WHERE id = $1', [sessionId]);
      if (sessionResult.rows.length > 0) {
        canonicalContentType = normalizeContentType(sessionResult.rows[0].media_type, type);
      }
    } else {
      canonicalContentType = normalizeContentType(null, type);
    }
    
    // Get moderation status from environment or default to 'approved' for dev
    const moderationStatus = process.env.DEFAULT_POST_MODERATION_STATUS || 'approved';

    // Create canonical post (matches actual Neon DB schema)
    const postResult = await client.query(
      `INSERT INTO posts 
       (user_id, creator_id, creator_name, type, content_type, caption, tags, video_url, image_url, region, moderation_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        userId,
        userId,
        creator.name || creator.username || 'User',
        type,
        canonicalContentType,
        trimmedCaption || null,
        normalizedTags,
        content?.videoUrl ? normalizeMediaUrl(content.videoUrl) : null,
        content?.imageUrl ? normalizeMediaUrl(content.imageUrl) : null,
        'local',
        moderationStatus
      ]
    );
    
    const post = postResult.rows[0];
    
    // Mark session as used if applicable
    if (type !== 'text' && type !== 'discussion') {
      await client.query(
        'UPDATE upload_sessions SET status = $1 WHERE id = $2',
        ['used', sessionId]
      );
    }
    
    await client.query('COMMIT');

    try {
      require('./niches').invalidateNicheScoreCache();
    } catch (_) {}

    const { formatPost } = require('../models/postModel');
    const formattedPost = formatPost({
      ...post,
      thumbnail_url: content?.thumbnailUrl || null,
      creator_username: creator.username,
      creator_display_name: creator.name,
      creator_avatar: creator.profile_pic,
      creator_identity_level: creator.identity_level
    });
    
    res.json({
      success: true,
      data: formattedPost
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error creating post [DETAILED]:', error);
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to create post' }
    });
  } finally {
    client.release();
  }
});

// ═════════════════════════════════════════════════════════
// 5. UPDATE POST
// ═════════════════════════════════════════════════════════

router.patch('/posts/:postId', authMiddleware, async (req, res) => {
  const { postId } = req.params;
  const { caption, hashtags, visibility, locationContext } = req.body;
  const userId = req.auth.userId;
  
  if (!userId) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' }
    });
  }
  
  try {
    // Verify post ownership
    const postResult = await pool.query(
      'SELECT * FROM posts WHERE id = $1 AND user_id = $2',
      [postId, userId]
    );
    
    if (postResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Post not found' }
      });
    }
    
    // Build update fields
    const updates = [];
    const values = [];
    let paramIndex = 1;
    
    if (caption !== undefined) {
      updates.push(`caption = $${paramIndex++}`);
      values.push(caption);
    }
    
    if (hashtags !== undefined) {
      updates.push(`hashtags = $${paramIndex++}`);
      values.push(hashtags);
    }
    
    if (visibility !== undefined) {
      updates.push(`visibility = $${paramIndex++}`);
      values.push(visibility);
    }
    
    if (locationContext !== undefined) {
      updates.push(`location_context = $${paramIndex++}`);
      values.push(locationContext ? JSON.stringify(locationContext) : null);
    }
    
    updates.push(`updated_at = NOW()`);
    values.push(postId, userId);
    
    const updateQuery = `
      UPDATE posts 
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex++} AND user_id = $${paramIndex}
      RETURNING id, caption, hashtags, visibility, location_context, updated_at
    `;
    
    const result = await pool.query(updateQuery, values);
    
    res.json({
      success: true,
      data: result.rows[0]
    });
  } catch (error) {
    console.error('Error updating post:', error);
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to update post' }
    });
  }
});

// ═════════════════════════════════════════════════════════
// 6. DELETE POST
// ═════════════════════════════════════════════════════════

router.delete('/posts/:postId', authMiddleware, async (req, res) => {
  const { postId } = req.params;
  const userId = req.auth.userId;
  
  if (!userId) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' }
    });
  }
  
  try {
    // Soft delete - update status to removed
    const result = await pool.query(
      `UPDATE posts 
       SET status = $1, updated_at = NOW()
       WHERE id = $2 AND user_id = $3
       RETURNING id`,
      ['removed', postId, userId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Post not found' }
      });
    }
    
    res.json({
      success: true,
      message: 'Post deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting post:', error);
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to delete post' }
    });
  }
});

// ═════════════════════════════════════════════════════════
// HELPER: Determine distribution eligibility
// ═════════════════════════════════════════════════════════

function determineDistributionEligibility(type, locationContext, visibility) {
  const distribution = {
    home: true,
    following: true,
    reels: false,
    local: false
  };
  
  // Video can go to Reels
  if (type === 'video') {
    distribution.reels = true;
  }
  
  // Location context enables Local (only for public posts)
  if (locationContext && visibility === 'public') {
    distribution.local = true;
  }
  
  // Text/Discussion always eligible for Home
  if (type === 'text' || type === 'discussion') {
    distribution.home = true;
  }
  
  // Private posts only visible to followers
  if (visibility === 'private') {
    distribution.home = false;
    distribution.reels = false;
    distribution.local = false;
  }
  
  return distribution;
}

// ═════════════════════════════════════════════════════════
// HELPER: Generate presigned URL (placeholder)
// ═════════════════════════════════════════════════════════

async function generatePresignedUrl(storageKey, mediaType, fileSize) {
  if (process.env.NODE_ENV === 'production' || process.env.IMAGEKIT_PUBLIC_KEY) {
    return '/api/upload/signature';
  }
  const sessionId = storageKey.split('_').pop().split('.')[0];
  const baseUrl = (process.env.BASE_URL || '').replace(/\/+$/, '');
  return `${baseUrl}/api/upload/local/${sessionId}`;
}

// ═════════════════════════════════════════════════════════
// HELPER: Get public URL (placeholder)
// ═════════════════════════════════════════════════════════

async function getPublicUrl(storageKey) {
  // TODO: Replace with your actual CDN URL
  const cdnUrl = process.env.CDN_URL || 'https://cdn.drandee.in';
  return `${cdnUrl}/${storageKey}`;
}

// ═════════════════════════════════════════════════════════
// ERROR HANDLING MIDDLEWARE
// ═════════════════════════════════════════════════════════

router.use((err, req, res, next) => {
  console.error('Upload route error:', err);

  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the allowed size limit.'
        : err.message || 'Invalid file upload';
    return res.status(400).json({
      success: false,
      error: { code: err.code || 'UPLOAD_ERROR', message },
    });
  }

  if (err && typeof err.message === 'string' && err.message.startsWith('Invalid avatar format')) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_FILE_TYPE', message: err.message },
    });
  }

  return res.status(500).json({
    success: false,
    error: {
      code: 'SERVER_ERROR',
      message: process.env.NODE_ENV === 'production'
        ? 'Something went wrong'
        : err.message,
    },
  });
});

  return router;
};
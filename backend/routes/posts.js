const express = require("express");
const crypto = require("crypto");
const authMiddleware = require("../middleware/auth");
const { createPost, getPostById, getPostsByCreator } = require("../models/postModel");
const { createPrivacyAudit } = require("../middleware/audit");
const { isVerifiedImageKitUrl, isLegacyOrLocalUploadUrl } = require("../utils/imagekitSignature");
const { createStorageAdapter } = require("../lib/storage");
const { toMediaUserUuid } = require("./chunkedUpload");
const {
  applyPrivateNoStore,
  getViewerFromReq,
  resolveOptionalViewer,
  canViewerSeeUser,
} = require("../utils/visibility");

function isVerifiedSupabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string" || !process.env.SUPABASE_URL) return false;
  try {
    const parsedUrl = new URL(rawUrl.trim());
    const parsedSupa = new URL(process.env.SUPABASE_URL.trim());
    return (
      parsedUrl.protocol === "https:" &&
      parsedUrl.origin === parsedSupa.origin &&
      parsedUrl.pathname.startsWith("/storage/v1/object/public/")
    );
  } catch {
    return false;
  }
}

const ALLOWED_REGIONS = new Set([
  "local",
  "state",
  "national",
  "global",
]);

const isValidHttpUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

module.exports = (pool) => {
  const router = express.Router();

  router.post("/", authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      const {
        videoUrl,
        video_url,
        imageUrl,
        image_url,
        imageDataUrl,
        thumbnailUrl,
        thumbnail_url,
        type,
        caption,
        tags,
        overlayText,
        textPosition,
        startTime,
        endTime,
        region,
        visibility,
        category,
        allowComments,
        commentsEnabled,
        allowReuse,
        reuseEnabled,
        width,
        height,
        aspectRatio,
        shareToReels,
      } = req.body;

      let resolvedVideoUrl = typeof (videoUrl || video_url) === "string" ? (videoUrl || video_url).trim() : null;
      let resolvedImageUrl = typeof (imageUrl || image_url) === "string" ? (imageUrl || image_url).trim() : null;
      const resolvedThumbUrl = typeof (thumbnailUrl || thumbnail_url) === "string" ? (thumbnailUrl || thumbnail_url).trim() : null;

      if (!resolvedVideoUrl && !resolvedImageUrl && typeof imageDataUrl === "string" && imageDataUrl.trim()) {
        const storage = createStorageAdapter();
        const uploadedPhoto = await storage.putThumb(imageDataUrl, {
          userId: toMediaUserUuid(userId),
          mediaUuid: crypto.randomUUID(),
        });
        resolvedImageUrl = uploadedPhoto?.url || null;
      }

      if (!resolvedVideoUrl && !resolvedImageUrl) {
        return res.status(400).json({
          success: false,
          error: "videoUrl or imageUrl is required",
        });
      }

      const primaryMediaUrl = resolvedVideoUrl || resolvedImageUrl;
      const isRelativeLocalDev = process.env.NODE_ENV !== "production" && primaryMediaUrl.startsWith("/media/");

      if (!isRelativeLocalDev && !isValidHttpUrl(primaryMediaUrl)) {
        return res.status(400).json({
          success: false,
          error: "Media URL must be a valid http or https URL",
        });
      }

      if (
        process.env.NODE_ENV === "production" &&
        (isLegacyOrLocalUploadUrl(primaryMediaUrl) ||
          (process.env.IMAGEKIT_URL_ENDPOINT &&
            !isVerifiedImageKitUrl(primaryMediaUrl) &&
            !isVerifiedSupabaseUrl(primaryMediaUrl)))
      ) {
        return res.status(400).json({
          success: false,
          error: "Media URL must be stored on verified cloud storage",
        });
      }

      const safeRegion = ALLOWED_REGIONS.has(region)
        ? region
        : "local";

      const safeCaption =
        typeof caption === "string"
          ? caption.trim().slice(0, 2000)
          : null;

      const userResult = await pool.query(
        "SELECT name FROM users WHERE id = $1",
        [userId]
      );

      if (userResult.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: "User not found",
        });
      }

      const numericWidth = Number(width) > 0 ? Math.round(Number(width)) : null;
      const numericHeight = Number(height) > 0 ? Math.round(Number(height)) : null;
      const computedRatio =
        numericWidth && numericHeight
          ? Number((numericWidth / numericHeight).toFixed(4))
          : Number.isFinite(Number(aspectRatio)) && Number(aspectRatio) > 0
          ? Number(aspectRatio)
          : null;

      const isPhoto = !resolvedVideoUrl && Boolean(resolvedImageUrl);
      const isPortraitVideo = !isPhoto && computedRatio !== null && computedRatio <= 0.8;
      const resolvedPostType = isPhoto
        ? "image"
        : type === "reel" || (isPortraitVideo && shareToReels !== false)
        ? "reel"
        : "video";

      const post = await createPost(pool, {
        creatorId: userId,
        creatorName: userResult.rows[0].name,
        videoUrl: resolvedVideoUrl,
        imageUrl: resolvedImageUrl,
        thumbnailUrl: resolvedThumbUrl || (isPhoto ? resolvedImageUrl : null),
        type: resolvedPostType,
        contentType: isPhoto ? "image" : "video",
        caption: safeCaption,
        tags: Array.isArray(tags) ? tags : [],
        overlayText,
        textPosition,
        startTime,
        endTime,
        region: safeRegion,
        visibility,
        category,
        commentsEnabled: commentsEnabled ?? allowComments ?? true,
        reuseEnabled: reuseEnabled ?? allowReuse ?? true,
        width: numericWidth,
        height: numericHeight,
        aspectRatio: computedRatio,
      });

      return res.status(201).json({ success: true, post });
    } catch (err) {
      console.error("Create post error:", err.message);

      return res.status(500).json({
        success: false,
        error: "Failed to create post",
      });
    }
  });

  // Public endpoint: optional auth — unauthenticated visitors can view public single posts (deep-links),
  // while deleted, moderated, protected, private, and blocked posts remain hidden.
  router.get("/:id", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const postId = parseInt(req.params.id, 10);

      if (!Number.isInteger(postId) || postId <= 0) {
        return res.status(400).json({
          success: false,
          error: "Invalid post ID",
        });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const post = await getPostById(pool, postId, viewer);

      if (!post) {
        return res.status(404).json({
          success: false,
          error: "Post not found",
        });
      }

      return res.json({ success: true, post });
    } catch (err) {
      console.error("Get post error:", err.message);

      return res.status(500).json({
        success: false,
        error: "Server error",
      });
    }
  });

  // Public endpoint: optional auth — unauthenticated visitors can view a public profile's posts.
  // Protected accounts and mutual block checks are enforced via visibility helper.
  router.get("/user/:userId", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const creatorId = parseInt(req.params.userId, 10);
      const limit = parseInt(req.query.limit, 10) || 20;

      if (!Number.isInteger(creatorId)) {
        return res.status(400).json({ success: false, error: "Invalid user ID" });
      }

      const viewer = await resolveOptionalViewer(req, pool);
      const vis = await canViewerSeeUser(pool, viewer, creatorId, { checkBlocks: true });
      if (vis.reason === "blocked" || vis.reason === "not_found") {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      if (!vis.allowed) {
        return res.json({ success: true, posts: [], isProtected: true });
      }

      const posts = await getPostsByCreator(pool, creatorId, viewer, limit);
      
      return res.json({ success: true, posts });
    } catch (err) {
      console.error("Get posts by creator error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  router.put("/:id/privacy", authMiddleware, createPrivacyAudit('privacy_update'), async (req, res) => {
    try {
      const postId = parseInt(req.params.id, 10);
      const userId = req.auth.userId;

      // Validate post ID
      if (!Number.isInteger(postId) || postId <= 0) {
        return res.status(400).json({ 
          success: false, 
          error: "Invalid post ID. Must be a positive integer." 
        });
      }

      const { hideRespectCount, hideShareCount, commentsEnabled, reuseEnabled, contentType } = req.body;
      
      // Validate request body structure
      if (!req.body || typeof req.body !== 'object') {
        return res.status(400).json({ 
          success: false, 
          error: "Request body must be a JSON object with privacy settings" 
        });
      }

      const updateFields = [];
      const updateValues = [];
      let paramCount = 1;

      // Validate and collect boolean fields
      if (typeof hideRespectCount === "boolean") {
        updateFields.push(`hide_respect_count = $${paramCount++}`);
        updateValues.push(hideRespectCount);
      } else if (hideRespectCount !== undefined) {
        return res.status(400).json({ 
          success: false, 
          error: "hideRespectCount must be a boolean value (true/false)" 
        });
      }

      if (typeof hideShareCount === "boolean") {
        updateFields.push(`hide_share_count = $${paramCount++}`);
        updateValues.push(hideShareCount);
      } else if (hideShareCount !== undefined) {
        return res.status(400).json({ 
          success: false, 
          error: "hideShareCount must be a boolean value (true/false)" 
        });
      }

      if (typeof commentsEnabled === "boolean") {
        updateFields.push(`comments_enabled = $${paramCount++}`);
        updateValues.push(commentsEnabled);
      } else if (commentsEnabled !== undefined) {
        return res.status(400).json({ 
          success: false, 
          error: "commentsEnabled must be a boolean value (true/false)" 
        });
      }

      if (typeof reuseEnabled === "boolean") {
        updateFields.push(`reuse_enabled = $${paramCount++}`);
        updateValues.push(reuseEnabled);
      } else if (reuseEnabled !== undefined) {
        return res.status(400).json({ 
          success: false, 
          error: "reuseEnabled must be a boolean value (true/false)" 
        });
      }

      // Validate and collect content_type if provided
      if (contentType !== undefined) {
        const validContentTypes = ['photo', 'video', 'text'];
        if (validContentTypes.includes(contentType)) {
          updateFields.push(`content_type = $${paramCount++}`);
          updateValues.push(contentType);
        } else {
          return res.status(400).json({ 
            success: false, 
            error: `contentType must be one of: ${validContentTypes.join(', ')}` 
          });
        }
      }

      if (updateFields.length === 0) {
        return res.status(400).json({ 
          success: false, 
          error: "No valid privacy fields provided. Supported fields: hideRespectCount, hideShareCount, commentsEnabled, reuseEnabled, contentType" 
        });
      }

      updateValues.push(postId);
      updateValues.push(userId);

      const query = `
        UPDATE posts 
        SET ${updateFields.join(', ')} 
        WHERE id = $${paramCount} AND (user_id = $${paramCount + 1} OR creator_id = $${paramCount + 1}) AND is_deleted = false 
        RETURNING id, hide_respect_count, hide_share_count, comments_enabled, reuse_enabled, content_type
      `;

      const result = await pool.query(query, updateValues);

      if (result.rowCount === 0) {
        // Detailed error analysis
        const existResult = await pool.query(
          "SELECT user_id, creator_id, is_deleted FROM posts WHERE id = $1 LIMIT 1", 
          [postId]
        );
        
        if (existResult.rowCount === 0) {
          return res.status(404).json({ 
            success: false, 
            error: "Post not found" 
          });
        }
        
        const post = existResult.rows[0];
        if (post.is_deleted) {
          return res.status(404).json({ 
            success: false, 
            error: "Post has been deleted" 
          });
        }
        
        const ownerId = post.user_id || post.creator_id;
        if (String(ownerId) !== String(userId)) {
          return res.status(403).json({ 
            success: false, 
            error: "Forbidden: You do not have permission to modify this post's privacy settings" 
          });
        }
        
        return res.status(400).json({ 
          success: false, 
          error: "Failed to update privacy settings. Database column may not exist." 
        });
      }

      // Return updated post with privacy settings
      const updatedPost = await getPostById(pool, postId, userId);
      if (!updatedPost) {
        return res.status(404).json({ 
          success: false, 
          error: "Post not found after update" 
        });
      }

      return res.json({ 
        success: true, 
        post: updatedPost,
        updatedFields: updateFields.length,
        message: "Privacy settings updated successfully"
      });
    } catch (err) {
      console.error("Update privacy error:", err.message);
      
      // Handle specific database errors
      let errorMessage = "Server error";
      let statusCode = 500;
      
      if (err.message && err.message.includes('column')) {
        errorMessage = "Database column missing. Please run database migration for privacy columns.";
        statusCode = 503;
      } else if (err.message && err.message.includes('permission')) {
        errorMessage = "Database permission denied";
        statusCode = 403;
      } else if (err.message && err.message.includes('connection')) {
        errorMessage = "Database connection failed";
        statusCode = 503;
      }
      
      return res.status(statusCode).json({ 
        success: false, 
        error: errorMessage,
        ...(process.env.NODE_ENV === 'development' && { details: err.message })
      });
    }
  });

  router.delete("/:id", authMiddleware, async (req, res) => {
    try {
      const postId = parseInt(req.params.id, 10);
      const userId = req.auth.userId;

      if (!Number.isInteger(postId)) {
        return res.status(400).json({ success: false, error: "Invalid post ID" });
      }

      // Perform a soft delete, enforcing ownership in the WHERE clause
      const result = await pool.query(
        "UPDATE posts SET is_deleted = true WHERE id = $1 AND (user_id = $2 OR creator_id = $2) AND is_deleted = false RETURNING id",
        [postId, userId]
      );

      if (result.rowCount === 0) {
        const existResult = await pool.query("SELECT user_id, creator_id FROM posts WHERE id = $1 AND is_deleted = false", [postId]);
        if (existResult.rowCount === 0) {
          return res.status(404).json({ success: false, error: "Post not found" });
        }
        
        const ownerId = existResult.rows[0].user_id || existResult.rows[0].creator_id;
        if (String(ownerId) !== String(userId)) {
          return res.status(403).json({ success: false, error: "Forbidden: You do not own this post" });
        }
        
        return res.status(200).json({ success: true, message: "Post already deleted", event: "post_deleted", payload: { postId } });
      }

      return res.status(200).json({ 
        success: true, 
        message: "Post deleted successfully",
        event: "post_deleted",
        payload: { postId, id: postId }
      });
    } catch (err) {
      console.error("Delete post error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    }
  });

  return router;
};

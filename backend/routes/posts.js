const express = require("express");
const crypto = require("crypto");
const defaultAuthMiddleware = require("../middleware/auth");
const { createPost, getPostById, getPostsByCreator, formatPost, POST_SELECT_COLUMNS } = require("../models/postModel");
const { clearPublicCaches } = require("../utils/ttlCache");
const { resolvePostMediaUrls } = require("../utils/mediaUrl");
const { createPrivacyAudit } = require("../middleware/audit");
const { isVerifiedImageKitUrl, isLegacyOrLocalUploadUrl } = require("../utils/imagekitSignature");
const { getStoredStorage } = require("../lib/storage");
const { toMediaUserUuid } = require("./chunkedUpload");
const { enqueuePublishPost, publishPost } = require("../worker/jobs/publishPost");
const { resolvePublishVideoDestination } = require("../utils/contentClassification");
const { verifyImageBuffer } = require("../utils/magicBytes");
const {
  applyPrivateNoStore,
  getViewerFromReq,
  resolveOptionalViewer,
  canViewerSeeUser,
  buildVisibilityPredicate,
} = require("../utils/visibility");
const { canEditPost, canViewPost } = require("../utils/authz");

const {
  sharedUploadAndPostLimiter,
  normalizeTextForDuplicate,
  checkRecentDuplicateInMemory,
  recordRecentTextPost,
  moderatePostContent,
  extractHttpUrls,
  extractHashtags,
} = require("../utils/textPostModeration");

const MAX_TEXT_BODY_LENGTH = 500;
const MAX_CAPTION_LENGTH = 2200;
const MAX_TEXT_IMAGES = 4;
const MAX_TEXT_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB
const MAX_POLL_OPTIONS = 4;
const MAX_POLL_OPTION_LENGTH = 80;
const VALID_POLL_DAYS = new Set([1, 3, 7]);
const VALID_REPLY_POLICIES = new Set(["everyone", "friends", "no_one"]);
const UNKNOWN_CONTENT_TYPO_KEYS = [
  "captions",
  "hashtags",
  "hashtag",
  "tag",
  "description",
  "body",
  "textContent",
  "text_content",
  "captionText",
  "title",
];

function normalizePostTags(explicitTags, captionText) {
  const rawList = [
    ...(Array.isArray(explicitTags) ? explicitTags : []),
    ...extractHashtags(captionText || ""),
  ];
  return Array.from(
    new Set(
      rawList
        .map((t) => String(t || "").replace(/^#+/, "").trim().toLowerCase())
        .filter(Boolean)
    )
  ).slice(0, 20);
}

function parseOptionalIsoDate(rawVal) {
  if (rawVal === undefined || rawVal === null || rawVal === "") {
    return { ok: true, value: null };
  }
  const dt = new Date(rawVal);
  if (Number.isNaN(dt.getTime())) {
    return { ok: false, error: "Invalid timestamp format" };
  }
  return { ok: true, value: dt.toISOString() };
}

function validateAndParseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== "string") return { ok: false, error: "Invalid image data" };
  const trimmed = dataUrl.trim();
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) {
    return { ok: false, error: "Images must be JPEG, PNG, or WebP" };
  }
  const rawBuf = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  const check = verifyImageBuffer(rawBuf, match[1], {
    maxBytes: MAX_TEXT_IMAGE_BYTES,
    stripExif: true,
  });
  if (!check.ok) {
    return { ok: false, error: check.error || "Image failed security inspection" };
  }
  const cleanDataUrl = `data:${check.mime};base64,${check.cleanBuffer.toString("base64")}`;
  return { ok: true, dataUrl: cleanDataUrl, bytes: check.cleanBuffer.length };
}

function validatePollInput(pollInput, durationFallback) {
  if (!pollInput) return { ok: true, pollData: null, expiresAt: null };
  const rawOptions = Array.isArray(pollInput)
    ? pollInput
    : Array.isArray(pollInput.options)
    ? pollInput.options
    : [];
  const cleaned = rawOptions
    .map((o) => String(typeof o === "string" ? o : o?.text || o?.label || "").trim())
    .filter(Boolean);

  if (cleaned.length < 2) {
    return { ok: false, error: "Poll requires at least 2 options" };
  }
  if (cleaned.length > MAX_POLL_OPTIONS) {
    return { ok: false, error: "Poll supports up to 4 options" };
  }
  for (const opt of cleaned) {
    if (opt.length > MAX_POLL_OPTION_LENGTH) {
      return { ok: false, error: "Each poll option must be 80 characters or fewer" };
    }
  }
  const lowerSet = new Set(cleaned.map((o) => o.toLowerCase()));
  if (lowerSet.size !== cleaned.length) {
    return { ok: false, error: "Poll options must be unique" };
  }

  const rawDays = Number(pollInput?.durationDays ?? durationFallback ?? 1);
  const durationDays = VALID_POLL_DAYS.has(rawDays) ? rawDays : 1;
  const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
  return {
    ok: true,
    expiresAt,
    pollData: {
      options: cleaned.map((text) => ({ text, votes: 0 })),
      durationDays,
      expiresAt,
      totalVotes: 0,
    },
  };
}

function sanitizeLinkPreview(raw) {
  if (!raw || typeof raw !== "object") return null;
  const urlStr = typeof raw.url === "string" ? raw.url.trim() : "";
  if (urlStr && !isValidHttpUrl(urlStr)) return null;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 160) : "";
  const description = typeof raw.description === "string" ? raw.description.trim().slice(0, 280) : "";
  const site = typeof raw.site === "string" ? raw.site.trim().slice(0, 80) : "";
  const image = typeof raw.image === "string" && isValidHttpUrl(raw.image.trim()) ? raw.image.trim() : null;
  if (!title && !urlStr && !site) return null;
  return { title, description, image, site, url: urlStr || null };
}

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

module.exports = (pool, options = {}) => {
  const router = express.Router();
  const authMiddleware = options.authMiddleware || defaultAuthMiddleware;
  const postLimiter = options.rateLimiter || sharedUploadAndPostLimiter;
  const resolvePostStorage = () => options.storage || getStoredStorage();
  const duplicateNow = options.now || (() => Date.now());

    const enqueuePublish = options.enqueuePublish || enqueuePublishPost;

    router.post("/", authMiddleware, async (req, res) => {
    try {
      const userId = req.auth.userId;
      const bodyObj = req.body && typeof req.body === "object" ? req.body : {};

      const badKeys = UNKNOWN_CONTENT_TYPO_KEYS.filter((k) => Object.prototype.hasOwnProperty.call(bodyObj, k));
      if (badKeys.length > 0) {
        return res.status(400).json({
          success: false,
          code: "UNKNOWN_CONTENT_FIELD",
          error: `Unknown content field(s): ${badKeys.join(", ")}. Use "caption" and "tags".`,
        });
      }

      const {
        videoUrl,
        video_url,
        imageUrl,
        image_url,
        imageDataUrl,
        imageDataUrls,
        images,
        thumbnailUrl,
        thumbnail_url,
        type,
        post_type,
        postType,
        caption,
        text_body,
        textBody,
        poll_data,
        pollData,
        poll_duration_days,
        pollDurationDays,
        link_preview,
        linkPreview,
        reply_policy,
        replyPolicy,
        tags,
        overlayText,
        textPosition,
        startTime,
        endTime,
        region,
        visibility,
        category,
        allowComments,
        allow_comments,
        commentsEnabled,
        comments_enabled,
        allowReuse,
        allow_reuse,
        reuseEnabled,
        reuse_enabled,
        hideLikeCount,
        hide_like_count,
        hideRespectCount,
        hide_respect_count,
        location,
        portfolio,
        scheduledAt,
        scheduled_at,
        commentsOffAt,
        comments_off_at,
        width,
        height,
        aspectRatio,
        shareToReels,
        duration,
        durationMs,
        duration_ms,
        destination,
        content_type: bodyContentType,
        contentType: bodyContentTypeCamel,
      } = bodyObj;

      if (typeof caption === "string" && caption.trim().length > MAX_CAPTION_LENGTH) {
        return res.status(400).json({
          success: false,
          error: `Caption must be ${MAX_CAPTION_LENGTH} characters or fewer`,
        });
      }

      const scheduledCheck = parseOptionalIsoDate(scheduled_at !== undefined ? scheduled_at : scheduledAt);
      if (!scheduledCheck.ok) {
        return res.status(400).json({ success: false, error: "Invalid scheduled_at date" });
      }
      const commentsOffCheck = parseOptionalIsoDate(comments_off_at !== undefined ? comments_off_at : commentsOffAt);
      if (!commentsOffCheck.ok) {
        return res.status(400).json({ success: false, error: "Invalid comments_off_at date" });
      }

      const resolvedAllowComments =
        allowComments ?? allow_comments ?? commentsEnabled ?? comments_enabled;
      const resolvedAllowReuse =
        allowReuse ?? allow_reuse ?? reuseEnabled ?? reuse_enabled;
      const resolvedHideLikes = Boolean(
        hideLikeCount ?? hide_like_count ?? hideRespectCount ?? hide_respect_count ?? false
      );
      const rawReplyPolicy = String(reply_policy || replyPolicy || "").trim().toLowerCase();
      const resolvedReplyPolicy = VALID_REPLY_POLICIES.has(rawReplyPolicy)
        ? rawReplyPolicy
        : resolvedAllowComments === false
        ? "no_one"
        : "everyone";
      const effectiveAllowComments = resolvedReplyPolicy !== "no_one" && resolvedAllowComments !== false;
      const effectiveAllowReuse = resolvedAllowReuse !== false;
      const safeLocation = typeof location === "string" && location.trim() ? location.trim().slice(0, 120) : null;

      const requestedPostType = String(post_type || postType || type || "").trim().toLowerCase();
      const isExplicitMediaType =
        requestedPostType === "photo" ||
        requestedPostType === "image" ||
        requestedPostType === "video" ||
        requestedPostType === "reel" ||
        requestedPostType === "carousel";
      const rawTextBody = text_body !== undefined ? text_body : textBody;
      const hasPollInput = Boolean(poll_data || pollData);
      const isTextFlow =
        requestedPostType === "text" ||
        requestedPostType === "poll" ||
        (!isExplicitMediaType &&
          (rawTextBody !== undefined ||
            hasPollInput ||
            Boolean(link_preview || linkPreview) ||
            (Array.isArray(imageDataUrls) && imageDataUrls.length > 0)));

      let resolvedVideoUrl = typeof (videoUrl || video_url) === "string" ? (videoUrl || video_url).trim() : null;
      let resolvedImageUrl = typeof (imageUrl || image_url) === "string" ? (imageUrl || image_url).trim() : null;
      const resolvedThumbUrl = typeof (thumbnailUrl || thumbnail_url) === "string" ? (thumbnailUrl || thumbnail_url).trim() : null;
      let resolvedImagesList = Array.isArray(images)
        ? images.filter((u) => typeof u === "string" && isValidHttpUrl(u.trim())).map((u) => u.trim()).slice(0, MAX_TEXT_IMAGES)
        : [];

      if (Array.isArray(imageDataUrls) && imageDataUrls.length > 0) {
        if (imageDataUrls.length > MAX_TEXT_IMAGES) {
          return res.status(400).json({ success: false, error: `Maximum ${MAX_TEXT_IMAGES} images per post` });
        }
        for (const item of imageDataUrls) {
          const checked = validateAndParseImageDataUrl(item);
          if (!checked.ok) {
            return res.status(400).json({ success: false, error: checked.error });
          }
        }
        const postStorage = resolvePostStorage();
        if (!postStorage) {
          return res.status(503).json({
            success: false,
            code: "STORAGE_NOT_READY",
            reason: "STORAGE_NOT_READY",
            error: "Uploads are temporarily unavailable. Please try again shortly.",
          });
        }
        for (const item of imageDataUrls) {
          const uploaded = await postStorage.putThumb(item.trim(), {
            userId: toMediaUserUuid(userId),
            mediaUuid: crypto.randomUUID(),
          });
          if (uploaded?.url) resolvedImagesList.push(uploaded.url);
        }
      } else if (!resolvedVideoUrl && !resolvedImageUrl && typeof imageDataUrl === "string" && imageDataUrl.trim()) {
        if (isTextFlow) {
          const checked = validateAndParseImageDataUrl(imageDataUrl);
          if (!checked.ok) {
            return res.status(400).json({ success: false, error: checked.error });
          }
        }
        const postStorage = resolvePostStorage();
        if (!postStorage) {
          return res.status(503).json({
            success: false,
            code: "STORAGE_NOT_READY",
            reason: "STORAGE_NOT_READY",
            error: "Uploads are temporarily unavailable. Please try again shortly.",
          });
        }
        const uploadedPhoto = await postStorage.putThumb(imageDataUrl, {
          userId: toMediaUserUuid(userId),
          mediaUuid: crypto.randomUUID(),
        });
        resolvedImageUrl = uploadedPhoto?.url || null;
        if (isTextFlow && resolvedImageUrl) {
          resolvedImagesList.push(resolvedImageUrl);
        }
      }

      if (isTextFlow) {
        const trimmedText = typeof rawTextBody === "string" ? rawTextBody.trim() : "";
        if (trimmedText.length > MAX_TEXT_BODY_LENGTH) {
          return res.status(400).json({
            success: false,
            error: `Text must be ${MAX_TEXT_BODY_LENGTH} characters or fewer`,
          });
        }

        const urlsInBody = extractHttpUrls(trimmedText);
        if (urlsInBody.length > 2) {
          return res.status(400).json({
            success: false,
            error: "Max 2 links per post",
          });
        }

        const parsedPoll = validatePollInput(poll_data || pollData, poll_duration_days || pollDurationDays);
        if (!parsedPoll.ok) {
          return res.status(400).json({ success: false, error: parsedPoll.error });
        }

        const safeLinkPreview = sanitizeLinkPreview(link_preview || linkPreview);
        const hasAttachment = Boolean(
          resolvedImagesList.length > 0 ||
          resolvedImageUrl ||
          resolvedVideoUrl ||
          parsedPoll.pollData ||
          safeLinkPreview
        );

        if (!trimmedText && !hasAttachment) {
          return res.status(400).json({
            success: false,
            error: "Post text or an attachment is required",
          });
        }

        // Duplicate check (60s window)
        const dupExtra = parsedPoll.pollData
          ? parsedPoll.pollData.options.map((o) => o.text).join("|")
          : safeLinkPreview?.url || "";
        const dupKey = normalizeTextForDuplicate(trimmedText, dupExtra);
        const nowMs = duplicateNow();
        if (checkRecentDuplicateInMemory(userId, dupKey, nowMs)) {
          return res.status(429).json({
            success: false,
            code: "DUPLICATE_POST",
            error: "You just posted that. Try again in a moment.",
          });
        }
        try {
          const dupRes = await pool.query(
            `SELECT id, text_body, caption, poll_data
             FROM posts
             WHERE user_id = $1
               AND is_deleted = false
               AND post_type IN ('text', 'poll')
               AND created_at > NOW() - INTERVAL '60 seconds'
             ORDER BY created_at DESC
             LIMIT 5`,
            [userId]
          );
          const dbDup = (dupRes.rows || []).some((row) => {
            const existingPoll = Array.isArray(row.poll_data?.options)
              ? row.poll_data.options.map((o) => o.text).join("|")
              : "";
            const rowKey = normalizeTextForDuplicate(row.text_body || row.caption || "", existingPoll || row.link_preview?.url || "");
            return Boolean(rowKey && rowKey === dupKey);
          });
          if (dbDup) {
            return res.status(429).json({
              success: false,
              code: "DUPLICATE_POST",
              error: "You just posted that. Try again in a moment.",
            });
          }
        } catch {
          // Mock pools or pre-migration test mocks gracefully fall back to in-memory duplicate guard
        }

        // Shared rate limiter (3/min, 5/day with chunked upload)
        const rateDecision = postLimiter.check(userId);
        if (!rateDecision.allowed) {
          res.setHeader("Retry-After", String(rateDecision.retryAfter));
          return res.status(429).json({
            success: false,
            code: rateDecision.code,
            error: rateDecision.message,
            retryAfter: rateDecision.retryAfter,
          });
        }

        const userResult = await pool.query(
          "SELECT name, account_status FROM users WHERE id = $1",
          [userId]
        );
        if (userResult.rows.length === 0) {
          return res.status(404).json({ success: false, error: "User not found" });
        }
        if (userResult.rows[0].account_status && userResult.rows[0].account_status !== "ACTIVE") {
          return res.status(403).json({ success: false, error: "Account cannot create posts" });
        }

        const mod = moderatePostContent([
          trimmedText,
          parsedPoll.pollData?.options?.map((o) => o.text) || [],
          safeLinkPreview?.title || "",
        ]);

        const finalPostType = parsedPoll.pollData ? "poll" : "text";
        const mergedTags = normalizePostTags(tags, trimmedText);

        const post = await createPost(pool, {
          creatorId: userId,
          creatorName: userResult.rows[0].name,
          postType: finalPostType,
          type: finalPostType,
          contentType: "text",
          textBody: trimmedText,
          caption: trimmedText || null,
          videoUrl: resolvedVideoUrl,
          imageUrl: resolvedImagesList[0] || resolvedImageUrl || null,
          thumbnailUrl: resolvedThumbUrl || resolvedImagesList[0] || resolvedImageUrl || null,
          images: resolvedImagesList,
          pollData: parsedPoll.pollData,
          pollExpiresAt: parsedPoll.expiresAt,
          linkPreview: safeLinkPreview,
          replyPolicy: resolvedReplyPolicy,
          moderationStatus: mod.moderationStatus,
          tags: mergedTags,
          region: ALLOWED_REGIONS.has(region) ? region : "local",
          visibility,
          category,
          commentsEnabled: effectiveAllowComments,
          allowComments: effectiveAllowComments,
          reuseEnabled: effectiveAllowReuse,
          allowReuse: effectiveAllowReuse,
          hideLikeCount: resolvedHideLikes,
          hideRespectCount: resolvedHideLikes,
          location: safeLocation,
          portfolio: Boolean(portfolio),
          scheduledAt: scheduledCheck.value,
          commentsOffAt: commentsOffCheck.value,
          status:
            scheduledCheck.value && new Date(scheduledCheck.value).getTime() > Date.now()
              ? "scheduled"
              : "ready",
        });

        postLimiter.record(userId);
        recordRecentTextPost(userId, dupKey, nowMs);
        req.app?.invalidateSitemapCache?.();
        req.app?.invalidateSitemapCache?.();
      return res.status(201).json({ success: true, post });
      }

      if (!resolvedImageUrl && resolvedImagesList.length > 0) {
        resolvedImageUrl = resolvedImagesList[0];
      }

      if (!resolvedVideoUrl && !resolvedImageUrl) {
        return res.status(400).json({
          success: false,
          error: "videoUrl or imageUrl is required",
        });
      }

      const primaryMediaUrl = resolvedVideoUrl || resolvedImageUrl;
      const isRelativeLocalDev =
        process.env.NODE_ENV !== "production" &&
        (primaryMediaUrl.startsWith("/media/") || primaryMediaUrl.startsWith("/uploads/"));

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
          ? caption.trim().slice(0, MAX_CAPTION_LENGTH)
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

      const normalizedTags = normalizePostTags(tags, safeCaption);
      const mod = moderatePostContent([safeCaption, normalizedTags]);
      const numericWidth = Number(width) > 0 ? Math.round(Number(width)) : null;
      const numericHeight = Number(height) > 0 ? Math.round(Number(height)) : null;
      const computedRatio =
        numericWidth && numericHeight
          ? Number((numericWidth / numericHeight).toFixed(4))
          : Number.isFinite(Number(aspectRatio)) && Number(aspectRatio) > 0
          ? Number(aspectRatio)
          : null;

      const numericDurationSec = (() => {
        const ms = Number(durationMs ?? duration_ms);
        if (Number.isFinite(ms) && ms > 0) return Math.round(ms / 1000);
        const sec = Number(duration);
        if (Number.isFinite(sec) && sec > 0) return Math.round(sec);
        return null;
      })();

      const isPhoto = !resolvedVideoUrl && Boolean(resolvedImageUrl);
      const resolvedPostType = isPhoto ? "photo" : "video";
      const videoDest = !isPhoto
        ? resolvePublishVideoDestination({
            destination,
            requestedContentType: bodyContentType ?? bodyContentTypeCamel,
            type,
            ratio: computedRatio,
            durationSec: numericDurationSec,
            shareToReels,
          })
        : null;
      const resolvedContentType = isPhoto
        ? resolvedImagesList.length > 1
          ? "carousel"
          : "image"
        : videoDest.contentType;
      const resolvedLegacyType = isPhoto
        ? resolvedImagesList.length > 1
          ? "carousel"
          : "image"
        : videoDest.legacyType;

      const mediaKeys = {
        videoUrl: resolvedVideoUrl || null,
        imageUrl: resolvedImageUrl || null,
        thumbnailUrl: resolvedThumbUrl || (isPhoto ? resolvedImageUrl : null),
      };

      const post = await createPost(pool, {
        creatorId: userId,
        creatorName: userResult.rows[0].name,
        videoUrl: resolvedVideoUrl,
        imageUrl: resolvedImageUrl,
        thumbnailUrl: resolvedThumbUrl || (isPhoto ? resolvedImageUrl : null),
        images: resolvedImagesList,
        postType: resolvedPostType,
        type: resolvedLegacyType,
        contentType: resolvedContentType,
        moderationStatus: mod.moderationStatus,
        caption: safeCaption,
        tags: normalizedTags,
        overlayText,
        textPosition,
        startTime,
        endTime,
        region: safeRegion,
        visibility,
        category,
        replyPolicy: resolvedReplyPolicy,
        commentsEnabled: effectiveAllowComments,
        allowComments: effectiveAllowComments,
        reuseEnabled: effectiveAllowReuse,
        allowReuse: effectiveAllowReuse,
        hideLikeCount: resolvedHideLikes,
        hideRespectCount: resolvedHideLikes,
        location: safeLocation,
        portfolio: Boolean(portfolio),
        scheduledAt: scheduledCheck.value,
        commentsOffAt: commentsOffCheck.value,
        status: "processing",
        mediaKeys,
        width: numericWidth,
        height: numericHeight,
        aspectRatio: computedRatio,
        duration: numericDurationSec,
      });
      clearPublicCaches();

      const redisEnabled = process.env.REDIS_ENABLED === "true" && Boolean(process.env.REDIS_URL);
      const shouldSyncPublish =
        (!options.enqueuePublish && (!redisEnabled || process.env.PUBLISH_SYNC === "true")) ||
        options.publishSync === true;

      if (shouldSyncPublish) {
        const syncPromise = publishPost(
          {
            postId: post.id,
            width: numericWidth,
            height: numericHeight,
          },
          {
            pool,
            ...(options.storage ? { storage: options.storage } : {}),
          }
        );

        const raceOutcome = await Promise.race([
          syncPromise.then((result) => ({ timedOut: false, result })),
          new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 1000)),
        ]).catch((err) => ({ timedOut: false, error: err }));

        if (raceOutcome?.timedOut) {
          syncPromise.catch((err) => {
            console.error("[posts] background publish fallback error:", err?.message || err);
          });
        } else {
          const freshPost = await getPostById(pool, post.id, userId).catch(() => null);
          if (freshPost) {
            return res.status(201).json({ success: true, post: freshPost });
          }
          if (raceOutcome?.result?.status) {
            post.status = raceOutcome.result.status;
            if (raceOutcome.result.error) {
              post.publish_error = raceOutcome.result.error;
            }
          }
        }
      } else {
        await enqueuePublish(
          {
            postId: post.id,
            width: numericWidth,
            height: numericHeight,
          },
          {
            pool,
            ...(options.storage ? { storage: options.storage } : {}),
          }
        );
      }

      req.app?.invalidateSitemapCache?.();
      return res.status(201).json({ success: true, post });
    } catch (err) {
      console.error("Create post error:", err.message);

      return res.status(500).json({
        success: false,
        error: "Failed to create post",
      });
    }
  });

  // POST /api/posts/:id/retry — creator retries a failed publish job
  router.post("/:id/retry", authMiddleware, async (req, res) => {
    try {
      const postId = parseInt(req.params.id, 10);
      const userId = req.auth.userId;

      if (!Number.isInteger(postId) || postId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid post ID" });
      }

      const existing = await pool.query(
        `SELECT id, user_id, creator_id, status, is_deleted
         FROM posts
         WHERE id = $1 AND is_deleted = false
         LIMIT 1`,
        [postId]
      );

      if (existing.rows.length === 0) {
        return res.status(404).json({ success: false, error: "Post not found" });
      }

      const row = existing.rows[0];
      const ownerId = row.user_id ?? row.creator_id;
      if (String(ownerId) !== String(userId)) {
        return res.status(403).json({ success: false, error: "Forbidden: You do not own this post" });
      }

      await pool.query(
        `UPDATE posts
         SET status = 'processing',
             publish_error = NULL
         WHERE id = $1`,
        [postId]
      );

      await enqueuePublish({ postId });
      const updated = await getPostById(pool, postId, userId);

      return res.status(200).json({
        success: true,
        post: updated || { id: postId, status: "processing" },
      });
    } catch (err) {
      console.error("Retry post publish error:", err.message);
      return res.status(500).json({ success: false, error: "Failed to retry publish" });
    }
  });

  // POST /api/posts/:id/vote — 1 vote per user per post, locked after poll_expires_at
  router.post("/:id/vote", authMiddleware, async (req, res) => {
    const client = await pool.connect();
    let inTx = false;
    try {
      const postId = parseInt(req.params.id, 10);
      const viewer = getViewerFromReq(req);
      const userId = viewer.userId;
      const optionIndex = Number(req.body?.optionIndex);

      if (!Number.isInteger(postId) || postId <= 0) {
        return res.status(400).json({ success: false, error: "Invalid post ID" });
      }
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= MAX_POLL_OPTIONS) {
        return res.status(400).json({ success: false, error: "Invalid poll option" });
      }

      const post = await getPostById(pool, postId, viewer);
      if (!post || !post.poll_data || !Array.isArray(post.poll_data.options)) {
        return res.status(404).json({ success: false, error: "Poll not found" });
      }
      if (optionIndex >= post.poll_data.options.length) {
        return res.status(400).json({ success: false, error: "Poll option out of range" });
      }

      const expiresAtRaw = post.poll_expires_at || post.poll_data.expiresAt;
      if (expiresAtRaw && new Date(expiresAtRaw).getTime() <= Date.now()) {
        return res.status(409).json({
          success: false,
          code: "POLL_CLOSED",
          error: "Poll has ended",
        });
      }

      await client.query("BEGIN");
      inTx = true;

      await client.query(
        `INSERT INTO post_votes (post_id, user_id, option_index)
         VALUES ($1, $2, $3)
         ON CONFLICT (post_id, user_id)
         DO UPDATE SET option_index = EXCLUDED.option_index`,
        [postId, userId, optionIndex]
      );

      const countsRes = await client.query(
        `SELECT option_index, COUNT(*)::int AS cnt
         FROM post_votes
         WHERE post_id = $1
         GROUP BY option_index`,
        [postId]
      );
      const countMap = new Map((countsRes.rows || []).map((r) => [Number(r.option_index), Number(r.cnt)]));
      let totalVotes = 0;
      const updatedOptions = post.poll_data.options.map((opt, idx) => {
        const count = countMap.has(idx) ? countMap.get(idx) : 0;
        totalVotes += count;
        return { ...opt, text: opt.text || opt.label || "", votes: count };
      });
      const { userVote: _uv, viewerVote: _vv, ...cleanPollBase } = post.poll_data;
      const storedPoll = {
        ...cleanPollBase,
        options: updatedOptions,
        totalVotes,
        expiresAt: expiresAtRaw || cleanPollBase.expiresAt || null,
      };

      await client.query(
        "UPDATE posts SET poll_data = $1 WHERE id = $2",
        [JSON.stringify(storedPoll), postId]
      );
      await client.query("COMMIT");
      inTx = false;

      const responsePollData = {
        ...storedPoll,
        closed: false,
        viewerVote: optionIndex,
        userVote: optionIndex,
      };

      return res.json({
        success: true,
        options: updatedOptions,
        totalVotes,
        viewerVote: optionIndex,
        userVote: optionIndex,
        expiresAt: storedPoll.expiresAt,
        closed: false,
        poll_data: responsePollData,
      });
    } catch (err) {
      if (inTx) await client.query("ROLLBACK").catch(() => {});
      console.error("Poll vote error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
    } finally {
      client.release();
    }
  });

  // Public feed slice for fast optional-auth feed fetches (/api/posts/feed)
  router.get("/feed", async (req, res) => {
    applyPrivateNoStore(res);
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
      const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
      const viewer = await resolveOptionalViewer(req, pool);
      const viewerId = viewer.userId ?? null;
      const visPredicate = buildVisibilityPredicate({
        viewerParam: "$1",
        userAlias: "u",
        postAlias: "p",
        isPrivileged: viewer.isPrivileged,
      });

      const result = await pool.query(
        `
        SELECT
          ${POST_SELECT_COLUMNS},
          med.media_width,
          med.media_height,
          med.media_duration_ms,
          u.username AS creator_username,
          u.name AS creator_display_name,
          u.profile_pic AS creator_avatar,
          u.identity_level AS creator_identity_level,
          CASE
            WHEN $1::int IS NULL THEN false
            ELSE EXISTS (SELECT 1 FROM respects r WHERE r.post_id = p.id AND r.user_id = $1::int)
          END AS has_respected,
          CASE
            WHEN $1::int IS NULL THEN false
            ELSE EXISTS (SELECT 1 FROM saved_posts sp WHERE sp.post_id = p.id AND sp.user_id = $1::int)
          END AS has_saved,
          false AS is_following_creator
        FROM posts p
        LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
        LEFT JOIN LATERAL (
          SELECT m.width AS media_width, m.height AS media_height, m.duration_ms AS media_duration_ms
          FROM media m
          WHERE m.video_url = p.video_url AND p.video_url IS NOT NULL
          ORDER BY m.created_at DESC
          LIMIT 1
        ) med ON TRUE
        WHERE p.is_deleted = false
          AND COALESCE(p.moderation_status, 'approved') NOT IN ('removed', 'rejected', 'blocked')
          AND COALESCE(p.status, 'ready') = 'ready'
          AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
          AND (u.id IS NULL OR u.account_status IS NULL OR u.account_status = 'ACTIVE')
          AND ${visPredicate}
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT $2 OFFSET $3
        `,
        [viewerId, limit, offset]
      );

      const posts = result.rows
        .map((row) => formatPost(row, { viewerId }))
        .filter(Boolean);

      return res.json({
        success: true,
        posts,
        pagination: {
          limit,
          offset,
          count: posts.length,
          hasMore: posts.length === limit,
        },
      });
    } catch (err) {
      console.error("GET /api/posts/feed error:", err.message);
      return res.status(500).json({ success: false, error: "Server error" });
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

      let resolvedPost = post;
      try {
        resolvedPost = await resolvePostMediaUrls(post, getStoredStorage());
      } catch (_) {
        resolvedPost = post;
      }

      return res.json({ success: true, post: resolvedPost });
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
      const [vis, posts] = await Promise.all([
        canViewerSeeUser(pool, viewer, creatorId, { checkBlocks: true }),
        getPostsByCreator(pool, creatorId, viewer, limit),
      ]);
      if (vis.reason === "blocked" || vis.reason === "not_found") {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      if (!vis.allowed) {
        return res.json({ success: true, posts: [], isProtected: true });
      }
      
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
          "SELECT user_id, creator_id, is_deleted, is_private FROM posts WHERE id = $1 LIMIT 1", 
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
        
        if (!canEditPost(req, post)) {
          if (post.is_private) {
            return res.status(404).json({ success: false, error: "Post not found" });
          }
          const vis = await canViewPost(pool, req, postId);
          if (!vis.allowed) {
            return res.status(404).json({ success: false, error: "Post not found" });
          }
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

      clearPublicCaches();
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
        const existResult = await pool.query("SELECT user_id, creator_id, is_private FROM posts WHERE id = $1 AND is_deleted = false", [postId]);
        if (existResult.rowCount === 0) {
          return res.status(404).json({ success: false, error: "Post not found" });
        }
        
        const post = existResult.rows[0];
        if (!canEditPost(req, post)) {
          if (post.is_private) {
            return res.status(404).json({ success: false, error: "Post not found" });
          }
          const vis = await canViewPost(pool, req, postId);
          if (!vis.allowed) {
            return res.status(404).json({ success: false, error: "Post not found" });
          }
          return res.status(403).json({ success: false, error: "Forbidden: You do not own this post" });
        }
        
        return res.status(200).json({ success: true, message: "Post already deleted", event: "post_deleted", payload: { postId } });
      }

      clearPublicCaches();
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

const {
  getSafetyWhereClause,
} = require("../utils/safetyFilter");
const { buildVisibilityPredicate } = require("../utils/visibility");
const { normalizeMediaUrl } = require("../utils/mediaUrl");


const safeInteger = (value, fallback = 0) => {
  const result = parseInt(value, 10);

  return Number.isFinite(result) ? result : fallback;
};


const safeFloat = (value, fallback = 0) => {
  const result = parseFloat(value);

  return Number.isFinite(result) ? result : fallback;
};


const safeBoolean = (value) => {
  return (
    value === true ||
    value === "true" ||
    value === 1 ||
    value === "1"
  );
};


const safeTags = (value) => {
  const rawList = Array.isArray(value)
    ? value
    : typeof value === "string"
    ? (() => {
        try {
          const parsed = JSON.parse(value);
          return Array.isArray(parsed) ? parsed : value.split(",");
        } catch {
          return value.split(",");
        }
      })()
    : [];

  return Array.from(
    new Set(
      rawList
        .map((tag) => String(tag).replace(/^#+/, "").trim().toLowerCase())
        .filter(Boolean)
    )
  );
};


const determineContentType = (row) => {
  // Database content_type always wins when set; never recompute from media.
  if (row.content_type) {
    if (row.content_type === 'photo') return 'image';
    return row.content_type;
  }

  const rawPostType = String(row.post_type || "").toLowerCase();
  if (rawPostType === "text" || rawPostType === "poll") {
    return "text";
  }

  // Fallback: detect from fields
  const mediaUrl = row.video_url || row.content?.videoUrl;
  const hasVideo = row.type === 'video' || 
                   row.post_type === 'video' || 
                   row.type === 'reel' ||
                   row.type === 'long_form' ||
                   (mediaUrl && mediaUrl.match(/\.(mp4|mov|webm)$/i));
  
  const hasText = row.type === 'text' || 
                  row.type === 'discussion' ||
                  row.post_type === 'text' || 
                  row.post_type === 'poll' ||
                  row.post_type === 'discussion' ||
                  Boolean(row.text_body);

  if (row.type === 'carousel' || row.post_type === 'carousel') return 'carousel';
  if (hasVideo) return 'video';
  if (hasText) return 'text';
  return 'image';
};


const safeImages = (value) => {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === "string") return normalizeMediaUrl(item);
      if (item && typeof item === "object") {
        return {
          ...item,
          url: normalizeMediaUrl(item.url || item.imageUrl || item.image_url),
        };
      }
      return null;
    })
    .filter(Boolean);
};


const parseJsonField = (value) => {
  if (!value) return null;
  if (typeof value === "object") return value;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return null;
};

const formatPost = (row, options = {}) => {
  if (!row) {
    return null;
  }

  let currentField = 'init';
  try {
    currentField = 'viewer';
    const viewerId = options && typeof options === "object" && !Array.isArray(options)
      ? (options.viewerId ?? null)
      : null;
    const ownerId = row.user_id ?? row.creator_id ?? null;
    const isOwner = viewerId !== null && ownerId !== null && String(viewerId) === String(ownerId);

    currentField = 'media';
    const hasMediaRef = Boolean(
      row.media_id ||
      row.media_width !== undefined && row.media_width !== null ||
      row.media_height !== undefined && row.media_height !== null ||
      row.video_url ||
      row.image_url ||
      row.media_url
    );
    const media = hasMediaRef
      ? {
          id: row.media_id ?? null,
          width: row.media_width ?? row.width ?? row.content?.width ?? null,
          height: row.media_height ?? row.height ?? row.content?.height ?? null,
          url: normalizeMediaUrl(row.video_url || row.image_url || row.media_url) || null,
          thumbnail: normalizeMediaUrl(row.media_thumbnail_url || row.thumbnail_url || row.content?.thumbnailUrl || row.content?.thumbnail_url) || null,
        }
      : null;

    currentField = 'content_type';
    const contentType = determineContentType(row);
    const normalizedImages = safeImages(row.images || row.content?.images);
    const firstCarouselImage =
      typeof normalizedImages[0] === "string"
        ? normalizedImages[0]
        : normalizedImages[0]?.url || null;
    const resolvedVideoUrl = normalizeMediaUrl(row.video_url || row.content?.videoUrl) || null;
    const resolvedImageUrl = normalizeMediaUrl(row.image_url || row.content?.imageUrl) || firstCarouselImage || null;
    const resolvedThumbnailUrl =
      normalizeMediaUrl(row.thumbnail_url || row.content?.thumbnailUrl || row.content?.thumbnail_url) ||
      media?.thumbnail ||
      (contentType === "image" || contentType === "carousel" ? resolvedImageUrl : null) ||
      null;

    currentField = 'poll_data';
    const parsedPollRaw = parseJsonField(row.poll_data);
    const parsedPoll = parsedPollRaw && typeof parsedPollRaw === 'object' ? parsedPollRaw : null;
    const viewerVoteRaw = row.viewer_vote ?? row.user_vote ?? null;
    const viewerVote =
      viewerVoteRaw !== null && viewerVoteRaw !== undefined && Number.isInteger(Number(viewerVoteRaw))
        ? Number(viewerVoteRaw)
        : null;
    const pollExpiresAtVal = row.poll_expires_at || parsedPoll?.expiresAt || null;
    const pollClosed = Boolean(
      pollExpiresAtVal &&
        Number.isFinite(new Date(pollExpiresAtVal).getTime()) &&
        new Date(pollExpiresAtVal).getTime() <= Date.now()
    );
    const normalizedPollOptions = Array.isArray(parsedPoll?.options)
      ? parsedPoll.options.map((opt) => ({
          ...opt,
          text: opt?.text || opt?.label || '',
          votes: Number(opt?.votes || 0),
        }))
      : [];
    const pollTotalVotes = normalizedPollOptions.reduce(
      (sum, opt) => sum + Number(opt?.votes || 0),
      0
    );
    const normalizedPoll = parsedPoll
      ? {
          ...parsedPoll,
          options: normalizedPollOptions,
          totalVotes: pollTotalVotes,
          expiresAt: pollExpiresAtVal,
          closed: pollClosed,
          viewerVote,
          userVote: viewerVote,
        }
      : null;

    currentField = 'link_preview';
    const parsedLinkPreviewRaw = parseJsonField(row.link_preview);
    const parsedLinkPreview =
      parsedLinkPreviewRaw && typeof parsedLinkPreviewRaw === 'object' ? parsedLinkPreviewRaw : null;

    currentField = 'text_body';
    const rawTextBodyVal = row.text_body ?? row.textBody ?? null;
    const resolvedTextBody =
      rawTextBodyVal === null || rawTextBodyVal === undefined
        ? null
        : typeof rawTextBodyVal === 'string'
        ? rawTextBodyVal
        : String(rawTextBodyVal);

    currentField = 'privacy';
    const commentsOffAt = row.comments_off_at || row.commentsOffAt || null;
    const commentsAutoClosed = Boolean(
      commentsOffAt && Number.isFinite(new Date(commentsOffAt).getTime()) && new Date(commentsOffAt).getTime() <= Date.now()
    );
    const rawAllowComments =
      row.allow_comments !== undefined && row.allow_comments !== null
        ? safeBoolean(row.allow_comments)
        : row.allowComments !== undefined && row.allowComments !== null
        ? safeBoolean(row.allowComments)
        : row.comments_enabled === undefined || row.comments_enabled === null
        ? true
        : safeBoolean(row.comments_enabled);
    const effectiveAllowComments = rawAllowComments && !commentsAutoClosed && String(row.reply_policy || "").toLowerCase() !== "no_one";
    const resolvedReplyPolicy = effectiveAllowComments
      ? row.reply_policy || row.replyPolicy || "everyone"
      : "no_one";
    const resolvedPostType = row.post_type || row.type || contentType;

    const hideLikeCount = safeBoolean(
      row.hide_like_count ?? row.hideLikeCount ?? row.hide_respect_count ?? row.hideRespectCount ?? false
    );
    const hideShareCount = safeBoolean(row.hide_share_count ?? row.hideShareCount ?? false);
    const allowReuse =
      row.allow_reuse !== undefined && row.allow_reuse !== null
        ? safeBoolean(row.allow_reuse)
        : row.allowReuse !== undefined && row.allowReuse !== null
        ? safeBoolean(row.allowReuse)
        : row.reuse_enabled === undefined || row.reuse_enabled === null
        ? true
        : safeBoolean(row.reuse_enabled);

    currentField = 'stats';
    const respectCount = safeInteger(row.total_respects ?? row.respects, 0);
    const commentCount = safeInteger(row.comment_count ?? row.comments, 0);
    const shareCount = safeInteger(row.share_count ?? row.shares, 0);
    const saveCount = safeInteger(row.save_count ?? row.saves, 0);
    const viewCount = safeInteger(row.watch_count ?? row.view_count ?? row.views, 0);
    const omitRespectCount = hideLikeCount && !isOwner;

    currentField = 'dimensions';
    const resolvedWidth = media?.width ?? row.width ?? row.media_width ?? row.content?.width ?? null;
    const resolvedHeight = media?.height ?? row.height ?? row.media_height ?? row.content?.height ?? null;
    const numericRatio =
      Number(resolvedWidth) > 0 && Number(resolvedHeight) > 0
        ? Number((Number(resolvedWidth) / Number(resolvedHeight)).toFixed(4))
        : row.aspectRatio ?? row.aspect_ratio ?? row.content?.aspectRatio ?? null;

    currentField = 'creator';
    const creatorDisplayName = row.creator_display_name || row.creator_name || row.name || "";
    const creatorUsername = row.creator_username || row.username || "";
    const creatorAvatar = normalizeMediaUrl(row.creator_avatar || row.profile_pic) || null;

    const statsObj = {
      ...(omitRespectCount ? {} : { respects: respectCount }),
      comments: commentCount,
      shares: shareCount,
      saves: saveCount,
      views: viewCount,
      totalWatchTime: safeInteger(row.total_watch_time, 0),
    };

    currentField = 'build';
    return {
      id: row.id,
      type: contentType,
      post_type: resolvedPostType,
      content_type: contentType,
      text_body: resolvedTextBody,
      poll_data: normalizedPoll,
      poll_expires_at: row.poll_expires_at || normalizedPoll?.expiresAt || null,
      link_preview: parsedLinkPreview,
      reply_policy: resolvedReplyPolicy,
      width: resolvedWidth !== null && resolvedWidth !== undefined ? safeInteger(resolvedWidth, null) : null,
      height: resolvedHeight !== null && resolvedHeight !== undefined ? safeInteger(resolvedHeight, null) : null,
      aspectRatio: numericRatio,
      aspect_ratio: row.aspect_ratio ?? numericRatio,
      url: resolvedVideoUrl || resolvedImageUrl || media?.url || null,
      thumbnail: resolvedThumbnailUrl,
      
      // Legacy flat fields for backward compatibility
      creatorId: ownerId,
      creatorName: creatorDisplayName,
      creatorUsername,
      creatorAvatarUrl: creatorAvatar,
      videoUrl: resolvedVideoUrl,
      imageUrl: resolvedImageUrl,
      thumbnailUrl: resolvedThumbnailUrl,
      thumbnail_url: resolvedThumbnailUrl,
      images: normalizedImages.length > 0 ? normalizedImages : undefined,

      // Canonical nested schema for unified Home/Profile/Upload
      content: {
        videoUrl: resolvedVideoUrl,
        imageUrl: resolvedImageUrl,
        thumbnailUrl: resolvedThumbnailUrl,
        images: normalizedImages.length > 0 ? normalizedImages : undefined,
        width: resolvedWidth !== null && resolvedWidth !== undefined ? safeInteger(resolvedWidth, null) : null,
        height: resolvedHeight !== null && resolvedHeight !== undefined ? safeInteger(resolvedHeight, null) : null,
        aspectRatio: numericRatio,
        caption: row.caption || resolvedTextBody || "",
        text: resolvedTextBody || row.overlay_text || row.caption || "",
      },
      
      creator: {
        id: ownerId,
        username: creatorUsername,
        displayName: creatorDisplayName,
        avatarUrl: creatorAvatar,
        isVerified: row.creator_identity_level === 'Icon' || row.creator_identity_level === 'Legend',
        followerCount: 0
      },

      stats: statsObj,

      // Flat engagement fields for backward compatibility with feedRanker & UI readers
      ...(omitRespectCount ? {} : { totalRespects: respectCount, likeCount: respectCount }),
      comments: commentCount,
      commentCount,
      shares: shareCount,
      saves: saveCount,
      views: viewCount,
      watchCount: viewCount,

      caption: row.caption || "",
      tags: safeTags(row.tags),
      hashtags: safeTags(row.tags),
      category: row.category || null,
      language: row.language || null,
      visibility: row.visibility || (row.is_private ? "private" : "public"),
      location: row.location || null,
      portfolio: safeBoolean(row.portfolio),
      status: row.status || "ready",
      publish_error: isOwner ? (row.publish_error || null) : null,
      scheduled_at: row.scheduled_at || null,
      comments_off_at: commentsOffAt,
      allow_comments: effectiveAllowComments,
      allowComments: effectiveAllowComments,
      allow_reuse: allowReuse,
      allowReuse,
      hide_like_count: hideLikeCount,
      hideLikeCount,
      media_keys: parseJsonField(row.media_keys),

      overlayText: row.overlay_text || null,
      textPosition: row.text_position || "center",
      audioId: row.audio_id || row.audio?.id || null,
      audioName:
        row.audio_name ||
        row.audio_title ||
        row.music_name ||
        row.audio?.title ||
        row.audio?.name ||
        null,
      audioCreator:
        row.audio_creator ||
        row.audio_artist ||
        row.audio?.artist ||
        creatorUsername ||
        creatorDisplayName ||
        null,
      audioUrl: normalizeMediaUrl(row.audio_url || row.audio?.audioUrl || row.audio?.url),
      startTime: safeFloat(row.start_time, 0),
      endTime: row.end_time === null || row.end_time === undefined ? null : safeFloat(row.end_time, 0),
      duration: safeInteger(
        row.duration ?? (row.media_duration_ms ? Math.round(Number(row.media_duration_ms) / 1000) : 0),
        0
      ),
      durationMs: safeInteger(
        row.duration_ms ?? row.media_duration_ms ?? (row.duration ? Number(row.duration) * 1000 : 0),
        0
      ),
      avgCompletionRate: safeFloat(row.avg_completion_rate, 0),

      createdAt: row.created_at ?? null,
      hasRespected: Boolean(row.has_respected),
      hasSaved: Boolean(row.has_saved),
      isFollowingCreator: Boolean(row.is_following_creator),
      
      privacy: {
        hideRespectCount: hideLikeCount,
        hideLikeCount,
        hideShareCount,
        commentsEnabled: effectiveAllowComments,
        allowComments: effectiveAllowComments,
        reuseEnabled: allowReuse,
        allowReuse,
      }
    };
  } catch (err) {
    console.error('[formatPost] failed', {
      post_id: row?.id ?? null,
      field: currentField,
      error: err?.message || String(err),
    });
    const fallbackOwnerId = row?.user_id ?? row?.creator_id ?? null;
    return {
      id: row?.id ?? null,
      type: 'text',
      post_type: row?.post_type || 'text',
      content_type: 'text',
      text_body: typeof row?.text_body === 'string' ? row.text_body : null,
      poll_data: null,
      poll_expires_at: null,
      link_preview: null,
      width: null,
      height: null,
      aspectRatio: null,
      url: null,
      thumbnail: null,
      thumbnail_url: null,
      thumbnailUrl: null,
      videoUrl: null,
      imageUrl: null,
      creatorId: fallbackOwnerId,
      creatorName: '',
      creatorUsername: '',
      creatorAvatarUrl: null,
      creator: {
        id: fallbackOwnerId,
        username: '',
        displayName: '',
        avatarUrl: null,
        isVerified: false,
        followerCount: 0,
      },
      content: {
        videoUrl: null,
        imageUrl: null,
        thumbnailUrl: null,
        width: null,
        height: null,
        aspectRatio: null,
        caption: typeof row?.caption === 'string' ? row.caption : '',
        text: typeof row?.text_body === 'string' ? row.text_body : '',
      },
      stats: { respects: 0, comments: 0, shares: 0, saves: 0, views: 0, totalWatchTime: 0 },
      caption: typeof row?.caption === 'string' ? row.caption : '',
      tags: [],
      hashtags: [],
      status: row?.status || 'ready',
      createdAt: row?.created_at ?? null,
      privacy: {},
    };
  }
};


const normalizeLimit = (value, fallback = 20) => {
  const parsed = parseInt(value, 10);

  if (!Number.isInteger(parsed)) {
    return fallback;
  }

  return Math.min(Math.max(parsed, 1), 50);
};


const normalizeCandidateLimit = (
  value,
  fallback = 200
) => {
  const parsed = parseInt(value, 10);

  if (!Number.isInteger(parsed)) {
    return fallback;
  }

  return Math.min(Math.max(parsed, 20), 500);
};


const normalizeOffset = (value) => {
  const parsed = parseInt(value, 10);

  if (!Number.isInteger(parsed)) {
    return 0;
  }

  return Math.max(parsed, 0);
};


/*
|--------------------------------------------------------------------------
| SQL helpers
|--------------------------------------------------------------------------
*/


const POST_SELECT_COLUMNS = [
  'p.id',
  'p.user_id',
  'p.creator_id',
  'p.creator_name',
  'p.created_at',
  'p.type',
  'p.post_type',
  'p.content_type',
  'p.caption',
  'p.text_body',
  'p.poll_data',
  'p.poll_expires_at',
  'p.link_preview',
  'p.overlay_text',
  'p.text_position',
  'p.video_url',
  'p.image_url',
  'p.images',
  'p.media_url',
  'p.thumbnail_url',
  'p.media_keys',
  'p.aspect_ratio',
  'p.duration',
  'p.duration_ms',
  'p.start_time',
  'p.end_time',
  'p.tags',
  'p.category',
  'p.language',
  'p.niche',
  'p.region',
  'p.location',
  'p.portfolio',
  'p.total_respects',
  'p.comment_count',
  'p.share_count',
  'p.save_count',
  'p.watch_count',
  'p.total_watch_time',
  'p.avg_completion_rate',
  'p.visibility',
  'p.is_private',
  'p.is_deleted',
  'p.moderation_status',
  'p.status',
  'p.publish_error',
  'p.scheduled_at',
  'p.comments_enabled',
  'p.allow_comments',
  'p.comments_off_at',
  'p.reply_policy',
  'p.reuse_enabled',
  'p.allow_reuse',
  'p.hide_like_count',
  'p.hide_respect_count',
  'p.hide_share_count',
  'p.age_restriction',
  'p.sensitivity_level',
  'p.rights_status',
  'p.rights_expires_at',
  'p.safety_score',
].join(',\n  ');

const feedSelect = `
  SELECT
    ${POST_SELECT_COLUMNS},
    u.username AS creator_username,
    u.name AS creator_display_name,
    u.profile_pic AS creator_avatar,
    u.identity_level AS creator_identity_level,


    EXISTS (
      SELECT 1
      FROM respects r
      WHERE r.post_id = p.id
        AND r.user_id = $1
    ) AS has_respected,


    EXISTS (
      SELECT 1
      FROM saved_posts sp
      WHERE sp.post_id = p.id
        AND sp.user_id = $1
    ) AS has_saved,


    (
      SELECT pv.option_index
      FROM post_votes pv
      WHERE pv.post_id = p.id
        AND pv.user_id = $1
      LIMIT 1
    ) AS viewer_vote,


    EXISTS (
      SELECT 1
      FROM follows f
      WHERE f.follower_id = $1
        AND f.following_id = COALESCE(p.user_id, p.creator_id)
    ) AS is_following_creator


  FROM posts p
  LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
`;


/*
|--------------------------------------------------------------------------
| Get feed candidates
|--------------------------------------------------------------------------
*/


const normalizeViewerArg = (viewerOrId, options = {}) => {
  if (viewerOrId && typeof viewerOrId === "object") {
    return {
      userId: viewerOrId.userId ?? viewerOrId.id ?? null,
      isPrivileged: Boolean(viewerOrId.isPrivileged || options.isPrivileged),
    };
  }
  return {
    userId: viewerOrId ?? null,
    isPrivileged: Boolean(options.isPrivileged),
  };
};

const getFeedCandidates = async (
  pool,
  userId,
  candidateLimit = 200,
  options = {}
) => {
  if (!pool) {
    throw new Error("Database pool is required");
  }

  if (!userId) {
    throw new Error("userId is required");
  }

  const safeLimit = normalizeCandidateLimit(
    candidateLimit
  );

  const result = await pool.query(
    `
    ${feedSelect}
    WHERE p.user_id <> $1 AND p.is_deleted = false
    AND COALESCE(p.status, 'ready') = 'ready'
    AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
    AND (
      p.visibility IS NULL
      OR p.visibility = 'public'
      OR (
        p.visibility IN ('friends', 'followers')
        AND EXISTS (
          SELECT 1 FROM follows f_pv
          WHERE f_pv.follower_id = $1
            AND f_pv.following_id = COALESCE(p.user_id, p.creator_id)
        )
      )
    )
    ${getSafetyWhereClause({ isPrivileged: Boolean(options.isPrivileged) })}
    ORDER BY p.created_at DESC NULLS LAST, p.id DESC
    LIMIT $2
    `,
    [userId, safeLimit]
  );

  return result.rows
    .map((row) => formatPost(row, { viewerId: userId }))
    .filter((post) => post !== null);
};


/*
|--------------------------------------------------------------------------
| Get normal feed posts
|--------------------------------------------------------------------------
*/


const getFeedPosts = async (
  pool,
  userId,
  limit = 20,
  offset = 0,
  options = {}
) => {
  if (!pool) {
    throw new Error("Database pool is required");
  }

  if (!userId) {
    throw new Error("userId is required");
  }

  const safeLimit = normalizeLimit(limit);
  const safeOffset = normalizeOffset(offset);

  const result = await pool.query(
    `
    ${feedSelect}
    WHERE p.user_id <> $1 AND p.is_deleted = false
    AND COALESCE(p.status, 'ready') = 'ready'
    AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
    AND (
      p.visibility IS NULL
      OR p.visibility = 'public'
      OR (
        p.visibility IN ('friends', 'followers')
        AND EXISTS (
          SELECT 1 FROM follows f_pv
          WHERE f_pv.follower_id = $1
            AND f_pv.following_id = COALESCE(p.user_id, p.creator_id)
        )
      )
    )
    ${getSafetyWhereClause({ isPrivileged: Boolean(options.isPrivileged) })}
    ORDER BY p.created_at DESC NULLS LAST, p.id DESC
    LIMIT $2
    OFFSET $3
    `,
    [
      userId,
      safeLimit,
      safeOffset,
    ]
  );

  return result.rows
    .map((row) => formatPost(row, { viewerId: userId }))
    .filter((post) => post !== null);
};


/*
|--------------------------------------------------------------------------
| Get posts by creator
|--------------------------------------------------------------------------
*/


const getPostsByCreator = async (
  pool,
  creatorId,
  viewerOrId = null,
  limit = 50,
  options = {}
) => {
  if (!pool) {
    throw new Error("Database pool is required");
  }

  if (!creatorId) {
    throw new Error("creatorId is required");
  }

  const { userId, isPrivileged } = normalizeViewerArg(viewerOrId, options);
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
  const visPredicate = buildVisibilityPredicate({
    viewerParam: '$2',
    userAlias: 'u',
    postAlias: 'p',
    isPrivileged,
  });

  const result = await pool.query(
    `
    SELECT
      ${POST_SELECT_COLUMNS},


      CASE
        WHEN $2::int IS NULL THEN false
        ELSE EXISTS (
          SELECT 1
          FROM respects r
          WHERE r.post_id = p.id
            AND r.user_id = $2
        )
      END AS has_respected,


      CASE
        WHEN $2::int IS NULL THEN false
        ELSE EXISTS (
          SELECT 1
          FROM follows f
          WHERE f.follower_id = $2
            AND f.following_id = COALESCE(p.user_id, p.creator_id)
        )
      END AS is_following_creator,


      CASE
        WHEN $2::int IS NULL THEN false
        ELSE EXISTS (
          SELECT 1
          FROM saved_posts sp
          WHERE sp.post_id = p.id
            AND sp.user_id = $2
        )
      END AS has_saved,


      CASE
        WHEN $2::int IS NULL THEN NULL
        ELSE (
          SELECT pv.option_index
          FROM post_votes pv
          WHERE pv.post_id = p.id
            AND pv.user_id = $2
          LIMIT 1
        )
      END AS viewer_vote,

      u.username AS creator_username,
      u.name AS creator_display_name,
      u.profile_pic AS creator_avatar,
      u.identity_level AS creator_identity_level

    FROM posts p
    LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
    WHERE p.user_id = $1
      AND p.is_deleted = false
      AND (
        ($2::int IS NOT NULL AND COALESCE(p.user_id, p.creator_id) = $2::int)
        OR (
          COALESCE(p.status, 'ready') = 'ready'
          AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
          AND (
            p.visibility IS NULL
            OR p.visibility = 'public'
            OR (
              $2::int IS NOT NULL
              AND p.visibility IN ('friends', 'followers')
              AND EXISTS (
                SELECT 1 FROM follows f_pv
                WHERE f_pv.follower_id = $2::int
                  AND f_pv.following_id = COALESCE(p.user_id, p.creator_id)
              )
            )
          )
        )
      )
      AND ${visPredicate}
    ORDER BY p.created_at DESC NULLS LAST, p.id DESC
    LIMIT $3
    `,
    [creatorId, userId, safeLimit]
  );

  return result.rows
    .map((row) => formatPost(row, { viewerId: userId }))
    .filter((post) => post !== null);
};


/*
|--------------------------------------------------------------------------
| Get one post
|--------------------------------------------------------------------------
*/


const getPostById = async (
  pool,
  postId,
  viewerOrId = null,
  options = {}
) => {
  if (!pool) {
    throw new Error("Database pool is required");
  }

  if (!postId) {
    return null;
  }

  const { userId, isPrivileged } = normalizeViewerArg(viewerOrId, options);
  const visPredicate = buildVisibilityPredicate({
    viewerParam: '$2',
    userAlias: 'u',
    postAlias: 'p',
    isPrivileged,
  });

  const result = await pool.query(
    `
    SELECT
      ${POST_SELECT_COLUMNS},


      CASE
        WHEN $2::int IS NULL THEN false
        ELSE EXISTS (
          SELECT 1
          FROM respects r
          WHERE r.post_id = p.id
            AND r.user_id = $2
        )
      END AS has_respected,


      CASE
        WHEN $2::int IS NULL THEN false
        ELSE EXISTS (
          SELECT 1
          FROM follows f
          WHERE f.follower_id = $2
            AND f.following_id = COALESCE(p.user_id, p.creator_id)
        )
      END AS is_following_creator,


      CASE
        WHEN $2::int IS NULL THEN false
        ELSE EXISTS (
          SELECT 1
          FROM saved_posts sp
          WHERE sp.post_id = p.id
            AND sp.user_id = $2
        )
      END AS has_saved,


      CASE
        WHEN $2::int IS NULL THEN NULL
        ELSE (
          SELECT pv.option_index
          FROM post_votes pv
          WHERE pv.post_id = p.id
            AND pv.user_id = $2
          LIMIT 1
        )
      END AS viewer_vote,

      u.username AS creator_username,
      u.name AS creator_display_name,
      u.profile_pic AS creator_avatar,
      u.identity_level AS creator_identity_level

    FROM posts p
    LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
    WHERE p.id = $1
      AND p.is_deleted = false
      AND COALESCE(p.moderation_status, 'approved') NOT IN ('removed', 'rejected', 'blocked')
      AND (
        ($2::int IS NOT NULL AND COALESCE(p.user_id, p.creator_id) = $2::int)
        OR (
          COALESCE(p.status, 'ready') = 'ready'
          AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
        )
      )
      AND (
        p.visibility IS NULL
        OR p.visibility IN ('public')
        OR (
          $2::int IS NOT NULL
          AND (
            u.id = $2::int
            OR (
              p.visibility IN ('friends', 'followers')
              AND EXISTS (
                SELECT 1 FROM follows f_vis
                WHERE f_vis.follower_id = $2::int
                  AND f_vis.following_id = u.id
              )
            )
          )
        )
      )
      AND ${visPredicate}
    LIMIT 1
    `,
    [postId, userId]
  );

  if (result.rows.length === 0) {
    return null;
  }

  return formatPost(result.rows[0], { viewerId: userId });
};


/*
|--------------------------------------------------------------------------
| Create post
|--------------------------------------------------------------------------
*/


const createPost = async (pool, data = {}) => {
  if (!pool) {
    throw new Error("Database pool is required");
  }

  const {
    creatorId,
    creatorName,
    videoUrl,
    imageUrl,
    thumbnailUrl,
    images,
    type,
    postType,
    contentType,
    caption,
    textBody,
    pollData,
    pollExpiresAt,
    linkPreview,
    replyPolicy,
    moderationStatus,
    tags,
    overlayText,
    textPosition,
    startTime,
    endTime,
    region,
    visibility,
    category,
    commentsEnabled,
    allowComments,
    reuseEnabled,
    allowReuse,
    hideLikeCount,
    hideRespectCount,
    scheduledAt,
    commentsOffAt,
    location,
    portfolio,
    status,
    publishError,
    mediaKeys,
    width,
    height,
    aspectRatio,
    duration,
  } = data;

  if (!creatorId) {
    throw new Error("creatorId is required");
  }

  if (!creatorName) {
    throw new Error("creatorName is required");
  }

  const normalizedPostType = ["video", "photo", "text", "poll"].includes(String(postType || "").toLowerCase())
    ? String(postType).toLowerCase()
    : contentType === "text"
    ? "text"
    : imageUrl && !videoUrl
    ? "photo"
    : "video";
  const isTextPostType = normalizedPostType === "text" || normalizedPostType === "poll" || contentType === "text";

  if (!isTextPostType && !videoUrl && !imageUrl) {
    throw new Error("videoUrl or imageUrl is required");
  }

  const resolvedContentType = contentType || (isTextPostType ? "text" : imageUrl && !videoUrl ? "image" : "video");
  const resolvedType = type || (isTextPostType ? normalizedPostType : resolvedContentType);
  const effectiveCommentsBool =
    allowComments !== undefined
      ? Boolean(allowComments)
      : commentsEnabled !== undefined
      ? Boolean(commentsEnabled)
      : true;
  const effectiveReuseBool =
    allowReuse !== undefined
      ? Boolean(allowReuse)
      : reuseEnabled !== undefined
      ? Boolean(reuseEnabled)
      : true;
  const effectiveHideLikes = Boolean(hideLikeCount ?? hideRespectCount ?? false);
  const normalizedReplyPolicy = ["everyone", "friends", "no_one"].includes(String(replyPolicy || "").toLowerCase())
    ? String(replyPolicy).toLowerCase()
    : !effectiveCommentsBool
    ? "no_one"
    : "everyone";
  const normalizedVis = ["public", "friends", "private"].includes(String(visibility || "").toLowerCase())
    ? String(visibility).toLowerCase()
    : "public";

  const postTags = safeTags(tags);

  const normalizedImagesList = Array.isArray(images) && images.length > 0
    ? images.map((img) => normalizeMediaUrl(typeof img === "string" ? img : img?.url)).filter(Boolean)
    : null;
  const resolvedPrimaryImage = imageUrl
    ? normalizeMediaUrl(imageUrl)
    : normalizedImagesList && normalizedImagesList.length > 0
    ? normalizedImagesList[0]
    : null;
  const resolvedModerationStatus = moderationStatus || "approved";
  const resolvedStatus = status || "ready";

  const result = await pool.query(
    `
    INSERT INTO posts (
      user_id,
      creator_id,
      creator_name,
      type,
      post_type,
      content_type,
      video_url,
      image_url,
      thumbnail_url,
      images,
      caption,
      text_body,
      poll_data,
      poll_expires_at,
      link_preview,
      reply_policy,
      moderation_status,
      tags,
      overlay_text,
      text_position,
      start_time,
      end_time,
      region,
      visibility,
      is_private,
      category,
      comments_enabled,
      reuse_enabled,
      hide_like_count,
      hide_respect_count,
      allow_comments,
      allow_reuse,
      scheduled_at,
      comments_off_at,
      location,
      portfolio,
      status,
      media_keys,
      duration
    )
    VALUES (
      $1,
      $1,
      $2,
      $3,
      $4,
      $5,
      $6,
      $7,
      $8,
      $9,
      $10,
      $11,
      $12,
      $13,
      $14,
      $15,
      $16,
      $17,
      $18,
      $19,
      $20,
      $21,
      $22,
      $23,
      $24,
      $25,
      $26,
      $27,
      $28,
      $29,
      $30,
      $31,
      $32,
      $33,
      $34,
      $35,
      $36,
      $37,
      $38
    )
    RETURNING *
    `,
    [
      creatorId,
      creatorName,
      resolvedType,
      normalizedPostType,
      resolvedContentType,
      videoUrl ? normalizeMediaUrl(videoUrl) : null,
      resolvedPrimaryImage,
      thumbnailUrl ? normalizeMediaUrl(thumbnailUrl) : null,
      normalizedImagesList ? JSON.stringify(normalizedImagesList) : null,
      caption || textBody || null,
      textBody || null,
      pollData ? JSON.stringify(pollData) : null,
      pollExpiresAt || null,
      linkPreview ? JSON.stringify(linkPreview) : null,
      normalizedReplyPolicy,
      resolvedModerationStatus,
      postTags,
      overlayText || null,
      textPosition || "center",
      safeFloat(startTime, 0),
      endTime === undefined ||
      endTime === null
        ? null
        : safeFloat(endTime, 0),
      region || "local",
      normalizedVis,
      normalizedVis === "private",
      category || null,
      normalizedReplyPolicy !== "no_one" && effectiveCommentsBool,
      effectiveReuseBool,
      effectiveHideLikes,
      effectiveHideLikes,
      normalizedReplyPolicy !== "no_one" && effectiveCommentsBool,
      effectiveReuseBool,
      scheduledAt || null,
      commentsOffAt || null,
      location ? String(location).trim().slice(0, 120) : null,
      Boolean(portfolio),
      resolvedStatus,
      mediaKeys ? JSON.stringify(mediaKeys) : null,
      duration !== undefined && duration !== null && Number.isFinite(Number(duration))
        ? Math.round(Number(duration))
        : null,
    ]
  );

  return formatPost(
    {
      ...result.rows[0],
      width: width ?? null,
      height: height ?? null,
      aspect_ratio: aspectRatio ?? null,
      duration: result.rows[0]?.duration ?? duration ?? null,
      viewer_vote: null,
      has_respected: false,
      is_following_creator: false,
    },
    { viewerId: creatorId }
  );
};


module.exports = {
  POST_SELECT_COLUMNS,
  formatPost,
  getFeedPosts,
  getFeedCandidates,
  getPostsByCreator,
  getPostById,
  createPost,
};
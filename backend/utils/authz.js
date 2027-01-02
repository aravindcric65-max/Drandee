'use strict';

/**
 * Central Authorisation Helpers (D1)
 *
 * Single source of truth for object-level ownership and visibility checks.
 * Wraps utils/visibility.js so every route enforces identical fail-closed rules
 * and never leaks private resource existence.
 */

const {
  getViewerFromReq,
  canViewerSeeUser,
  canViewerSeePost,
  isPrivilegedRole,
} = require('./visibility');

function extractViewer(viewerOrId, options = {}) {
  if (viewerOrId && typeof viewerOrId === 'object' && 'userId' in viewerOrId) {
    return {
      userId: viewerOrId.userId ?? null,
      role: String(viewerOrId.role || 'USER').toUpperCase(),
      isPrivileged: Boolean(options.allowAdmin && isPrivilegedRole(viewerOrId.role)),
    };
  }
  if (viewerOrId && typeof viewerOrId === 'object' && viewerOrId.auth) {
    const v = getViewerFromReq(viewerOrId);
    return {
      userId: v.userId ?? null,
      role: String(v.role || 'USER').toUpperCase(),
      isPrivileged: Boolean(options.allowAdmin && v.isPrivileged),
    };
  }
  const parsed = Number.isInteger(Number(viewerOrId)) ? Number(viewerOrId) : null;
  return {
    userId: parsed && parsed > 0 ? parsed : null,
    role: 'USER',
    isPrivileged: false,
  };
}

function isOwner(viewerOrId, ownerId) {
  const viewer = extractViewer(viewerOrId);
  if (viewer.userId == null || ownerId == null) return false;
  return String(viewer.userId) === String(ownerId);
}

/**
 * Returns { allowed, reason, statusCode, post, userVisibility }
 * Never throws on bad IDs (returns allowed:false, statusCode:400/404).
 */
async function canViewPost(pool, viewerOrId, postOrId, options = {}) {
  const viewer = extractViewer(viewerOrId, options);
  if (!postOrId) {
    return { allowed: false, reason: 'not_found', statusCode: 404, post: null };
  }

  let targetId = postOrId;
  if (typeof postOrId === 'object') {
    targetId = postOrId.id;
    if (!targetId) {
      const ownerId = postOrId.user_id ?? postOrId.creator_id ?? null;
      const owned = isOwner(viewer, ownerId);
      if (postOrId.is_deleted) {
        return { allowed: false, reason: 'not_found', statusCode: 404, post: null };
      }
      if (postOrId.is_private && !owned && !viewer.isPrivileged) {
        return { allowed: false, reason: 'not_found', statusCode: 404, post: postOrId };
      }
      return { allowed: true, reason: owned ? 'owner' : 'public', statusCode: 200, post: postOrId };
    }
  }

  const vis = await canViewerSeePost(pool, { userId: viewer.userId, isPrivileged: viewer.isPrivileged }, targetId, {
    checkBlocks: options.checkBlocks !== false,
    checkActive: options.checkActive !== false,
    isPrivileged: viewer.isPrivileged,
  });

  if (!vis.allowed) {
    return {
      ...vis,
      statusCode: 404,
    };
  }
  return { ...vis, statusCode: 200 };
}

function canEditPost(viewerOrId, post, options = {}) {
  if (!post || post.is_deleted === true) return false;
  const viewer = extractViewer(viewerOrId, options);
  if (!viewer.userId) return false;
  const ownerId = post.user_id ?? post.creator_id ?? post.post_owner_id ?? null;
  if (isOwner(viewer, ownerId)) return true;
  if (options.allowAdmin && viewer.isPrivileged) return true;
  return false;
}

function canDeleteComment(viewerOrId, comment, post = null, options = {}) {
  if (!comment) return false;
  const viewer = extractViewer(viewerOrId, options);
  if (!viewer.userId) return false;
  const commentOwnerId = comment.user_id ?? comment.author_id ?? null;
  if (isOwner(viewer, commentOwnerId)) return true;
  const postOwnerId = post ? (post.user_id ?? post.creator_id ?? null) : (comment.post_owner_id ?? null);
  if (postOwnerId != null && isOwner(viewer, postOwnerId)) return true;
  if (options.allowAdmin && viewer.isPrivileged) return true;
  return false;
}

async function canViewProfile(pool, viewerOrId, targetOrId, options = {}) {
  const viewer = extractViewer(viewerOrId, options);
  const vis = await canViewerSeeUser(
    pool,
    { userId: viewer.userId, isPrivileged: viewer.isPrivileged },
    targetOrId,
    {
      checkBlocks: options.checkBlocks !== false,
      checkActive: options.checkActive !== false,
      isPrivileged: viewer.isPrivileged,
    }
  );
  const statusCode =
    vis.allowed
      ? 200
      : vis.reason === 'not_found' || vis.reason === 'blocked' || vis.reason === 'inactive'
        ? 404
        : 403;
  return { ...vis, statusCode };
}

module.exports = {
  isOwner,
  canViewPost,
  canEditPost,
  canDeleteComment,
  canViewProfile,
};

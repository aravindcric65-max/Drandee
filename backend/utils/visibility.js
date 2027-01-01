'use strict';

const PRIVILEGED_ROLES = new Set(['ADMIN', 'MODERATOR']);
const INACTIVE_STATUSES = new Set(['DEACTIVATED', 'DELETED', 'SUSPENDED']);

const SAFE_PROFILE_SHELL_FIELDS = [
  'id',
  'name',
  'username',
  'profilePic',
  'bio',
  'followersCount',
  'followingCount',
  'isProtected',
  'isFollowing',
  'requestPending',
];

function isPrivilegedRole(role) {
  if (!role || typeof role !== 'string') return false;
  return PRIVILEGED_ROLES.has(role.trim().toUpperCase());
}

/**
 * Standard viewer context for normal user-facing routes (feeds, home, search, discover,
 * bookmarks, activity, profiles, posts, media, engagement).
 * ALWAYS forces isPrivileged: false so admins/moderators never bypass private accounts
 * outside dedicated admin/report-review routes.
 */
function getViewerFromReq(req) {
  if (!req || !req.auth || req.auth.userId == null) {
    return { userId: null, role: null, isPrivileged: false };
  }
  if (req.auth.accountStatus && INACTIVE_STATUSES.has(String(req.auth.accountStatus).toUpperCase())) {
    return { userId: null, role: null, isPrivileged: false };
  }
  return {
    userId: req.auth.userId,
    role: req.auth.role || null,
    isPrivileged: false,
  };
}

/**
 * Privileged viewer context strictly for admin / report-review routes guarded by requireRole(...).
 * Reads role ONLY from verified server-side req.auth (populated from PostgreSQL users.role via
 * Firebase UID in middleware/auth.js), NEVER from req.headers, req.body, or req.query.
 */
function getPrivilegedReviewViewer(req) {
  if (!req || !req.auth || req.auth.userId == null) {
    return { userId: null, role: null, isPrivileged: false };
  }
  if (req.auth.accountStatus && INACTIVE_STATUSES.has(String(req.auth.accountStatus).toUpperCase())) {
    return { userId: null, role: null, isPrivileged: false };
  }
  const verifiedRole = req.auth.role || null;
  return {
    userId: req.auth.userId,
    role: verifiedRole,
    isPrivileged: isPrivilegedRole(verifiedRole),
  };
}

/**
 * Resolve an optional authenticated viewer from req.auth or Bearer Firebase token.
 * Fails closed to anonymous ({ userId: null, role: null, isPrivileged: false }) if invalid/missing.
 * Always sets isPrivileged: false.
 */
async function resolveOptionalViewer(req, pool) {
  const existing = getViewerFromReq(req);
  if (existing.userId != null) {
    return existing;
  }

  const authHeader = req?.headers?.authorization;
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { userId: null, role: null, isPrivileged: false };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { userId: null, role: null, isPrivileged: false };
  }

  try {
    const { getAuth } = require('../config/firebase');
    const decoded = await getAuth().verifyIdToken(token);
    if (!decoded || !decoded.uid) {
      return { userId: null, role: null, isPrivileged: false };
    }

    const uRes = await pool.query(
      'SELECT id, role, account_status FROM users WHERE firebase_uid = $1 LIMIT 1',
      [decoded.uid]
    );
    if (!uRes.rows || uRes.rows.length === 0) {
      return { userId: null, role: null, isPrivileged: false };
    }

    const row = uRes.rows[0];
    if (row.account_status && INACTIVE_STATUSES.has(String(row.account_status).toUpperCase())) {
      return { userId: null, role: null, isPrivileged: false };
    }

    return {
      userId: row.id,
      role: row.role || null,
      isPrivileged: false,
    };
  } catch (_) {
    return { userId: null, role: null, isPrivileged: false };
  }
}

/**
 * Enforce non-cacheable, Authorization-varied headers on viewer-dependent endpoints.
 */
function applyPrivateNoStore(res) {
  if (!res || typeof res.set !== 'function') return;
  res.set('Cache-Control', 'private, no-store');
  if (typeof res.vary === 'function') {
    res.vary('Authorization');
  } else {
    res.set('Vary', 'Authorization');
  }
}

function normalizeViewerArg(viewerOrId, options = {}) {
  if (viewerOrId && typeof viewerOrId === 'object') {
    const userId = viewerOrId.userId ?? viewerOrId.id ?? null;
    const role = viewerOrId.role ?? null;
    // isPrivileged must be explicitly opted into (e.g. via getPrivilegedReviewViewer on admin routes)
    const isPrivileged = Boolean(viewerOrId.isPrivileged === true || options.isPrivileged === true);
    return { userId, role, isPrivileged };
  }
  return {
    userId: viewerOrId ?? null,
    role: null,
    isPrivileged: Boolean(options.isPrivileged === true),
  };
}

/**
 * Builds the canonical SQL visibility predicate for protected accounts (and optional p.is_private).
 *
 * Variants handled:
 * - isPrivileged === true (admin/report-review routes only): `(1 = 1)`
 * - viewerParam === null: anonymous SQL (no $viewer param bound) -> checks only `is_protected IS NOT TRUE` (+ `p.is_private`)
 * - viewerParam provided (e.g. '$1', '$2'): handles NULL ($viewer::int IS NOT NULL), owner (u.id = $viewer::int),
 *   approved follower (EXISTS SELECT 1 FROM follows f_priv ...), and public non-protected accounts.
 */
function buildVisibilityPredicate({
  viewerParam = '$1',
  userAlias = 'u',
  postAlias = 'p',
  isPrivileged = false,
  checkPostPrivate = true,
  allowOrphanUser = false,
} = {}) {
  if (isPrivileged === true) {
    return '(1 = 1)';
  }

  const userExpr = allowOrphanUser
    ? `(${userAlias}.id IS NULL OR ${userAlias}.is_protected IS NOT TRUE)`
    : `${userAlias}.is_protected IS NOT TRUE`;
  const postExpr = checkPostPrivate && postAlias
    ? ` AND COALESCE(${postAlias}.is_private, false) IS NOT TRUE`
    : '';
  const publicCond = `(${userExpr}${postExpr})`;

  if (viewerParam === null || viewerParam === undefined) {
    return publicCond;
  }

  const v = String(viewerParam);
  return `(
    ${publicCond}
    OR (
      ${v}::int IS NOT NULL
      AND (
        ${userAlias}.id = ${v}::int
        OR EXISTS (
          SELECT 1 FROM follows f_priv
          WHERE f_priv.follower_id = ${v}::int
            AND f_priv.following_id = ${userAlias}.id
        )
      )
    )
  )`;
}

/**
 * Checks whether viewer can view full private-protected resources owned by target (or targetId).
 *
 * Options:
 * - checkBlocks (default false): enforce bidirectional user_blocks check for routes that block-gate.
 * - checkActive (default false): enforce account_status === 'ACTIVE' for routes that gate inactive users.
 * - isPrivileged (default false): explicit bypass ONLY from admin/report-review routes.
 */
async function canViewerSeeUser(pool, viewerOrId, targetOrId, options = {}) {
  if (!pool) throw new Error('Database pool is required');

  const viewer = normalizeViewerArg(viewerOrId, options);
  const viewerId = viewer.userId;
  const checkBlocks = Boolean(options.checkBlocks);
  const checkActive = Boolean(options.checkActive);

  let targetRow = null;
  let targetId = null;

  if (targetOrId && typeof targetOrId === 'object') {
    targetRow = targetOrId;
    targetId = targetOrId.id;
  } else {
    const parsed = parseInt(targetOrId, 10);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return {
        allowed: false,
        reason: 'invalid_target',
        target: null,
        isProtected: false,
        isOwner: false,
        isFollower: false,
        isBlocked: false,
        isPrivileged: viewer.isPrivileged,
      };
    }
    targetId = parsed;
    const tRes = await pool.query(
      'SELECT id, is_protected, account_status FROM users WHERE id = $1 LIMIT 1',
      [targetId]
    );
    targetRow = tRes.rows[0] || null;
  }

  if (!targetRow) {
    return {
      allowed: false,
      reason: 'not_found',
      target: null,
      isProtected: false,
      isOwner: false,
      isFollower: false,
      isBlocked: false,
      isPrivileged: viewer.isPrivileged,
    };
  }

  const isOwner = viewerId != null && String(viewerId) === String(targetRow.id);
  const isProtected = targetRow.is_protected === true;

  if (
    checkActive &&
    targetRow.account_status &&
    targetRow.account_status !== 'ACTIVE' &&
    !isOwner &&
    !viewer.isPrivileged
  ) {
    return {
      allowed: false,
      reason: 'inactive',
      target: targetRow,
      isProtected,
      isOwner,
      isFollower: false,
      isBlocked: false,
      isPrivileged: viewer.isPrivileged,
    };
  }

  if (isOwner) {
    return {
      allowed: true,
      reason: 'owner',
      target: targetRow,
      isProtected,
      isOwner: true,
      isFollower: false,
      isBlocked: false,
      isPrivileged: viewer.isPrivileged,
    };
  }

  if (viewer.isPrivileged) {
    return {
      allowed: true,
      reason: 'privileged',
      target: targetRow,
      isProtected,
      isOwner: false,
      isFollower: false,
      isBlocked: false,
      isPrivileged: true,
    };
  }

  let isFollower = false;
  if (viewerId != null) {
    const needBlockCheck = Boolean(checkBlocks);
    const [blockRes, fRes] = await Promise.all([
      needBlockCheck
        ? pool.query(
            `SELECT 1 FROM user_blocks
             WHERE (blocker_id = $1 AND blocked_id = $2)
                OR (blocker_id = $2 AND blocked_id = $1)
             LIMIT 1`,
            [viewerId, targetRow.id]
          )
        : Promise.resolve(null),
      pool.query(
        'SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2 LIMIT 1',
        [viewerId, targetRow.id]
      ),
    ]);
    if (blockRes && blockRes.rows.length > 0) {
      return {
        allowed: false,
        reason: 'blocked',
        target: targetRow,
        isProtected,
        isOwner: false,
        isFollower: false,
        isBlocked: true,
        isPrivileged: false,
      };
    }
    isFollower = fRes.rows.length > 0;
  }

  if (!isProtected) {
    return {
      allowed: true,
      reason: isFollower ? 'follower' : 'public',
      target: targetRow,
      isProtected: false,
      isOwner: false,
      isFollower,
      isBlocked: false,
      isPrivileged: false,
    };
  }

  if (viewerId == null) {
    return {
      allowed: false,
      reason: 'anonymous',
      target: targetRow,
      isProtected: true,
      isOwner: false,
      isFollower: false,
      isBlocked: false,
      isPrivileged: false,
    };
  }

  return {
    allowed: isFollower,
    reason: isFollower ? 'follower' : 'protected',
    target: targetRow,
    isProtected: true,
    isOwner: false,
    isFollower,
    isBlocked: false,
    isPrivileged: false,
  };
}

/**
 * Checks whether viewer can view/interact with a post by postId.
 */
async function canViewerSeePost(pool, viewerOrId, postId, options = {}) {
  if (!pool) throw new Error('Database pool is required');
  const pid = parseInt(postId, 10);
  if (!Number.isInteger(pid) || pid <= 0) {
    return { allowed: false, reason: 'invalid_post', post: null };
  }

  const pRes = await pool.query(
    `SELECT
       p.id,
       COALESCE(p.user_id, p.creator_id) AS owner_id,
       p.is_deleted,
       p.is_private,
       p.moderation_status,
       u.id AS target_user_id,
       u.is_protected,
       u.account_status
     FROM posts p
     LEFT JOIN users u ON COALESCE(p.user_id, p.creator_id) = u.id
     WHERE p.id = $1
     LIMIT 1`,
    [pid]
  );

  if (pRes.rows.length === 0) {
    return { allowed: false, reason: 'not_found', post: null };
  }

  const row = pRes.rows[0];
  const viewer = normalizeViewerArg(viewerOrId, options);
  const ownerId = row.owner_id ?? row.user_id ?? row.creator_id ?? row.post_owner_id ?? null;
  const isOwner = viewer.userId != null && ownerId != null && String(viewer.userId) === String(ownerId);

  if (row.is_deleted === true) {
    return { allowed: false, reason: 'not_found', post: null };
  }

  const resolvedTargetId = row.target_user_id ?? ownerId;
  const targetObj = resolvedTargetId != null
    ? { id: resolvedTargetId, is_protected: row.is_protected, account_status: row.account_status }
    : null;

  if (!targetObj) {
    if (row.is_private === true && !isOwner && !viewer.isPrivileged) {
      return { allowed: false, reason: 'protected', post: row };
    }
    return { allowed: true, reason: 'public', post: row };
  }

  const userVis = await canViewerSeeUser(pool, viewer, targetObj, options);
  if (!userVis.allowed) {
    return { allowed: false, reason: userVis.reason, post: row, userVisibility: userVis };
  }

  if (row.is_private === true && !userVis.isOwner && !userVis.isFollower && !userVis.isPrivileged) {
    return { allowed: false, reason: 'post_private', post: row, userVisibility: userVis };
  }

  return { allowed: true, reason: userVis.reason, post: row, userVisibility: userVis };
}

/**
 * Formats a protected profile shell for non-approved viewers:
 * exposes ONLY name, avatar (profilePic), username, bio, basic counts (followersCount, followingCount),
 * and relation status (isProtected, isFollowing, requestPending).
 * Hides starFriends, featuredPosts, engagement stats (totalRespects, badge), location, niche, etc.
 */
function buildProtectedProfileShell(formattedUser, { isFollowing = false, requestPending = false } = {}) {
  if (!formattedUser) return null;
  return {
    id: formattedUser.id,
    name: formattedUser.name || '',
    username: formattedUser.username || '',
    profilePic: formattedUser.profilePic ?? null,
    bio: formattedUser.bio || '',
    followersCount: Number(formattedUser.followersCount) || 0,
    followingCount: Number(formattedUser.followingCount) || 0,
    isProtected: true,
    isFollowing: Boolean(isFollowing),
    requestPending: Boolean(requestPending),
  };
}

/**
 * Safely checks whether a PostgreSQL error represents a missing follow_requests table/column.
 */
function isMissingFollowRequestsSchemaError(err) {
  return Boolean(err && (err.code === '42P01' || err.code === '42703'));
}

module.exports = {
  SAFE_PROFILE_SHELL_FIELDS,
  isPrivilegedRole,
  getViewerFromReq,
  getPrivilegedReviewViewer,
  resolveOptionalViewer,
  applyPrivateNoStore,
  buildVisibilityPredicate,
  canViewerSeeUser,
  canViewerSeePost,
  buildProtectedProfileShell,
  isMissingFollowRequestsSchemaError,
};

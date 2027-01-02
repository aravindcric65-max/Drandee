/**
 * Notification Service
 * Centralized utility for creating notifications across the platform
 * Used by engagement routes, user routes, etc.
 */

const NOTIFICATION_TYPES = {
  RESPECT: 'respect',
  LIKE: 'like',
  COMMENT: 'comment',
  REPLY: 'reply',
  FOLLOW: 'follow',
  FOLLOW_REQUEST: 'follow_request',
  FOLLOW_REQUEST_ACCEPTED: 'follow_request_accepted',
  MENTION: 'mention',
  POST_FEATURED: 'post_featured',
  MILESTONE: 'milestone',
  SYSTEM: 'system'
};

const PREFERENCE_COLUMN_BY_TYPE = {
  respect: 'respect_enabled',
  like: 'respect_enabled',
  comment: 'comment_enabled',
  reply: 'reply_enabled',
  follow: 'follow_enabled',
  follow_request: 'follow_enabled',
  follow_request_accepted: 'follow_enabled',
  mention: 'mention_enabled',
  system: 'system_enabled',
  milestone: 'system_enabled',
  post_featured: 'system_enabled',
};

const DEFAULT_TITLES = {
  respect: 'New Respect',
  comment: 'New Comment',
  reply: 'New Reply',
  follow: 'New Follower',
  follow_request: 'Follow Request',
  follow_request_accepted: 'Follow Request Accepted',
  mention: 'New Mention',
  post_featured: 'Post Featured',
  milestone: 'Milestone',
  system: 'Notification',
};

async function isNotificationEnabled(pool, userId, type) {
  const prefCol = PREFERENCE_COLUMN_BY_TYPE[type];
  if (!prefCol || !pool || typeof pool.query !== 'function') return true;
  try {
    const res = await pool.query(
      `SELECT respect_enabled, comment_enabled, reply_enabled, follow_enabled, mention_enabled, system_enabled
       FROM notification_preferences
       WHERE user_id = $1
       LIMIT 1`,
      [userId]
    );
    const row = res?.rows?.[0];
    if (!row) return true;
    return row[prefCol] !== false;
  } catch (err) {
    // Graceful fallback when preference table is unprovisioned in older/test schemas
    if (err?.code === '42P01' || err?.code === '42703') return true;
    return true;
  }
}

/**
 * Create a notification using only existing production notifications columns:
 * (user_id, type, actor_id, actor_name, actor_avatar, title, message, post_id, read, created_at)
 */
async function createNotification(pool, options) {
  const {
    userId,
    type,
    actorId,
    postId = null,
    title = null,
    message = null,
    actorName = null,
    actorAvatar = null,
    metadata = null,
  } = options || {};

  if (!userId || !type || !actorId) {
    throw new Error('userId, type, and actorId are required');
  }

  if (!Object.values(NOTIFICATION_TYPES).includes(type)) {
    throw new Error(`Invalid notification type: ${type}`);
  }

  const normalizedType = type === NOTIFICATION_TYPES.LIKE ? NOTIFICATION_TYPES.RESPECT : type;

  // Don't send notification if user is notifying themselves
  if (String(userId) === String(actorId)) {
    return null;
  }

  const enabled = await isNotificationEnabled(pool, userId, normalizedType);
  if (!enabled) {
    return null;
  }

  let resolvedActorName = actorName;
  let resolvedActorAvatar = actorAvatar;
  if (resolvedActorName == null || resolvedActorAvatar === undefined) {
    try {
      const actorRes = await pool.query(
        'SELECT name, profile_pic FROM users WHERE id = $1 LIMIT 1',
        [actorId]
      );
      const actor = actorRes?.rows?.[0];
      if (actor) {
        if (resolvedActorName == null) resolvedActorName = actor.name || null;
        if (resolvedActorAvatar === undefined || resolvedActorAvatar === null) {
          resolvedActorAvatar = actor.profile_pic || null;
        }
      }
    } catch (_) {
      // Non-fatal; insert continues with null actor metadata if lookup fails
    }
  }

  const resolvedTitle = title || DEFAULT_TITLES[normalizedType] || 'Notification';
  let resolvedMessage = message != null ? String(message) : null;
  if (!resolvedMessage && metadata && typeof metadata.summary === 'string') {
    resolvedMessage = metadata.summary;
  }

  try {
    const result = await pool.query(
      `INSERT INTO notifications
       (user_id, type, actor_id, post_id, actor_name, actor_avatar, title, message, read, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, NOW())
       RETURNING *`,
      [
        userId,
        normalizedType,
        actorId,
        postId,
        resolvedActorName || null,
        resolvedActorAvatar || null,
        resolvedTitle,
        resolvedMessage,
      ]
    );

    return result?.rows?.[0] || null;
  } catch (error) {
    console.error('Error creating notification:', error);
    throw error;
  }
}

/**
 * Mark notification(s) as read
 * @param {object} pool - PostgreSQL pool
 * @param {number} userId - User ID
 * @param {number|number[]} notificationIds - Single ID or array of IDs
 * @returns {Promise<number>} Number of notifications marked as read
 */
async function markAsRead(pool, userId, notificationIds) {
  const ids = Array.isArray(notificationIds) ? notificationIds : [notificationIds];

  if (ids.length === 0) return 0;

  try {
    const result = await pool.query(
      `UPDATE notifications 
       SET read = true
       WHERE id = ANY($1) AND user_id = $2 AND read = false
       RETURNING id`,
      [ids, userId]
    );

    return result.rowCount;
  } catch (error) {
    console.error('Error marking notifications as read:', error);
    throw error;
  }
}

/**
 * Get notifications for a user
 * @param {object} pool - PostgreSQL pool
 * @param {number} userId - User ID
 * @param {object} options - Query options
 * @param {number} [options.limit=20] - Max notifications to return
 * @param {number} [options.offset=0] - Offset for pagination
 * @param {boolean} [options.unreadOnly=false] - Only return unread notifications
 * @returns {Promise<object>} Notifications with metadata
 */
async function getNotifications(pool, userId, options = {}) {
  const {
    limit = 20,
    offset = 0,
    unreadOnly = false
  } = options;

  try {
    const conditions = ['n.user_id = $1'];
    const values = [userId];
    let paramIndex = 2;

    if (unreadOnly) {
      conditions.push('n.read = false');
    }

    const query = `
      SELECT 
        n.*,
        u.username as actor_username,
        u.name as actor_name,
        u.profile_pic as actor_avatar,
        p.caption as post_caption,
        p.thumbnail_url as post_thumbnail
      FROM notifications n
      LEFT JOIN users u ON n.actor_id = u.id
      LEFT JOIN posts p ON n.post_id = p.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY n.created_at DESC
      LIMIT $${paramIndex++} OFFSET $${paramIndex}
    `;

    values.push(limit, offset);

    const result = await pool.query(query, values);

    // Get unread count
    const countResult = await pool.query(
      'SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read = false',
      [userId]
    );

    return {
      notifications: result.rows,
      unreadCount: parseInt(countResult.rows[0].count),
      hasMore: result.rows.length === limit
    };
  } catch (error) {
    console.error('Error getting notifications:', error);
    throw error;
  }
}

/**
 * Delete old read notifications (cleanup utility)
 * @param {object} pool - PostgreSQL pool
 * @param {number} daysOld - Delete notifications older than this many days
 * @returns {Promise<number>} Number of notifications deleted
 */
async function cleanupOldNotifications(pool, daysOld = 30) {
  try {
    const safeDays = Math.max(1, Math.min(3650, parseInt(daysOld, 10) || 30));
    const result = await pool.query(
      `DELETE FROM notifications 
       WHERE read = true 
       AND created_at < NOW() - MAKE_INTERVAL(days => $1::int)
       RETURNING id`,
      [safeDays]
    );

    return result.rowCount;
  } catch (error) {
    console.error('Error cleaning up notifications:', error);
    throw error;
  }
}

module.exports = {
  NOTIFICATION_TYPES,
  createNotification,
  markAsRead,
  getNotifications,
  cleanupOldNotifications
};

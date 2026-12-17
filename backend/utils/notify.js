const { pool } = require("../config/database");
const { createNotification } = require("./notificationService");

/**
 * Creates a notification in the database via the canonical notification service,
 * respecting user notification preferences and inserting only existing columns.
 */
const sendNotification = async (
  { userId, actorId, type, message, postId = null, title = null },
  poolOverride = null
) => {
  try {
    return await createNotification(poolOverride || pool, {
      userId,
      actorId,
      type,
      title,
      message,
      postId,
    });
  } catch (error) {
    console.error("Failed to insert notification:", error.message);
    return null;
  }
};

module.exports = { sendNotification };

/**
 * Idempotent migration: add covering/partial performance indexes for sub-250ms queries.
 * Safe to run repeatedly; does not drop data or alter existing columns.
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

const INDEX_STATEMENTS = [
  {
    name: 'idx_posts_creator_id_created_at',
    sql: 'CREATE INDEX IF NOT EXISTS idx_posts_creator_id_created_at ON posts (creator_id, created_at DESC)',
  },
  {
    name: 'idx_posts_content_type_created_at',
    sql: 'CREATE INDEX IF NOT EXISTS idx_posts_content_type_created_at ON posts (content_type, created_at DESC)',
  },
  {
    name: 'idx_posts_active_status_created_at',
    sql: 'CREATE INDEX IF NOT EXISTS idx_posts_active_status_created_at ON posts (status, created_at DESC) WHERE is_deleted = false',
  },
  {
    name: 'idx_posts_public_recent',
    sql: 'CREATE INDEX IF NOT EXISTS idx_posts_public_recent ON posts (created_at DESC, id DESC) WHERE is_deleted = false AND (is_private IS NOT TRUE)',
  },
  {
    name: 'idx_respects_post_id',
    sql: 'CREATE INDEX IF NOT EXISTS idx_respects_post_id ON respects (post_id)',
  },
  {
    name: 'idx_follows_follower_id',
    sql: 'CREATE INDEX IF NOT EXISTS idx_follows_follower_id ON follows (follower_id)',
  },
  {
    name: 'idx_follows_following_id',
    sql: 'CREATE INDEX IF NOT EXISTS idx_follows_following_id ON follows (following_id)',
  },
  {
    name: 'idx_comments_post_id_created_at',
    sql: 'CREATE INDEX IF NOT EXISTS idx_comments_post_id_created_at ON comments (post_id, created_at DESC)',
  },
  {
    name: 'idx_media_video_url_created_at',
    sql: 'CREATE INDEX IF NOT EXISTS idx_media_video_url_created_at ON media (video_url, created_at DESC) WHERE video_url IS NOT NULL',
  },
  {
    name: 'idx_notifications_user_created',
    sql: 'CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, created_at DESC)',
  },
  {
    name: 'idx_notifications_user_unread',
    sql: 'CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id) WHERE read = false',
  },
];

async function run() {
  const client = await pool.connect();
  try {
    for (const stmt of INDEX_STATEMENTS) {
      await client.query(stmt.sql);
      console.log(`✅ ${stmt.name}`);
    }
    await client.query('ANALYZE posts, media, comments, respects, follows, notifications');
    console.log('✅ ANALYZE completed on hot tables');
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('❌ Migration failed:', err.message);
  process.exit(1);
});

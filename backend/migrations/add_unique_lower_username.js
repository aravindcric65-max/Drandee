/**
 * Idempotent migration: normalize usernames to lowercase, deduplicate any
 * case-insensitive collisions (preserving lowest user id), and enforce
 * database-level case-insensitive uniqueness via users_username_lower_uniq.
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

async function run() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Find any case-insensitive duplicate groups
    const dupsRes = await client.query(`
      SELECT LOWER(username) AS uname_lower, array_agg(id ORDER BY id ASC) AS ids
      FROM users
      WHERE username IS NOT NULL
      GROUP BY LOWER(username)
      HAVING COUNT(*) > 1
    `);

    const renamedLog = [];
    for (const grp of dupsRes.rows) {
      const ids = grp.ids.slice(1); // Keep oldest (lowest id), rename later accounts
      for (const dupId of ids) {
        let suffixNum = 2;
        let candidate = `${String(grp.uname_lower).slice(0, 17)}_${suffixNum}`;
        while (true) {
          const check = await client.query(
            'SELECT 1 FROM users WHERE LOWER(username) = $1 LIMIT 1',
            [candidate]
          );
          if (check.rows.length === 0) break;
          suffixNum += 1;
          candidate = `${String(grp.uname_lower).slice(0, 16)}_${suffixNum}`;
        }
        await client.query(
          'UPDATE users SET username = $1, updated_at = NOW() WHERE id = $2',
          [candidate, dupId]
        );
        renamedLog.push({ id: dupId, newUsername: candidate });
      }
    }

    // 2. Lowercase any remaining mixed-case usernames
    const normRes = await client.query(`
      UPDATE users
      SET username = LOWER(username), updated_at = NOW()
      WHERE username IS NOT NULL AND username <> LOWER(username)
      RETURNING id, username
    `);

    // 3. Enforce unique case-insensitive index
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_uniq
      ON users (lower(username))
      WHERE username IS NOT NULL
    `);

    await client.query('COMMIT');
    console.log('✅ Username deduplication count:', renamedLog.length, renamedLog);
    console.log('✅ Username lowercased count:', normRes.rowCount);
    console.log('✅ Unique index users_username_lower_uniq verified');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('❌ Migration failed:', err.message);
  process.exit(1);
});

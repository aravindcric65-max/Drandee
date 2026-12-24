async function migrate(targetPool = null) {
  let dbPool = targetPool;
  if (!dbPool) {
    require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
    dbPool = require('../config/database').pool;
  }

  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');

    // Check if account_status already exists
    const checkCol = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'users' AND column_name = 'account_status'
    `);

    if (checkCol.rows.length === 0) {
      console.log('Adding account_status column to users table...');
      await client.query(`
        ALTER TABLE users
        ADD COLUMN account_status VARCHAR NOT NULL DEFAULT 'ACTIVE'
      `);
      console.log('Successfully added account_status column.');
    } else {
      console.log('account_status column already exists. Skipping migration.');
    }

    await client.query('COMMIT');
    console.log('Migration completed successfully.');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    console.error('Migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
}

migrate.up = migrate;
migrate.migrate = migrate;

if (require.main === module) {
  migrate()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}

module.exports = migrate;

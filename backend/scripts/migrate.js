'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');

async function runMigrations(options = {}) {
  const isCli = Boolean(options.isCli);
  const logger = options.logger || console;
  const migrationsDir = options.migrationsDir || path.join(__dirname, '../migrations');
  const dbPool = options.pool || require('../config/database').pool;

  logger.log('[MIGRATE] Starting database migrations runner...');

  let currentFile = null;
  const applied = [];
  const skipped = [];

  try {
    // 1. Ensure _migrations tracking table exists
    await dbPool.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Query already applied migrations
    const appliedResult = await dbPool.query('SELECT name FROM _migrations ORDER BY id ASC');
    const appliedNames = new Set(appliedResult.rows.map((r) => r.name));

    // 3. Scan migrations directory
    if (!fs.existsSync(migrationsDir)) {
      logger.log('[MIGRATE] No migrations directory found at ' + migrationsDir);
      if (isCli) {
        await dbPool.end().catch(() => {});
        process.exit(0);
      }
      return { appliedCount: 0, applied, skipped };
    }

    const allFiles = fs.readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql') || (f.endsWith('.js') && !f.startsWith('run_')))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

    let appliedCount = 0;

    for (const file of allFiles) {
      if (appliedNames.has(file)) {
        skipped.push(file);
        continue;
      }

      currentFile = file;
      logger.log(`[MIGRATE] Applying migration: ${file}...`);
      const filePath = path.join(migrationsDir, file);

      if (file.endsWith('.sql')) {
        const sql = fs.readFileSync(filePath, 'utf8');
        await dbPool.query(sql);
      } else if (file.endsWith('.js')) {
        const migrationModule = require(filePath);
        if (typeof migrationModule === 'function') {
          await migrationModule(dbPool);
        } else if (migrationModule && typeof migrationModule.up === 'function') {
          await migrationModule.up(dbPool);
        } else if (migrationModule && typeof migrationModule.migrate === 'function') {
          await migrationModule.migrate(dbPool);
        } else if (migrationModule && typeof migrationModule.then === 'function') {
          await migrationModule;
        }
      }

      await dbPool.query(
        'INSERT INTO _migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING',
        [file]
      );
      logger.log(`[MIGRATE] ✓ Applied: ${file}`);
      applied.push(file);
      appliedCount++;
      currentFile = null;
    }

    if (appliedCount === 0) {
      logger.log('[MIGRATE] Database is up to date. No pending migrations.');
    } else {
      logger.log(`[MIGRATE] Successfully applied ${appliedCount} migration(s).`);
    }

    if (isCli) {
      await dbPool.end().catch(() => {});
      process.exit(0);
    }

    return { appliedCount, applied, skipped };
  } catch (error) {
    const scope = currentFile ? ` (${currentFile})` : '';
    logger.error(`[MIGRATE] ✗ Migration failed${scope}:`, error.message);
    if (error.code) logger.error('[MIGRATE] Error code:', error.code);
    if (isCli) {
      try {
        await dbPool.end();
      } catch (_) {}
      process.exit(1);
    }
    error.failedMigration = currentFile;
    throw error;
  }
}

if (require.main === module) {
  runMigrations({ isCli: true });
}

module.exports = { runMigrations };

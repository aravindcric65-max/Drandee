'use strict';

const crypto = require('crypto');
const express = require('express');
const { runStudioBackfill } = require('../jobs/studioBackfill');
const { runStudioRollup } = require('../jobs/studioRollup');

const router = express.Router();

function isValidCronSecret(provided, expected) {
  if (
    typeof expected !== 'string' ||
    expected.length === 0 ||
    typeof provided !== 'string' ||
    provided.length === 0
  ) {
    return false;
  }

  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

function verifyCronSecret(req, res, next) {
  const provided = req.get('x-cron-secret');
  const expected = process.env.CRON_SECRET;
  if (!isValidCronSecret(provided, expected)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
}

function getPool(req) {
  const appPool = req.app && typeof req.app.get === 'function' ? req.app.get('db') : null;
  return appPool || require('../config/database').pool;
}

async function handleDailyTask(req, res) {
  const pool = getPool(req);

  let backfill;
  try {
    backfill = await runStudioBackfill({ pool });
    if (Array.isArray(backfill?.errors) && backfill.errors.length > 0) {
      throw new Error(backfill.errors.map((e) => `${e.step}: ${e.message}`).join('; '));
    }
  } catch (err) {
    console.error('[cron/daily-task] Backfill failed:', err.message);
    return res.status(500).json({ error: err.message });
  }

  let rollup;
  try {
    rollup = await runStudioRollup({ pool });
    if (Array.isArray(rollup?.errors) && rollup.errors.length > 0) {
      throw new Error(rollup.errors.map((e) => `${e.step}: ${e.message}`).join('; '));
    }
  } catch (err) {
    console.error('[cron/daily-task] Rollup failed:', err.message);
    return res.status(500).json({ error: err.message });
  }

  return res.status(200).json({
    success: true,
    backfill,
    rollup,
  });
}

router.get('/daily-task', verifyCronSecret, handleDailyTask);
router.post('/daily-task', verifyCronSecret, handleDailyTask);

module.exports = router;

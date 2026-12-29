'use strict';

const express = require('express');
const {
  cleanEnvString,
  decodeSupabaseKeyRole,
  getStoredStorage,
  isValidServiceKey,
} = require('../lib/storage');

module.exports = (pool, redisClient, options = {}) => {
  const router = express.Router();

  /**
   * Liveness Probe (Render / K8s)
   * GET /health/live or /api/health/live
   * Returns 200 { status: 'alive' } immediately.
   */
  router.get('/live', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(200).json({ status: 'alive' });
  });

  /**
   * Readiness Probe (Render / K8s)
   * GET /health/ready or /api/health/ready
   * Checks database connectivity and redis status.
   */
  router.get('/ready', async (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');

    let dbStatus = 'down';
    try {
      if (pool) {
        await pool.query('SELECT 1');
        dbStatus = 'up';
      }
    } catch (err) {
      dbStatus = 'down';
    }

    let redisStatus = 'disabled';
    if (redisClient && typeof redisClient.ping === 'function') {
      try {
        await redisClient.ping();
        redisStatus = 'up';
      } catch (err) {
        redisStatus = 'down';
      }
    }

    if (dbStatus === 'up') {
      return res.status(200).json({
        status: 'ready',
        db: 'up',
        redis: redisStatus,
      });
    }

    return res.status(503).json({
      status: 'unhealthy',
      db: 'down',
      redis: redisStatus,
    });
  });

  /**
   * Safe Public Storage Probe
   * GET /health/storage or /api/health/storage
   * Returns { storage: 'ready' | 'disabled' | 'error', keyRole } without secrets.
   */
  router.get('/storage', async (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');

    const rawUrl = cleanEnvString(process.env.SUPABASE_URL);
    const rawKey = cleanEnvString(process.env.SUPABASE_SERVICE_ROLE_KEY);
    const keyRole = decodeSupabaseKeyRole(rawKey);
    const storageOverride = options.getStorage ? options.getStorage() : undefined;
    const storage = storageOverride !== undefined ? storageOverride : getStoredStorage();

    if (!storage || (process.env.NODE_ENV === 'production' && (!rawUrl || !isValidServiceKey(rawKey)))) {
      return res.status(200).json({
        storage: 'disabled',
        keyRole,
      });
    }

    if (!rawUrl && storage.provider === 'local' && !rawKey) {
      return res.status(200).json({
        storage: 'disabled',
        keyRole: 'unknown',
      });
    }

    try {
      if (typeof storage.runDiagnostics === 'function') {
        const diag = await storage.runDiagnostics();
        if (!diag.configured) {
          return res.status(200).json({ storage: 'disabled', keyRole: diag.keyRole || keyRole });
        }
        const ok = diag.detectedReason === 'NONE' || (diag.listOk && diag.canWrite);
        return res.status(200).json({
          storage: ok ? 'ready' : 'error',
          keyRole: diag.keyRole || keyRole,
        });
      }
      return res.status(200).json({
        storage: 'ready',
        keyRole,
      });
    } catch {
      return res.status(200).json({
        storage: 'error',
        keyRole,
      });
    }
  });

  /**
   * Root Health Check
   * GET /health or /api/health
   */
  router.get('/', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(200).json({
      success: true,
      status: 'ok',
      uptime: Math.round(process.uptime()),
      timestamp: Date.now(),
    });
  });

  return router;
};

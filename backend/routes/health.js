'use strict';

const express = require('express');
const {
  DEFAULT_BUCKET,
  cleanEnvString,
  decodeSupabaseKeyRole,
  getStoredStorage,
  isValidServiceKey,
  resolveStorageConfig,
  runStorageDoctor,
} = require('../lib/storage');
const { healthStorageLimiter } = require('../utils/rateLimiters');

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
   * Returns { storage, keyRole, bucket, urlOrigin, urlPath, putStatus, getStatus, detectedReason } without secrets.
   */
  const quietLogger = { log: () => {}, warn: () => {}, error: () => {} };
  const storageRateLimit = options.storageLimiter || healthStorageLimiter;

  router.get('/storage', storageRateLimit, async (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');

    const rawUrl = cleanEnvString(process.env.SUPABASE_URL);
    const rawKey = cleanEnvString(process.env.SUPABASE_SERVICE_ROLE_KEY);
    const rawBucket = cleanEnvString(process.env.SUPABASE_BUCKET) || DEFAULT_BUCKET;
    const keyRole = decodeSupabaseKeyRole(rawKey);

    let urlOrigin = null;
    let urlPath = '';
    let bucket = rawBucket;
    let urlInvalidReason = null;
    try {
      const resolved = resolveStorageConfig({
        supabaseUrl: rawUrl,
        supabaseServiceRoleKey: rawKey,
        bucket: rawBucket,
        logger: quietLogger,
      });
      urlOrigin = resolved.origin;
      urlPath = resolved.urlPath;
      bucket = resolved.bucket;
    } catch (err) {
      urlInvalidReason = rawUrl ? err?.reason || 'INVALID_URL' : 'STORAGE_NOT_READY';
    }

    const buildPayload = (overrides = {}) => ({
      storage: overrides.storage ?? 'error',
      keyRole: overrides.keyRole ?? keyRole,
      bucket: overrides.bucket ?? bucket,
      urlOrigin: overrides.urlOrigin !== undefined ? overrides.urlOrigin : urlOrigin,
      urlPath: overrides.urlPath !== undefined ? overrides.urlPath : urlPath,
      putStatus: overrides.putStatus !== undefined ? overrides.putStatus : null,
      getStatus: overrides.getStatus !== undefined ? overrides.getStatus : null,
      detectedReason: overrides.detectedReason ?? 'NONE',
    });

    const storageOverride = options.getStorage ? options.getStorage() : undefined;
    const storage = storageOverride !== undefined ? storageOverride : getStoredStorage();

    if (!storage || (process.env.NODE_ENV === 'production' && (!rawUrl || !isValidServiceKey(rawKey)))) {
      return res.status(200).json(
        buildPayload({
          storage: urlInvalidReason === 'INVALID_URL' ? 'error' : 'disabled',
          detectedReason:
            keyRole === 'anon'
              ? 'WRONG_KEY_ROLE'
              : urlInvalidReason || 'STORAGE_NOT_READY',
        })
      );
    }

    if (!rawUrl && storage.provider === 'local' && !rawKey) {
      return res.status(200).json(
        buildPayload({
          storage: 'disabled',
          keyRole: 'unknown',
          bucket: storage.bucket || 'local-uploads',
          urlOrigin: null,
          urlPath: '',
          detectedReason: 'STORAGE_NOT_READY',
        })
      );
    }

    if (storage.provider === 'local') {
      return res.status(200).json(
        buildPayload({
          storage: 'local',
          keyRole: 'local',
          bucket: storage.bucket || 'local-uploads',
          urlOrigin: null,
          urlPath: '',
          detectedReason: 'NONE',
        })
      );
    }

    try {
      const doctorFn = options.runStorageDoctor;
      const diag =
        typeof doctorFn === 'function'
          ? await doctorFn({ logger: quietLogger, fetchImpl: options.fetchImpl })
          : storageOverride !== undefined && typeof storage.runDiagnostics === 'function'
          ? await storage.runDiagnostics()
          : await runStorageDoctor({ logger: quietLogger, fetchImpl: options.fetchImpl });

      if (!diag?.configured) {
        return res.status(200).json(
          buildPayload({
            storage: 'disabled',
            keyRole: diag?.keyRole || keyRole,
            bucket: diag?.bucket || bucket,
            urlOrigin:
              diag?.urlOrigin !== undefined ? diag.urlOrigin : diag?.origin !== undefined ? diag.origin : urlOrigin,
            urlPath: diag?.urlPath !== undefined ? diag.urlPath : urlPath,
            putStatus: diag?.putStatus !== undefined ? diag.putStatus : null,
            getStatus:
              diag?.getStatus !== undefined
                ? diag.getStatus
                : diag?.publicHttpStatus !== undefined
                ? diag.publicHttpStatus
                : null,
            detectedReason: diag?.detectedReason || 'STORAGE_NOT_READY',
          })
        );
      }

      const ok = diag.detectedReason === 'NONE' || (diag.listOk && diag.canWrite);
      return res.status(200).json(
        buildPayload({
          storage: ok ? 'ready' : 'error',
          keyRole: diag.keyRole || keyRole,
          bucket: diag.bucket || bucket,
          urlOrigin:
            diag.urlOrigin !== undefined ? diag.urlOrigin : diag.origin !== undefined ? diag.origin : urlOrigin,
          urlPath: diag.urlPath !== undefined ? diag.urlPath : urlPath,
          putStatus: diag.putStatus !== undefined ? diag.putStatus : null,
          getStatus:
            diag.getStatus !== undefined
              ? diag.getStatus
              : diag.publicHttpStatus !== undefined
              ? diag.publicHttpStatus
              : null,
          detectedReason: diag.detectedReason || (ok ? 'NONE' : 'NETWORK'),
        })
      );
    } catch {
      return res.status(200).json(
        buildPayload({
          storage: 'error',
          detectedReason: 'NETWORK',
        })
      );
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

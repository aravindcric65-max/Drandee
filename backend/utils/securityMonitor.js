'use strict';

/**
 * Rolling 5-minute Security Anomaly Detector (D8)
 *
 * Tracks 401/403 spikes, 429 bursts, 5xx rate (>1%), failed logins, and
 * upload signature rejections, logging structured alerts without PII.
 */

const WINDOW_MS = 5 * 60 * 1000;

class RollingWindowCounter {
  constructor(windowMs = WINDOW_MS) {
    this.windowMs = windowMs;
    this.timestamps = [];
  }

  record(now = Date.now()) {
    this.timestamps.push(now);
    this.prune(now);
    return this.timestamps.length;
  }

  prune(now = Date.now()) {
    const cutoff = now - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] < cutoff) {
      this.timestamps.shift();
    }
  }

  count(now = Date.now()) {
    this.prune(now);
    return this.timestamps.length;
  }
}

const THRESHOLDS = {
  AUTH_FAIL_401_403: 50,
  RATE_LIMIT_429: 40,
  UPLOAD_REJECT: 10,
  SERVER_5XX_MIN_REQS: 20,
  SERVER_5XX_PCT: 0.01,
};

const totalRequests = new RollingWindowCounter();
const status401_403 = new RollingWindowCounter();
const status429 = new RollingWindowCounter();
const status5xx = new RollingWindowCounter();
const uploadRejects = new RollingWindowCounter();
const lastAlertAt = new Map();

function maybeAlert(type, count, logger, extra = {}) {
  const now = Date.now();
  const prev = lastAlertAt.get(type) || 0;
  if (now - prev < 60 * 1000) return false;
  lastAlertAt.set(type, now);
  if (logger && typeof logger.error === 'function') {
    logger.error({
      event: 'security_anomaly_alert',
      anomalyType: type,
      count5m: count,
      ...extra,
    }, `Security anomaly threshold crossed: ${type}`);
  }
  return true;
}

function recordHttpStatus(statusCode, logger) {
  const now = Date.now();
  const total = totalRequests.record(now);

  if (statusCode === 401 || statusCode === 403) {
    const c = status401_403.record(now);
    if (c >= THRESHOLDS.AUTH_FAIL_401_403) {
      maybeAlert('auth_failure_spike', c, logger);
    }
  } else if (statusCode === 429) {
    const c = status429.record(now);
    if (c >= THRESHOLDS.RATE_LIMIT_429) {
      maybeAlert('rate_limit_burst', c, logger);
    }
  } else if (statusCode >= 500) {
    const c5 = status5xx.record(now);
    if (total >= THRESHOLDS.SERVER_5XX_MIN_REQS && c5 / total > THRESHOLDS.SERVER_5XX_PCT) {
      maybeAlert('high_5xx_rate', c5, logger, { total5m: total, rate: Number((c5 / total).toFixed(4)) });
    }
  }
}

function recordUploadRejection(reason, logger) {
  const c = uploadRejects.record(Date.now());
  if (c >= THRESHOLDS.UPLOAD_REJECT) {
    maybeAlert('upload_rejection_spike', c, logger, { reason: String(reason || 'unknown') });
  }
}

function getSecurityMetricsSnapshot() {
  const now = Date.now();
  const total = totalRequests.count(now);
  const c5xx = status5xx.count(now);
  return {
    windowMinutes: 5,
    requests5m: total,
    authFailures5m: status401_403.count(now),
    rateLimited5m: status429.count(now),
    serverErrors5m: c5xx,
    uploadRejects5m: uploadRejects.count(now),
    serverErrorRate5m: total > 0 ? Number((c5xx / total).toFixed(4)) : 0,
  };
}

function resetSecurityMetricsForTest() {
  totalRequests.timestamps.length = 0;
  status401_403.timestamps.length = 0;
  status429.timestamps.length = 0;
  status5xx.timestamps.length = 0;
  uploadRejects.timestamps.length = 0;
  lastAlertAt.clear();
}

module.exports = {
  THRESHOLDS,
  recordHttpStatus,
  recordUploadRejection,
  getSecurityMetricsSnapshot,
  resetSecurityMetricsForTest,
};

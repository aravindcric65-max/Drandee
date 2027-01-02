'use strict';

const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { logger } = require('./logger');

function createLimiter({ windowMs, limit, keyPrefix, message, perUser = true }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    ...(perUser
      ? {
          keyGenerator: (req) =>
            req.auth?.userId
              ? `${keyPrefix}_user_${req.auth.userId}`
              : `${keyPrefix}_ip_${ipKeyGenerator(req.ip)}`,
        }
      : {}),
    handler: (req, res, _next, options) => {
      try {
        logger.warn({
          event: 'rate_limited',
          limiter: keyPrefix,
          method: req.method,
          path: req.originalUrl || req.url,
          actor: req.auth?.userId ? `u_${req.auth.userId}` : 'anon',
        }, 'Rate limit exceeded');
      } catch {}
      res.status(options.statusCode || 429).json(options.message);
    },
    message: {
      success: false,
      code: 'RATE_LIMITED',
      error: message || 'Too many requests. Please try again later.',
    },
  });
}

const commentLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 10,
  keyPrefix: 'comment',
  message: 'Too many comments. Please slow down.',
});

const likeLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 60,
  keyPrefix: 'like',
  message: 'Too many reactions. Please slow down.',
});

const shareLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  keyPrefix: 'share',
  message: 'Too many share requests. Please try again later.',
});

const saveLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 60,
  keyPrefix: 'save',
  message: 'Too many save requests. Please slow down.',
});

const usernameCheckLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  keyPrefix: 'chkuser',
  message: 'Too many username checks. Please try again later.',
});

const usernameAvailableLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 20,
  keyPrefix: 'uname_avail',
  perUser: false,
  message: 'Too many username availability checks. Please try again later.',
});

const reportLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 10,
  keyPrefix: 'report',
  message: 'Too many reports. Please slow down.',
});

const searchLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  keyPrefix: 'search',
  message: 'Too many search requests. Please try again later.',
});

const publicSeoLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 60,
  keyPrefix: 'seo',
  perUser: false,
  message: 'Too many requests. Please try again later.',
});

const cspReportLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  keyPrefix: 'csp',
  perUser: false,
  message: 'Too many CSP reports.',
});

const audioReadLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 60,
  keyPrefix: 'audio',
  message: 'Too many audio requests. Please slow down.',
});

const activityLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 60,
  keyPrefix: 'activity',
  message: 'Too many activity requests. Please slow down.',
});

const followRequestLimiter = createLimiter({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  keyPrefix: 'followreq',
  perUser: true,
  message: 'Too many follow or follow-request actions. Please try again later.',
});

const healthStorageLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  keyPrefix: 'healthstorage',
  perUser: false,
  message: 'Too many storage health checks. Please try again later.',
});

module.exports = {
  createLimiter,
  commentLimiter,
  likeLimiter,
  shareLimiter,
  saveLimiter,
  usernameCheckLimiter,
  usernameAvailableLimiter,
  reportLimiter,
  searchLimiter,
  publicSeoLimiter,
  cspReportLimiter,
  audioReadLimiter,
  activityLimiter,
  followRequestLimiter,
  healthStorageLimiter,
};

'use strict';

/**
 * utils/logger.js — Drandee Structured Logger (Pino)
 *
 * Rules:
 *  - NEVER log: passwords, tokens, JWT secrets, API keys, cookies,
 *    authorization headers, session tokens, HMAC secrets, private credentials.
 *  - Masks accidental PII (emails, phone numbers) cleanly before serialization.
 *  - Use child loggers in routes/workers for context propagation.
 */

const pino = require('pino');

const NODE_ENV = process.env.NODE_ENV || 'development';
const LOG_LEVEL = process.env.LOG_LEVEL || (NODE_ENV === 'production' ? 'info' : 'debug');

// Block any accidentally included secrets or PII no matter how deeply nested.
const REDACTED_PATHS = [
  'password',
  'passwordHash',
  'hashedPassword',
  'currentPassword',
  'newPassword',
  'token',
  'accessToken',
  'refreshToken',
  'resetToken',
  'idToken',
  'firebaseToken',
  'jwtSecret',
  'JWT_SECRET',
  'EXPORT_SECRET',
  'WEBHOOK_PAYMENT_SECRET',
  'SUPABASE_SERVICE_ROLE_KEY',
  'apiKey',
  'API_KEY',
  'privateKey',
  'totpSecret',
  'totp_secret',
  'secret',
  'cookie',
  'authorization',
  'Authorization',
  'email',
  'phone',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.body.password',
  'req.body.token',
  'req.body.oldPassword',
  'req.body.currentPassword',
  'req.body.newPassword',
  'req.body.email',
  'req.body.phone',
  'hmacSecret',
  'DATABASE_URL',
  'databaseUrl',
  'IMAGEKIT_PRIVATE_KEY',
  'imagekitPrivateKey',
];

function maskPiiValue(str) {
  if (typeof str !== 'string') return str;
  // Mask email local parts: alice@example.com -> a***@example.com
  let out = str.replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1***$2');
  // Mask phone-like digit sequences (>= 10 digits)
  out = out.replace(/(?<!\w)(\+?\d{1,3}[\s-]?)?\d{6,10}(\d{2})(?!\w)/g, '[MASKED_PHONE_$2]');
  return out;
}

const destination =
  NODE_ENV !== 'production'
    ? pino.transport({
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
          ignore: 'pid,hostname',
          singleLine: false,
        },
      })
    : process.stdout;

const logger = pino(
  {
    level: LOG_LEVEL,
    base: {
      service: 'drandee-api',
      env: NODE_ENV,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: REDACTED_PATHS,
      censor: '[REDACTED]',
    },
    formatters: {
      log(obj) {
        if (!obj || typeof obj !== 'object') return obj;
        const clean = { ...obj };
        for (const [k, v] of Object.entries(clean)) {
          if (typeof v === 'string' && (k === 'msg' || k === 'message' || k === 'detail' || k === 'reason')) {
            clean[k] = maskPiiValue(v);
          }
        }
        return clean;
      },
    },
    serializers: {
      err: pino.stdSerializers.err,
      error: pino.stdSerializers.err,
      req: (req) => ({
        method: req.method,
        url: req.url,
      }),
      res: (res) => ({
        statusCode: res.statusCode,
      }),
    },
  },
  destination
);

function requestLogger(requestId, method, route) {
  return logger.child({ requestId, method, route });
}

function workerLogger(queue, jobId, jobName) {
  return logger.child({ service: 'drandee-worker', queue, jobId, jobName });
}

function schedulerLogger() {
  return logger.child({ service: 'drandee-scheduler' });
}

module.exports = {
  logger,
  maskPiiValue,
  REDACTED_PATHS,
  requestLogger,
  workerLogger,
  schedulerLogger,
};

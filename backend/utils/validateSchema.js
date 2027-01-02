'use strict';

/**
 * Strict Input Schema Validator & Sanitizer (D3)
 *
 * Strips unknown body fields cleanly (`additionalProperties: false` semantics),
 * rejects forbidden/prototype-pollution keys, and clamps pagination bounds (<= 50).
 */

const { isSafeHttpUrl, isSafeRedirectPath } = require('./safeUrl');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GLOBAL_FORBIDDEN_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'role',
  'account_status',
  'firebase_uid',
  'is_admin',
  'token_version',
  'totp_secret',
  'security_flags',
]);

function hasForbiddenKeys(body, extraForbidden = []) {
  if (!body || typeof body !== 'object') return false;
  const keys = Object.keys(body);
  for (const k of keys) {
    if (GLOBAL_FORBIDDEN_KEYS.has(k) || extraForbidden.includes(k)) {
      return k;
    }
  }
  return false;
}

function validateField(key, val, rule) {
  if (val === undefined) {
    if (rule.required) {
      return { ok: false, error: `${key} is required` };
    }
    return { ok: true, skip: true };
  }
  if (val === null) {
    if (rule.nullable) return { ok: true, value: null };
    if (rule.required) return { ok: false, error: `${key} cannot be null` };
    return { ok: true, value: null };
  }

  switch (rule.type) {
    case 'string': {
      if (typeof val !== 'string' && typeof val !== 'number') {
        return { ok: false, error: `${key} must be a string` };
      }
      let str = String(val);
      if (rule.trim !== false) str = str.trim();
      if (rule.lowercase) str = str.toLowerCase();
      if (rule.uppercase) str = str.toUpperCase();
      if (rule.max && str.length > rule.max) {
        if (rule.truncate) str = str.slice(0, rule.max);
        else return { ok: false, error: `${key} must be at most ${rule.max} characters` };
      }
      if (rule.min && str.length < rule.min) {
        return { ok: false, error: `${key} must be at least ${rule.min} characters` };
      }
      if (rule.enum && !rule.enum.includes(str)) {
        return { ok: false, error: `${key} must be one of: ${rule.enum.join(', ')}` };
      }
      if (rule.pattern && !rule.pattern.test(str)) {
        return { ok: false, error: rule.patternError || `${key} has invalid format` };
      }
      return { ok: true, value: str };
    }

    case 'email': {
      if (typeof val !== 'string') return { ok: false, error: `${key} must be a valid email` };
      const str = val.trim().toLowerCase();
      if (!EMAIL_RE.test(str) || str.length > 254) {
        return { ok: false, error: `${key} must be a valid email address` };
      }
      return { ok: true, value: str };
    }

    case 'httpUrl': {
      if (typeof val !== 'string') return { ok: false, error: `${key} must be a valid http(s) URL` };
      const str = val.trim();
      if (!str && rule.allowEmpty) return { ok: true, value: '' };
      if (!isSafeHttpUrl(str) || str.length > (rule.max || 2048)) {
        return { ok: false, error: `${key} must be a valid http or https URL` };
      }
      return { ok: true, value: str };
    }

    case 'redirectPath': {
      if (typeof val !== 'string' || !isSafeRedirectPath(val)) {
        return { ok: false, error: `${key} must be a safe relative path` };
      }
      return { ok: true, value: val.trim() };
    }

    case 'boolean': {
      if (typeof val === 'boolean') return { ok: true, value: val };
      if (rule.coerce && (val === 'true' || val === 'false')) {
        return { ok: true, value: val === 'true' };
      }
      return { ok: false, error: `${key} must be a boolean` };
    }

    case 'int': {
      const n = typeof val === 'number' ? val : parseInt(String(val), 10);
      if (!Number.isInteger(n)) return { ok: false, error: `${key} must be an integer` };
      if (rule.min !== undefined && n < rule.min) return { ok: false, error: `${key} must be >= ${rule.min}` };
      if (rule.max !== undefined && n > rule.max) return { ok: false, error: `${key} must be <= ${rule.max}` };
      return { ok: true, value: n };
    }

    case 'array': {
      if (!Array.isArray(val)) return { ok: false, error: `${key} must be an array` };
      if (rule.maxItems !== undefined && val.length > rule.maxItems) {
        return { ok: false, error: `${key} supports at most ${rule.maxItems} items` };
      }
      return { ok: true, value: val };
    }

    case 'object': {
      if (typeof val !== 'object' || Array.isArray(val)) {
        return { ok: false, error: `${key} must be an object` };
      }
      return { ok: true, value: val };
    }

    default:
      return { ok: true, value: val };
  }
}

/**
 * Validates and strips unknown keys from an input object according to schema.
 * Returns { ok: true, data } or { ok: false, error, statusCode: 400 }.
 */
function strictPick(rawBody, schema, { rejectUnknown = false, rejectForbidden = true } = {}) {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, statusCode: 400, error: 'Request body must be a JSON object' };
  }

  if (rejectForbidden) {
    const badKey = hasForbiddenKeys(rawBody);
    if (badKey) {
      return { ok: false, statusCode: 400, error: `Validation failed: restricted field "${badKey}" present.` };
    }
  }

  const allowedKeys = Object.keys(schema);
  if (rejectUnknown) {
    for (const k of Object.keys(rawBody)) {
      if (!allowedKeys.includes(k)) {
        return { ok: false, statusCode: 400, error: `Unknown field "${k}" is not allowed` };
      }
    }
  }

  const cleaned = {};
  for (const key of allowedKeys) {
    const result = validateField(key, rawBody[key], schema[key]);
    if (!result.ok) {
      return { ok: false, statusCode: 400, error: result.error };
    }
    if (!result.skip) {
      cleaned[key] = result.value;
    }
  }

  return { ok: true, data: cleaned };
}

/**
 * Express middleware enforcing strictPick(req.body, schema) and replacing req.body
 * with ONLY validated, stripped keys.
 */
function validateBody(schema, opts = {}) {
  return (req, res, next) => {
    const parsed = strictPick(req.body, schema, opts);
    if (!parsed.ok) {
      return res.status(400).json({ success: false, error: parsed.error });
    }
    req.validatedBody = parsed.data;
    req.body = parsed.data;
    return next();
  };
}

function clampLimit(raw, defaultVal = 20, maxVal = 50) {
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return defaultVal;
  return Math.min(n, maxVal);
}

function clampOffset(raw, maxVal = 5000) {
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, maxVal);
}

function parsePositiveInt(raw) {
  const n = parseInt(String(raw), 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

module.exports = {
  strictPick,
  validateBody,
  hasForbiddenKeys,
  clampLimit,
  clampOffset,
  parsePositiveInt,
};

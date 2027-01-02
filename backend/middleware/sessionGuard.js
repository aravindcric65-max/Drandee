'use strict';

/**
 * Session & Refresh Token Rotation Helpers (D2)
 *
 * Works alongside Firebase auth without modifying protected middleware/auth.js.
 * Issues short-lived session JWTs carrying `tokenVersion` + rotating HttpOnly refresh cookies.
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { sha256Hex } = require('../utils/passwordPolicy');

const REFRESH_COOKIE_NAME = 'drandee_rt';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes

let ephemeralDevSecret = null;

function getJwtSecret() {
  const configured = process.env.JWT_SECRET && String(process.env.JWT_SECRET).trim();
  if (configured && configured.length >= 16) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET (min 16 chars) is required in production');
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevSecret;
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      role: String(user.role || 'USER').toUpperCase(),
      tv: Number(user.token_version ?? user.tokenVersion ?? 0),
    },
    getJwtSecret(),
    { expiresIn: ACCESS_TTL_SECONDS, algorithm: 'HS256' }
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function getRefreshCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: REFRESH_TTL_MS,
  };
}

function setRefreshCookie(res, rawRefreshToken) {
  res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, getRefreshCookieOptions());
}

function clearRefreshCookie(res) {
  const opts = getRefreshCookieOptions();
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
  });
}

async function issueRefreshToken(db, { userId, familyId = null, deviceId = null, ipAddress = null }) {
  const rawToken = crypto.randomBytes(48).toString('base64url');
  const tokenHash = sha256Hex(rawToken);
  const resolvedFamilyId = familyId || crypto.randomUUID();
  const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);

  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, family_id, device_id, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, tokenHash, resolvedFamilyId, deviceId ? String(deviceId).slice(0, 128) : null, ipAddress ? String(ipAddress).slice(0, 64) : null, expiresAt]
  );

  return { rawToken, tokenHash, familyId: resolvedFamilyId, expiresAt };
}

/**
 * Middleware validating JWT tokenVersion against users.token_version + account_status.
 * Use on sensitive session-guarded routes or bearer JWT access.
 */
function requireFreshSession(pool) {
  return async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ success: false, error: 'Authentication required' });
      }
      const token = authHeader.slice(7).trim();
      let payload;
      try {
        payload = verifyAccessToken(token);
      } catch {
        return res.status(401).json({ success: false, error: 'Invalid or expired token' });
      }
      const userId = parseInt(payload.sub, 10);
      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(401).json({ success: false, error: 'Invalid token subject' });
      }
      const dbPool = pool || req.app?.get('db');
      const uRes = await dbPool.query(
        'SELECT id, role, account_status, token_version FROM users WHERE id = $1 LIMIT 1',
        [userId]
      );
      if (uRes.rows.length === 0) {
        return res.status(401).json({ success: false, error: 'Session no longer valid' });
      }
      const u = uRes.rows[0];
      if (u.account_status && u.account_status !== 'ACTIVE') {
        return res.status(403).json({ success: false, error: 'Account is not active' });
      }
      if (Number(u.token_version || 0) !== Number(payload.tv ?? -1)) {
        return res.status(401).json({ success: false, code: 'SESSION_REVOKED', error: 'Session has been revoked' });
      }
      req.auth = {
        userId: u.id,
        role: String(u.role || 'USER').toUpperCase(),
        accountStatus: u.account_status || 'ACTIVE',
        tokenVersion: Number(u.token_version || 0),
      };
      return next();
    } catch (err) {
      return res.status(500).json({ success: false, error: 'Session check failed' });
    }
  };
}

module.exports = {
  REFRESH_COOKIE_NAME,
  REFRESH_TTL_MS,
  ACCESS_TTL_SECONDS,
  signAccessToken,
  verifyAccessToken,
  parseCookies,
  getRefreshCookieOptions,
  setRefreshCookie,
  clearRefreshCookie,
  issueRefreshToken,
  requireFreshSession,
};

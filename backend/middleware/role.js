'use strict';

const logger = require('../utils/logger');

let cachedDefaultPool = null;
function resolvePool(req) {
  if (req && req.app && typeof req.app.get === 'function') {
    const appPool = req.app.get('db');
    if (appPool && typeof appPool.query === 'function') return appPool;
  }
  if (!cachedDefaultPool) {
    try {
      cachedDefaultPool = require('../config/database').pool;
    } catch {
      cachedDefaultPool = null;
    }
  }
  return cachedDefaultPool;
}

function logDenial(req, reason, requiredRoles, actualRole = null) {
  try {
    logger.warn({
      event: 'authz_denied',
      reason,
      userId: req.auth?.userId ?? null,
      requiredRoles,
      actualRole,
      method: req.method,
      path: req.originalUrl || req.url,
      ip: req.ip,
      requestId: req.requestId || null,
    });
  } catch {
    // Logging must never crash request flow
  }
}

/**
 * Role-based authorisation middleware.
 * Re-verifies role & account_status directly against PostgreSQL whenever a pool
 * row is available (and rejects immediately when status !== ACTIVE or role mismatches).
 * Pass `{ strictDb: true }` in requireRoleStrict when DB row existence must be mandatory.
 */
const createRoleMiddleware = (allowedRoles, { strictDb = false } = {}) => {
  const normalizedAllowed = allowedRoles.map((r) => String(r).toUpperCase());

  return async (req, res, next) => {
    if (!req.auth || !req.auth.userId || !req.auth.role) {
      logDenial(req, 'missing_auth', normalizedAllowed, req.auth?.role || null);
      return res.status(403).json({
        success: false,
        error: "You're not allowed to perform this action.",
      });
    }

    let effectiveRole = String(req.auth.role).toUpperCase();
    let effectiveStatus = req.auth.accountStatus ? String(req.auth.accountStatus).toUpperCase() : 'ACTIVE';

    if (effectiveStatus !== 'ACTIVE') {
      logDenial(req, 'inactive_token_status', normalizedAllowed, effectiveRole);
      return res.status(403).json({
        success: false,
        error: "You're not allowed to perform this action.",
      });
    }

    const pool = resolvePool(req);
    if (pool && Number.isInteger(Number(req.auth.userId)) && Number(req.auth.userId) > 0) {
      try {
        const dbRes = await pool.query(
          'SELECT role, account_status FROM users WHERE id = $1 LIMIT 1',
          [Number(req.auth.userId)]
        );
        if (dbRes && Array.isArray(dbRes.rows) && dbRes.rows.length > 0) {
          const dbRow = dbRes.rows[0];
          if (dbRow.role) {
            effectiveRole = String(dbRow.role).toUpperCase();
            req.auth.role = effectiveRole;
          }
          if (dbRow.account_status) {
            effectiveStatus = String(dbRow.account_status).toUpperCase();
            req.auth.accountStatus = effectiveStatus;
          }
          if (effectiveStatus !== 'ACTIVE') {
            logDenial(req, 'inactive_db_account', normalizedAllowed, effectiveRole);
            return res.status(403).json({
              success: false,
              error: "You're not allowed to perform this action.",
            });
          }
        } else if (strictDb) {
          logDenial(req, 'user_not_found_in_db', normalizedAllowed, effectiveRole);
          return res.status(403).json({
            success: false,
            error: "You're not allowed to perform this action.",
          });
        }
      } catch (err) {
        if (strictDb || process.env.NODE_ENV === 'production') {
          logDenial(req, `db_verify_error:${err.message}`, normalizedAllowed, effectiveRole);
          return res.status(503).json({
            success: false,
            error: 'Authorization verification temporarily unavailable.',
          });
        }
      }
    } else if (strictDb) {
      logDenial(req, 'missing_db_pool', normalizedAllowed, effectiveRole);
      return res.status(403).json({
        success: false,
        error: "You're not allowed to perform this action.",
      });
    }

    if (!normalizedAllowed.includes(effectiveRole)) {
      logDenial(req, 'role_mismatch', normalizedAllowed, effectiveRole);
      return res.status(403).json({
        success: false,
        error: "You're not allowed to perform this action.",
      });
    }

    return next();
  };
};

const requireRole = (...allowedRoles) => createRoleMiddleware(allowedRoles, { strictDb: false });
requireRole.strict = (...allowedRoles) => createRoleMiddleware(allowedRoles, { strictDb: true });

module.exports = requireRole;

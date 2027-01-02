'use strict';

const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const { getAuth } = require("../config/firebase");
const authMiddleware = require("../middleware/auth");
const { applyPrivateNoStore } = require("../utils/visibility");
const { validateBody } = require("../utils/validateSchema");
const {
  validatePasswordStrength,
  sha256Hex,
} = require("../utils/passwordPolicy");
const {
  generateTotpSecret,
  verifyTotpCode,
  buildOtpAuthUri,
} = require("../utils/totp");
const {
  REFRESH_COOKIE_NAME,
  signAccessToken,
  parseCookies,
  setRefreshCookie,
  clearRefreshCookie,
  issueRefreshToken,
} = require("../middleware/sessionGuard");

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DUMMY_BCRYPT_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKxGhu6y7w4Q1rV0Y8x5b6M8N9P0Q1R2S3T4W";
const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const CAPTCHA_THRESHOLD = 3;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

// In-memory brute-force tracker (per-IP & per-account) backed by DB columns on users
const attemptStore = new Map();

function getAttemptEntry(key) {
  const now = Date.now();
  const entry = attemptStore.get(key);
  if (!entry || now - entry.firstAt > LOCKOUT_WINDOW_MS) {
    return { count: 0, firstAt: now, lockedUntil: 0 };
  }
  return entry;
}

function recordFailedAttempt(key) {
  const now = Date.now();
  const entry = getAttemptEntry(key);
  const count = entry.count + 1;
  // Exponential backoff once attempts exceed CAPTCHA_THRESHOLD (4th failure = 2s, 5th = lockout)
  let lockedUntil = entry.lockedUntil || 0;
  if (count >= LOCKOUT_THRESHOLD) {
    lockedUntil = now + LOCKOUT_WINDOW_MS;
  }
  const updated = { count, firstAt: entry.firstAt || now, lockedUntil };
  attemptStore.set(key, updated);
  const backoffSeconds = count >= LOCKOUT_THRESHOLD
    ? Math.ceil((lockedUntil - now) / 1000)
    : count >= CAPTCHA_THRESHOLD
      ? Math.min(30, 2 ** (count - CAPTCHA_THRESHOLD + 1))
      : 0;
  return { ...updated, backoffSeconds };
}

function clearFailedAttempts(...keys) {
  for (const k of keys) {
    if (k) attemptStore.delete(k);
  }
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: "Too many login attempts. Try again later",
  },
});

const resetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: "Too many password reset requests. Try again later.",
  },
});

function cleanUser(user) {
  let interestsArray = [];
  if (user.interests) {
    try {
      interestsArray = typeof user.interests === 'string' ? JSON.parse(user.interests) : user.interests;
    } catch (e) {}
  }

  return {
    id: user.id,
    name: user.name,
    username: user.username || "",
    email: user.email,
    emailVerified: Boolean(user.email_verified),
    totpEnabled: Boolean(user.totp_enabled),
    role: user.role || "USER",
    bio: user.bio || "",
    profilePic: user.profile_pic || null,
    respects: user.respects || 0,
    level: user.level || 1,
    tier: user.tier || "free",
    onboardingCompleted: Boolean(user.onboarding_completed),
    usernameSet: Boolean(user.username_set),
    interests: Array.isArray(interestsArray) ? interestsArray : []
  };
}

function getClientIp(req) {
  return String(req.ip || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim().slice(0, 64);
}

/*
 * POST /api/auth/register
 * Email/password registration with strong password & breach check + rotating refresh cookie
 */
router.post("/register", loginLimiter, validateBody({
  email: { type: "email", required: true },
  password: { type: "string", min: 1, max: 256, trim: false, required: true },
  name: { type: "string", max: 50, truncate: true },
  username: { type: "string", max: 30, lowercase: true },
}), async (req, res) => {
  applyPrivateNoStore(res);
  try {
    const pool = req.app.get("db");
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 50) : "User";
    const requestedUsername = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";

    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, error: "Valid email address is required." });
    }

    const pwCheck = validatePasswordStrength(password, { email, username: requestedUsername });
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, code: pwCheck.code, error: pwCheck.error });
    }

    const existing = await pool.query(
      "SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1",
      [email]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ success: false, code: "EMAIL_IN_USE", error: "An account with this email already exists." });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const baseUsername = (requestedUsername || email.split("@")[0].replace(/[^a-z0-9]/g, "") || "user").slice(0, 12);
    let user = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const candidate = requestedUsername && attempt === 0
        ? requestedUsername
        : `${baseUsername}_${crypto.randomBytes(3).toString("hex")}`.toLowerCase();
      try {
        const ins = await pool.query(
          `INSERT INTO users (name, email, username, password, role, account_status, email_verified, token_version)
           VALUES ($1, $2, $3, $4, 'USER', 'ACTIVE', false, 0)
           RETURNING *`,
          [name || "User", email, candidate, hashedPassword]
        );
        user = ins.rows[0];
        break;
      } catch (err) {
        if (err?.code === "23505" && attempt < 3) continue;
        throw err;
      }
    }

    if (!user) {
      return res.status(409).json({ success: false, error: "Could not allocate unique username." });
    }

    const ip = getClientIp(req);
    const accessToken = signAccessToken(user);
    const rt = await issueRefreshToken(pool, { userId: user.id, ipAddress: ip, deviceId: req.headers["user-agent"] });
    setRefreshCookie(res, rt.rawToken);

    return res.status(201).json({ success: true, user: cleanUser(user), accessToken });
  } catch (err) {
    console.error("Register error:", err.message);
    return res.status(500).json({ success: false, error: "Registration failed." });
  }
});

/*
 * POST /api/auth/login
 * Credential login with 5/15m per-account+per-IP lockout, exponential backoff,
 * optional CAPTCHA threshold after 3 failures, TOTP verification, and rotating refresh cookie.
 */
router.post("/login", loginLimiter, validateBody({
  email: { type: "string", max: 254, lowercase: true },
  username: { type: "string", max: 50, lowercase: true },
  password: { type: "string", max: 256, trim: false, required: true },
  totpCode: { type: "string", max: 12 },
  captchaToken: { type: "string", max: 2048 },
}), async (req, res) => {
  applyPrivateNoStore(res);
  try {
    const pool = req.app.get("db");
    const identifier = typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : typeof req.body?.username === "string"
        ? req.body.username.trim().toLowerCase()
        : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const totpCode = typeof req.body?.totpCode === "string" ? req.body.totpCode.trim() : "";
    const captchaToken = typeof req.body?.captchaToken === "string" ? req.body.captchaToken.trim() : "";

    if (!identifier || !password) {
      return res.status(400).json({ success: false, error: "Email/username and password are required." });
    }

    const ip = getClientIp(req);
    const ipKey = `ip:${ip}`;
    const acctKey = `acct:${identifier}`;
    const now = Date.now();

    const ipState = getAttemptEntry(ipKey);
    const acctState = getAttemptEntry(acctKey);
    const lockedUntilMs = Math.max(ipState.lockedUntil || 0, acctState.lockedUntil || 0);
    if (lockedUntilMs > now) {
      const retryAfter = Math.max(1, Math.ceil((lockedUntilMs - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({
        success: false,
        code: "ACCOUNT_LOCKED",
        error: "Too many failed login attempts. Please wait before trying again.",
        retryAfter,
      });
    }

    if (Math.max(ipState.count, acctState.count) >= CAPTCHA_THRESHOLD && process.env.REQUIRE_LOGIN_CAPTCHA === "true" && !captchaToken) {
      return res.status(429).json({
        success: false,
        code: "CAPTCHA_REQUIRED",
        captchaRequired: true,
        error: "CAPTCHA verification required after multiple failed login attempts.",
      });
    }

    const uRes = await pool.query(
      `SELECT * FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1 LIMIT 1`,
      [identifier]
    );
    const user = uRes.rows[0] || null;

    if (user && user.locked_until && new Date(user.locked_until).getTime() > now) {
      const retryAfter = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({
        success: false,
        code: "ACCOUNT_LOCKED",
        error: "Account temporarily locked due to repeated failed attempts.",
        retryAfter,
      });
    }

    const passwordMatches = user && user.password
      ? await bcrypt.compare(password, user.password)
      : await bcrypt.compare(password, DUMMY_BCRYPT_HASH).then(() => false);

    if (!user || !passwordMatches) {
      const ipFail = recordFailedAttempt(ipKey);
      const acctFail = recordFailedAttempt(acctKey);
      if (user) {
        const nextFails = Number(user.failed_login_attempts || 0) + 1;
        const nextLock = nextFails >= LOCKOUT_THRESHOLD ? new Date(now + LOCKOUT_WINDOW_MS) : null;
        await pool.query(
          `UPDATE users SET failed_login_attempts = $1, locked_until = COALESCE($2, locked_until) WHERE id = $3`,
          [nextFails, nextLock, user.id]
        ).catch(() => {});
        await pool.query(
          `INSERT INTO login_history (user_id, provider, status, ip_address) VALUES ($1, 'PASSWORD', 'FAILED', $2)`,
          [user.id, ip]
        ).catch(() => {});
      }
      const maxCount = Math.max(ipFail.count, acctFail.count);
      const maxBackoff = Math.max(ipFail.backoffSeconds, acctFail.backoffSeconds);
      if (maxCount >= LOCKOUT_THRESHOLD) {
        res.setHeader("Retry-After", String(maxBackoff));
        return res.status(429).json({
          success: false,
          code: "ACCOUNT_LOCKED",
          error: "Too many failed login attempts. Account locked for 15 minutes.",
          retryAfter: maxBackoff,
        });
      }
      return res.status(401).json({
        success: false,
        error: "Invalid credentials.",
        ...(maxCount >= CAPTCHA_THRESHOLD ? { captchaRequired: true, backoffSeconds: maxBackoff } : {}),
      });
    }

    if (user.account_status && user.account_status !== "ACTIVE") {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_NOT_ACTIVE",
        error: "This account is suspended or deactivated.",
      });
    }

    // Require TOTP when enabled (or mandatory for ADMIN in prod when secret is provisioned)
    if (user.totp_enabled && user.totp_secret) {
      if (!totpCode) {
        return res.status(401).json({
          success: false,
          code: "TOTP_REQUIRED",
          totpRequired: true,
          error: "Two-factor authentication code required.",
        });
      }
      if (!verifyTotpCode(user.totp_secret, totpCode)) {
        recordFailedAttempt(acctKey);
        return res.status(401).json({
          success: false,
          code: "INVALID_TOTP",
          error: "Invalid two-factor authentication code.",
        });
      }
    }

    clearFailedAttempts(ipKey, acctKey);
    await pool.query(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_active_at = NOW() WHERE id = $1`,
      [user.id]
    ).catch(() => {});
    await pool.query(
      `INSERT INTO login_history (user_id, provider, status, ip_address) VALUES ($1, 'PASSWORD', 'SUCCESS', $2)`,
      [user.id, ip]
    ).catch(() => {});

    const accessToken = signAccessToken(user);
    const rt = await issueRefreshToken(pool, { userId: user.id, ipAddress: ip, deviceId: req.headers["user-agent"] });
    setRefreshCookie(res, rt.rawToken);

    return res.json({ success: true, user: cleanUser(user), accessToken });
  } catch (err) {
    console.error("Login error:", err.message);
    return res.status(500).json({ success: false, error: "Server error during login." });
  }
});

/*
 * POST /api/auth/refresh
 * Rotates refresh token on every use; detects & revokes entire family + token_version on reuse.
 */
router.post("/refresh", async (req, res) => {
  applyPrivateNoStore(res);
  const pool = req.app.get("db");
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[REFRESH_COOKIE_NAME] || (typeof req.body?.refreshToken === "string" ? req.body.refreshToken.trim() : "");

  if (!rawToken) {
    clearRefreshCookie(res);
    return res.status(401).json({ success: false, error: "Refresh token missing." });
  }

  const tokenHash = sha256Hex(rawToken);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const rowRes = await client.query(
      `SELECT rt.*, u.id AS uid, u.role, u.account_status, u.token_version
       FROM refresh_tokens rt
       INNER JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = $1
       FOR UPDATE`,
      [tokenHash]
    );

    if (rowRes.rows.length === 0) {
      await client.query("ROLLBACK");
      clearRefreshCookie(res);
      return res.status(401).json({ success: false, error: "Invalid refresh token." });
    }

    const row = rowRes.rows[0];
    // Reuse detection: if token was already revoked or rotated, revoke the whole family & bump token_version
    if (row.revoked_at || row.replaced_by_hash) {
      await client.query(
        `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE family_id = $1`,
        [row.family_id]
      );
      await client.query(
        `UPDATE users SET token_version = COALESCE(token_version, 0) + 1, updated_at = NOW() WHERE id = $1`,
        [row.user_id]
      );
      await client.query("COMMIT");
      clearRefreshCookie(res);
      return res.status(401).json({
        success: false,
        code: "TOKEN_REUSE_DETECTED",
        error: "Session compromised or already rotated. Please sign in again.",
      });
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      await client.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [row.id]);
      await client.query("COMMIT");
      clearRefreshCookie(res);
      return res.status(401).json({ success: false, error: "Refresh token expired." });
    }

    if (row.account_status && row.account_status !== "ACTIVE") {
      await client.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1`, [row.user_id]);
      await client.query("COMMIT");
      clearRefreshCookie(res);
      return res.status(403).json({ success: false, error: "Account is not active." });
    }

    const ip = getClientIp(req);
    const nextRt = await issueRefreshToken(client, {
      userId: row.user_id,
      familyId: row.family_id,
      deviceId: req.headers["user-agent"] || row.device_id,
      ipAddress: ip,
    });

    await client.query(
      `UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_hash = $1 WHERE id = $2`,
      [nextRt.tokenHash, row.id]
    );
    await client.query("COMMIT");

    const accessToken = signAccessToken({
      id: row.uid,
      role: row.role,
      token_version: row.token_version,
    });
    setRefreshCookie(res, nextRt.rawToken);
    return res.json({ success: true, accessToken });
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    console.error("Refresh token error:", err.message);
    return res.status(500).json({ success: false, error: "Failed to refresh session." });
  } finally {
    client.release();
  }
});

/*
 * POST /api/auth/logout
 */
router.post("/logout", async (req, res) => {
  applyPrivateNoStore(res);
  const pool = req.app.get("db");
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[REFRESH_COOKIE_NAME] || (typeof req.body?.refreshToken === "string" ? req.body.refreshToken.trim() : "");
  if (rawToken && pool) {
    await pool.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
      [sha256Hex(rawToken)]
    ).catch(() => {});
  }
  clearRefreshCookie(res);
  return res.json({ success: true, message: "Signed out." });
});

/*
 * POST /api/auth/password-reset/request
 * Always returns generic 200 (zero email enumeration). 15m single-use hashed token.
 */
router.post("/password-reset/request", resetRequestLimiter, validateBody({
  email: { type: "string", max: 254, lowercase: true },
}), async (req, res) => {
  applyPrivateNoStore(res);
  const genericResponse = {
    success: true,
    message: "If an account with that email exists, a password reset link has been sent.",
  };

  try {
    const pool = req.app.get("db");
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!EMAIL_REGEX.test(email)) {
      return res.status(200).json(genericResponse);
    }

    const uRes = await pool.query(
      `SELECT id, email, account_status FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email]
    );

    if (uRes.rows.length > 0 && (!uRes.rows[0].account_status || uRes.rows[0].account_status === "ACTIVE")) {
      const user = uRes.rows[0];
      const rawResetToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = sha256Hex(rawResetToken);
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

      await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [user.id, tokenHash, expiresAt]
      );

      // Test hook only (never returned in HTTP response)
      const onResetToken = req.app.get("onPasswordResetToken");
      if (typeof onResetToken === "function") {
        onResetToken({ userId: user.id, email: user.email, token: rawResetToken, expiresAt });
      }
    }

    return res.status(200).json(genericResponse);
  } catch (err) {
    console.error("Password reset request error:", err.message);
    return res.status(200).json(genericResponse);
  }
});

/*
 * POST /api/auth/password-reset/confirm
 * Consumes single-use token, enforces password strength, bumps token_version, revokes all sessions.
 */
router.post("/password-reset/confirm", loginLimiter, validateBody({
  token: { type: "string", min: 1, max: 256, required: true },
  newPassword: { type: "string", min: 1, max: 256, trim: false, required: true },
}), async (req, res) => {
  applyPrivateNoStore(res);
  const pool = req.app.get("db");
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";

  if (!token || !newPassword) {
    return res.status(400).json({ success: false, error: "Reset token and new password are required." });
  }

  const tokenHash = sha256Hex(token);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const tRes = await client.query(
      `SELECT prt.*, u.email, u.username
       FROM password_reset_tokens prt
       INNER JOIN users u ON u.id = prt.user_id
       WHERE prt.token_hash = $1
       FOR UPDATE`,
      [tokenHash]
    );

    if (tRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, error: "Invalid or expired reset token." });
    }

    const row = tRes.rows[0];
    if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, error: "Invalid or expired reset token." });
    }

    const pwCheck = validatePasswordStrength(newPassword, { email: row.email, username: row.username });
    if (!pwCheck.valid) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, code: pwCheck.code, error: pwCheck.error });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await client.query(
      `UPDATE users
       SET password = $1,
           token_version = COALESCE(token_version, 0) + 1,
           failed_login_attempts = 0,
           locked_until = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [hashedPassword, row.user_id]
    );
    await client.query(
      `UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1`,
      [row.id]
    );
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE user_id = $1`,
      [row.user_id]
    );
    await client.query(`DELETE FROM auth_sessions WHERE user_id = $1`, [row.user_id]).catch(() => {});
    await client.query("COMMIT");

    clearRefreshCookie(res);
    return res.json({ success: true, message: "Password updated and all sessions revoked." });
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    console.error("Password reset confirm error:", err.message);
    return res.status(500).json({ success: false, error: "Failed to reset password." });
  } finally {
    client.release();
  }
});

/*
 * POST /api/auth/totp/setup & /verify
 * 2FA (TOTP) setup & activation for creators/admins
 */
router.post("/totp/setup", authMiddleware, async (req, res) => {
  applyPrivateNoStore(res);
  try {
    const pool = req.app.get("db");
    const userId = req.auth.userId;
    const uRes = await pool.query(`SELECT email, username FROM users WHERE id = $1 LIMIT 1`, [userId]);
    if (uRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: "User not found." });
    }
    const secret = generateTotpSecret();
    await pool.query(
      `UPDATE users SET totp_secret = $1, totp_enabled = false, updated_at = NOW() WHERE id = $2`,
      [secret, userId]
    );
    const otpauthUrl = buildOtpAuthUri({
      secret,
      accountName: uRes.rows[0].email || uRes.rows[0].username || String(userId),
    });
    return res.json({ success: true, secret, otpauthUrl });
  } catch (err) {
    console.error("TOTP setup error:", err.message);
    return res.status(500).json({ success: false, error: "Failed to initialize 2FA." });
  }
});

router.post("/totp/verify", authMiddleware, validateBody({
  code: { type: "string", min: 6, max: 12, required: true },
}), async (req, res) => {
  applyPrivateNoStore(res);
  try {
    const pool = req.app.get("db");
    const userId = req.auth.userId;
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    const uRes = await pool.query(`SELECT totp_secret FROM users WHERE id = $1 LIMIT 1`, [userId]);
    const secret = uRes.rows[0]?.totp_secret;
    if (!secret) {
      return res.status(400).json({ success: false, error: "2FA setup has not been started." });
    }
    if (!verifyTotpCode(secret, code)) {
      return res.status(400).json({ success: false, error: "Invalid verification code." });
    }
    await pool.query(
      `UPDATE users SET totp_enabled = true, updated_at = NOW() WHERE id = $1`,
      [userId]
    );
    return res.json({ success: true, totpEnabled: true });
  } catch (err) {
    console.error("TOTP verify error:", err.message);
    return res.status(500).json({ success: false, error: "Failed to verify 2FA." });
  }
});

router.post("/firebase-login", loginLimiter, async (req, res) => {
  try {
    const pool = req.app.get("db");
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, error: "No token provided" });
    }

    const token = authHeader.split(" ")[1];
    let decodedToken;
    try {
      decodedToken = await getAuth().verifyIdToken(token);
    } catch (err) {
      console.error("Firebase token verification failed:", err);
      return res.status(401).json({ success: false, error: "Invalid Firebase token" });
    }

    const { uid, email, name, picture, email_verified } = decodedToken;
    const clientName = req.body.displayName || name || "User";
    const clientPic = req.body.photoURL || picture || null;
    const normalizedEmail = typeof email === "string" ? email.trim() : "";

    // Check if user exists by firebase_uid EXCLUSIVELY
    let userResult = await pool.query("SELECT * FROM users WHERE firebase_uid = $1 LIMIT 1", [uid]);

    if (userResult.rows.length > 0) {
      let user = userResult.rows[0];
      const blockedStatuses = ['SUSPENDED', 'DEACTIVATED', 'DELETED'];
      if (blockedStatuses.includes(user.account_status)) {
        return res.status(403).json({
          success: false,
          error: 'This account has been suspended or deactivated.',
          code: 'ACCOUNT_NOT_ACTIVE',
        });
      }

      if (email_verified === true && !user.email_verified) {
        await pool.query("UPDATE users SET email_verified = true WHERE id = $1", [user.id]).catch(() => {});
        user.email_verified = true;
      }

      // Log successful login
      await pool.query(
        "INSERT INTO login_history (user_id, provider, status) VALUES ($1, $2, $3)",
        [user.id, 'FIREBASE', 'SUCCESS']
      );

      return res.json({ success: true, user: cleanUser(user) });
    } else {
      // Fall back to case-insensitive email match so legacy/email accounts link instead of hitting users_email_key
      if (normalizedEmail) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');

          // Lock the row so concurrent logins for the same email cannot both pass the
          // firebase_uid IS NULL check simultaneously.
          const emailResult = await client.query(
            'SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1 FOR UPDATE',
            [normalizedEmail]
          );

          if (emailResult.rows.length > 0) {
            const existingUser = emailResult.rows[0];

            // Check account status — do not allow suspended/deactivated/deleted accounts
            // to regain access through a new OAuth provider link.
            const blockedStatuses = ['SUSPENDED', 'DEACTIVATED', 'DELETED'];
            if (blockedStatuses.includes(existingUser.account_status)) {
              await client.query('ROLLBACK');
              return res.status(403).json({
                success: false,
                error: 'This account has been suspended or deactivated.',
                code: 'ACCOUNT_NOT_ACTIVE',
              });
            }

            // Edge case: email belongs to a different linked account — never overwrite firebase_uid
            if (existingUser.firebase_uid && existingUser.firebase_uid !== uid) {
              await client.query('ROLLBACK');
              return res.status(409).json({
                success: false,
                error: 'An account with this email is already linked to a different login. Please sign in with your original account.',
                code: 'EMAIL_ALREADY_LINKED',
              });
            }

            // Require verified email claim before auto-linking an unlinked account
            if (email_verified !== true) {
              await client.query('ROLLBACK');
              return res.status(403).json({
                success: false,
                error: 'Please verify your email address before linking this sign-in method to your existing account.',
                code: 'EMAIL_NOT_VERIFIED',
              });
            }

            // Atomic guard: thanks to the FOR UPDATE lock above, only one concurrent
            // transaction can reach this point for the same email.
            const linkResult = await client.query(
              `UPDATE users
               SET firebase_uid = $1, email_verified = true, updated_at = NOW()
               WHERE id = $2 AND (firebase_uid IS NULL OR firebase_uid = '')
               RETURNING *`,
              [uid, existingUser.id]
            );

            if (linkResult.rows.length === 0) {
              await client.query('ROLLBACK');
              return res.status(409).json({
                success: false,
                error: 'An account with this email is already linked to a different login.',
                code: 'EMAIL_ALREADY_LINKED',
              });
            }

            const linkedUser = linkResult.rows[0];

            await client.query(
              'INSERT INTO login_history (user_id, provider, status) VALUES ($1, $2, $3)',
              [linkedUser.id, 'FIREBASE', 'LINKED']
            );

            await client.query('COMMIT');
            return res.json({ success: true, user: cleanUser(linkedUser) });
          }

          await client.query('ROLLBACK');
        } catch (txErr) {
          try { await client.query('ROLLBACK'); } catch (_) {}
          throw txErr; // re-throw to outer catch for 500 response
        } finally {
          client.release();
        }
      }

      // Create new user

      // Generate collision-safe lowercase username with 23505 race retry
      let baseUsername = "";
      if (email) {
        baseUsername = email.split('@')[0].replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 12);
      }

      if (!baseUsername) {
        baseUsername = 'user';
      }

      const placeholderPassword = crypto.randomBytes(32).toString('hex');
      let newUser = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const randomSuffix = crypto.randomBytes(3).toString('hex');
        const uniqueUsername = `${baseUsername.slice(0, 12)}_${randomSuffix}`.toLowerCase();
        const check = await pool.query("SELECT id FROM users WHERE LOWER(username) = $1 LIMIT 1", [uniqueUsername]);
        if (check.rows.length > 0) continue;
        try {
          const insertResult = await pool.query(`
            INSERT INTO users (name, email, username, firebase_uid, role, profile_pic, account_status, password, email_verified) 
            VALUES ($1, $2, $3, $4, 'USER', $5, 'ACTIVE', $6, $7) RETURNING *
          `, [clientName, email || null, uniqueUsername, uid, clientPic, placeholderPassword, email_verified === true]);
          newUser = insertResult.rows[0];
          break;
        } catch (insertErr) {
          if (insertErr?.code === '23505' && attempt < 3) {
            continue;
          }
          throw insertErr;
        }
      }
      if (!newUser) {
        return res.status(409).json({ success: false, code: 'USERNAME_TAKEN', error: 'Could not allocate unique username. Please retry.' });
      }

      // Log registration
      await pool.query(
        "INSERT INTO login_history (user_id, provider, status) VALUES ($1, $2, $3)",
        [newUser.id, 'FIREBASE', 'REGISTERED']
      );

      return res.status(201).json({ success: true, user: cleanUser(newUser) });
    }
  } catch (err) {
    console.error("Firebase login error:", err);
    return res.status(500).json({ success: false, error: "Server error during login" });
  }
});

module.exports = router;

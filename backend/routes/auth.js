const express = require("express");
const crypto = require("crypto");
const { getAuth } = require("../config/firebase");
const rateLimit = require("express-rate-limit");

const router = express.Router();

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
    role: user.role || "audience",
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
               SET firebase_uid = $1, updated_at = NOW()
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

      // Generate collision-safe username (bounded <= 19 chars to match 3-20 char rule)
      let baseUsername = "";
      if (email) {
        baseUsername = email.split('@')[0].replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 12);
      }

      if (!baseUsername) {
        baseUsername = 'user';
      }

      // Generate a short 6-char random suffix (using Math.random for simplicity, or crypto)
      const randomSuffix = Math.random().toString(36).substring(2, 8);
      let uniqueUsername = `${baseUsername}_${randomSuffix}`;

      let isUnique = false;
      let counter = 1;
      while (!isUnique) {
        const check = await pool.query("SELECT id FROM users WHERE LOWER(username) = $1", [uniqueUsername]);
        if (check.rows.length === 0) {
          isUnique = true;
        } else {
          uniqueUsername = `${baseUsername.slice(0, 10)}_${randomSuffix}${counter}`;
          counter++;
        }
      }

      // Firebase users have no password — generate a cryptographically random
      // placeholder to satisfy the NOT NULL constraint on the password column.
      const placeholderPassword = crypto.randomBytes(32).toString('hex');

      const insertResult = await pool.query(`
        INSERT INTO users (name, email, username, firebase_uid, role, profile_pic, account_status, password) 
        VALUES ($1, $2, $3, $4, 'USER', $5, 'ACTIVE', $6) RETURNING *
      `, [clientName, email || null, uniqueUsername, uid, clientPic, placeholderPassword]);

      const newUser = insertResult.rows[0];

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

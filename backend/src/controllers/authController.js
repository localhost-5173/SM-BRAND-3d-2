const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const AdminUser = require('../models/AdminUser');
const PasswordReset = require('../models/PasswordReset');
const { isEmailConfigured, sendOtpEmail } = require('../utils/emailService');
const logger = require('../utils/logger');
const { TOKEN_COOKIE_OPTIONS, clearTokenCookie } = require('../utils/authCookie');
const { signSessionToken } = require('../utils/sessionToken');
const { BoundedExpiryMap } = require('../utils/boundedExpiryMap');

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const RESET_TOKEN_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MAX_OTP_ATTEMPTS = 5;
// F-05: session tokens are short-lived; the cookie dies with the token's own `exp`.
const DEFAULT_SESSION_TTL = '1h';
const FALLBACK_SESSION_MAX_AGE_MS = 60 * 60 * 1000;
// F-08: every recovery response is padded to this floor so an existing account (extra
// database work) and a non-existent one return in indistinguishable time.
const RECOVERY_RESPONSE_FLOOR_MS = 300;
const RECOVERY_UNIFORM_MESSAGE =
  'If an administrator account exists for that email, a 6-digit verification code has been sent.';

// Dummy bcrypt hash used to normalize response timing when email does not exist
const DUMMY_BCRYPT_HASH = '$2a$12$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

// F-04: every rejected login answers the same way, whether the email is unknown, the password
// is wrong, or the account is temporarily locked. A distinct lock notice would confirm that an
// account exists and would tell an attacker when to stop guessing.
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password.';

function sendInvalidCredentials(res) {
  return res.status(401).json({
    success: false,
    error: {
      code: 'UNAUTHORIZED',
      message: INVALID_CREDENTIALS_MESSAGE
    }
  });
}

// Cooldown tracker for non-existent emails so the cooldown response cannot reveal account
// existence. Bounded and TTL-scoped (F-16): expired entries are dropped on access and the
// oldest are evicted at capacity, so distinct addresses cannot grow memory without limit.
const nonExistentCooldowns = new BoundedExpiryMap({
  maxEntries: 5000,
  ttlMs: RESEND_COOLDOWN_MS
});

function getSessionTtl() {
  return process.env.JWT_EXPIRES_IN || DEFAULT_SESSION_TTL;
}

/**
 * Derive the cookie lifetime from the signed token's own `exp` claim so the cookie
 * and the JWT cannot drift apart when JWT_EXPIRES_IN changes.
 */
function getTokenMaxAgeMs(token) {
  const decoded = jwt.decode(token);
  if (!decoded || typeof decoded.exp !== 'number') {
    return FALLBACK_SESSION_MAX_AGE_MS;
  }
  return Math.max(0, decoded.exp * 1000 - Date.now());
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^\S+@\S+\.\S+$/.test(email) && email.length <= 254;
}

function getHmacSecret() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is required for cryptographic hashing.');
  }
  return process.env.JWT_SECRET;
}

function hashValue(purpose, email, value) {
  return crypto
    .createHmac('sha256', getHmacSecret())
    .update(`${purpose}:${email}:${value}`)
    .digest('hex');
}

function safeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function validatePasswordComplexity(password) {
  if (typeof password !== 'string') {
    return 'Password must be a valid text string.';
  }
  if (password.length < 10) {
    return 'Password must be at least 10 characters long.';
  }
  if (password.length > 128) {
    return 'Password cannot exceed 128 characters.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/\d/.test(password)) {
    return 'Password must include at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character.';
  }
  return null;
}

async function equalizeRecoveryResponseTime(startedAtMs) {
  const remaining = RECOVERY_RESPONSE_FLOOR_MS - (Date.now() - startedAtMs);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

/**
 * Delivers the OTP after the HTTP response is handed off (F-08). A failed send is logged and
 * the orphaned reset record is removed so the address is not left holding an unusable code.
 */
function deliverOtpOutOfBand({ user, resetRecord, otp }) {
  setImmediate(() => {
    sendOtpEmail({
      to: user.email,
      name: user.name,
      otp,
      expiresMinutes: 10
    }).catch(async (mailErr) => {
      logger.error(`Password recovery email dispatch failed: ${mailErr.message}`);
      try {
        await PasswordReset.deleteOne({ _id: resetRecord._id });
      } catch (cleanupErr) {
        logger.error(`Password recovery record cleanup failed: ${cleanupErr.message}`);
      }
    });
  });
}

/**
 * Admin: Login with email and password.
 * Enforces the per-account 5-attempt lockout (15 minutes) and returns the JWT in an HttpOnly
 * cookie. Every rejection — unknown email, wrong password, active lock — returns the same 401
 * body (F-04), so the endpoint cannot be used to find out which addresses exist or are locked.
 */
async function login(req, res, next) {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'BAD_REQUEST',
          message: 'Email and password are required.'
        }
      });
    }

    const user = await AdminUser.findOne({ email }).select('+password_hash');

    if (!user) {
      // Constant-time mitigation: execute bcrypt compare even when email does not exist
      await bcrypt.compare(String(password), DUMMY_BCRYPT_HASH);
      return sendInvalidCredentials(res);
    }

    const now = new Date();

    // An active lock is reported exactly like a wrong password (F-04). The dummy comparison
    // keeps the work on this path close to the real password path, so response time does not
    // reveal the lock either. Attempts made while locked are not written back, so an attacker
    // cannot extend the 15-minute window by continuing to guess.
    if (user.lock_until && user.lock_until.getTime() > now.getTime()) {
      await bcrypt.compare(String(password), DUMMY_BCRYPT_HASH);
      return sendInvalidCredentials(res);
    }

    const isMatch = await user.comparePassword(String(password));
    if (!isMatch) {
      // Atomically increment failed attempts (or reset to 1 if an expired lock just elapsed)
      await AdminUser.findOneAndUpdate(
        { _id: user._id },
        [
          {
            $set: {
              failed_login_attempts: {
                $cond: [
                  { $and: [{ $ne: ['$lock_until', null] }, { $lte: ['$lock_until', now] }] },
                  1,
                  { $add: [{ $ifNull: ['$failed_login_attempts', 0] }, 1] }
                ]
              }
            }
          },
          {
            $set: {
              lock_until: {
                $cond: [
                  { $gte: ['$failed_login_attempts', MAX_LOGIN_ATTEMPTS] },
                  new Date(now.getTime() + LOCK_DURATION_MS),
                  null
                ]
              }
            }
          }
        ],
        { new: true }
      );

      // The counter may now have reached MAX_LOGIN_ATTEMPTS and armed the 15-minute lock.
      // The response stays identical to a plain wrong password (F-04), so the caller cannot
      // learn that the address exists or that the lock just started.
      return sendInvalidCredentials(res);
    }

    // Successful login: atomically reset lockout counters and record last_login
    const freshUser = await AdminUser.findByIdAndUpdate(
      user._id,
      {
        $set: {
          failed_login_attempts: 0,
          lock_until: null,
          last_login: now
        }
      },
      { new: true }
    );

    const tokenVersion = typeof freshUser.token_version === 'number' ? freshUser.token_version : 0;

    // Sign session token with token_version for revocation on logout/password reset
    const token = signSessionToken(
      { id: freshUser._id, role: freshUser.role, tv: tokenVersion },
      getSessionTtl()
    );

    res.cookie('token', token, {
      ...TOKEN_COOKIE_OPTIONS,
      maxAge: getTokenMaxAgeMs(token)
    });

    return res.json({
      success: true,
      data: {
        user: {
          id: freshUser._id,
          name: freshUser.name,
          email: freshUser.email,
          role: freshUser.role
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Logout and revoke the session server-side.
 * Incrementing token_version invalidates every JWT already issued for this admin
 * (including any copy of this cookie), because requireAuth compares the token's `tv`
 * claim against the stored value on each request.
 * The cookie is cleared only after the revocation write succeeds, so a failed write leaves
 * the session usable and retryable rather than silently deleting it from the browser.
 */
async function logout(req, res, next) {
  try {
    await AdminUser.updateOne({ _id: req.user._id }, { $inc: { token_version: 1 } });
  } catch (err) {
    return next(err);
  }

  clearTokenCookie(res);

  return res.json({
    success: true,
    data: {
      message: 'Logged out successfully.'
    }
  });
}

/**
 * Admin: Verify active session and return current admin identity.
 */
function getMe(req, res) {
  return res.json({
    success: true,
    data: {
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role
      }
    }
  });
}

/**
 * Admin: Request password reset 6-digit OTP via Gmail SMTP.
 * Enforces 60s resend cooldown and avoids account enumeration.
 */
async function forgotPassword(req, res, next) {
  try {
    const email = normalizeEmail(req.body?.email);

    if (!email || !isValidEmail(email)) {
      return res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Please enter a valid email address.'
        }
      });
    }

    if (!isEmailConfigured()) {
      return res.status(503).json({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Password recovery email service is not configured. Please contact the system administrator.'
        }
      });
    }

    const requestStartedAtMs = Date.now();
    const nowMs = requestStartedAtMs;
    const now = new Date(nowMs);

    const user = await AdminUser.findOne({ email });

    if (!user) {
      const lastSent = nonExistentCooldowns.get(email);
      if (lastSent && nowMs - lastSent < RESEND_COOLDOWN_MS) {
        const retryAfter = Math.ceil((RESEND_COOLDOWN_MS - (nowMs - lastSent)) / 1000);
        await equalizeRecoveryResponseTime(requestStartedAtMs);
        res.set('Retry-After', String(retryAfter));
        return res.status(429).json({
          success: false,
          error: {
            code: 'COOLDOWN_ACTIVE',
            message: `Please wait ${retryAfter} seconds before requesting another verification code.`,
            retryAfter
          }
        });
      }

      nonExistentCooldowns.set(email, nowMs);

      await equalizeRecoveryResponseTime(requestStartedAtMs);

      return res.json({
        success: true,
        data: {
          message: RECOVERY_UNIFORM_MESSAGE
        }
      });
    }

    // Check 60-second resend cooldown against most recent active reset record
    const existingReset = await PasswordReset.findOne({
      admin_id: user._id,
      used: false
    }).sort({ last_sent_at: -1 });

    if (existingReset && existingReset.last_sent_at) {
      const elapsed = nowMs - existingReset.last_sent_at.getTime();
      if (elapsed < RESEND_COOLDOWN_MS) {
        const retryAfter = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
        await equalizeRecoveryResponseTime(requestStartedAtMs);
        res.set('Retry-After', String(retryAfter));
        return res.status(429).json({
          success: false,
          error: {
            code: 'COOLDOWN_ACTIVE',
            message: `Please wait ${retryAfter} seconds before requesting another verification code.`,
            retryAfter
          }
        });
      }
    }

    // Generate cryptographically secure 6-digit OTP (100000 - 999999)
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashValue('otp', email, otp);

    // Invalidate any prior unused reset records for this admin
    await PasswordReset.deleteMany({ admin_id: user._id, used: false });

    const resetRecord = await PasswordReset.create({
      admin_id: user._id,
      email,
      otp_hash: otpHash,
      otp_expires_at: new Date(nowMs + OTP_EXPIRY_MS),
      attempts: 0,
      last_sent_at: now,
      used: false
    });

    // Respond in the same time as the non-existent-account branch, then deliver the OTP
    // out-of-band: the SMTP conversation must no longer sit on the response path (F-08).
    await equalizeRecoveryResponseTime(requestStartedAtMs);

    res.json({
      success: true,
      data: {
        message: RECOVERY_UNIFORM_MESSAGE
      }
    });

    deliverOtpOutOfBand({ user, resetRecord, otp });
    return;
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Verify 6-digit OTP and issue single-use resetToken bound to server record.
 */
async function verifyResetOtp(req, res, next) {
  try {
    const email = normalizeEmail(req.body?.email);
    const otp = String(req.body?.otp || '').trim();

    if (!email || !isValidEmail(email) || !/^\d{6}$/.test(otp)) {
      return res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Valid email address and 6-digit verification code are required.'
        }
      });
    }

    const record = await PasswordReset.findOne({
      email,
      used: false
    }).sort({ createdAt: -1 });

    if (!record) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_OTP',
          message: 'Invalid or expired verification code.'
        }
      });
    }

    if (record.verified_at) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'OTP_ALREADY_USED',
          message: 'This verification code has already been used. Please request a new code.'
        }
      });
    }

    if (record.otp_expires_at.getTime() <= Date.now()) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'OTP_EXPIRED',
          message: 'Verification code has expired. Please request a new code.'
        }
      });
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      return res.status(429).json({
        success: false,
        error: {
          code: 'OTP_ATTEMPTS_EXCEEDED',
          message: 'Maximum verification attempts exceeded. Please request a new verification code.'
        }
      });
    }

    const expectedHash = hashValue('otp', email, otp);
    const matches = safeHexEqual(record.otp_hash, expectedHash);

    if (!matches) {
      const updated = await PasswordReset.findByIdAndUpdate(
        record._id,
        { $inc: { attempts: 1 } },
        { new: true }
      );

      if (updated && updated.attempts >= MAX_OTP_ATTEMPTS) {
        await PasswordReset.updateOne({ _id: record._id }, { $set: { used: true } });
        return res.status(429).json({
          success: false,
          error: {
            code: 'OTP_ATTEMPTS_EXCEEDED',
            message: 'Maximum verification attempts exceeded. Please request a new verification code.'
          }
        });
      }

      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_OTP',
          message: 'Invalid or expired verification code.'
        }
      });
    }

    // Issue single-use cryptographic reset authorization token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = hashValue('reset', email, resetToken);
    const now = new Date();

    const verified = await PasswordReset.findOneAndUpdate(
      {
        _id: record._id,
        verified_at: null,
        used: false,
        otp_expires_at: { $gt: now }
      },
      {
        $set: {
          verified_at: now,
          reset_token_hash: resetTokenHash,
          reset_token_expires_at: new Date(now.getTime() + RESET_TOKEN_EXPIRY_MS)
        }
      },
      { new: true }
    );

    if (!verified) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_OTP',
          message: 'Invalid or expired verification code.'
        }
      });
    }

    return res.json({
      success: true,
      data: {
        message: 'Verification code confirmed. Please set your new password.',
        resetToken
      }
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Complete password reset using server-issued resetToken.
 * Validates password complexity, hashes password, revokes all JWT sessions, and cleans up reset records.
 */
async function resetPassword(req, res, next) {
  try {
    const email = normalizeEmail(req.body?.email);
    const resetToken = String(req.body?.resetToken || '').trim();
    const newPassword = req.body?.newPassword;

    if (!email || !isValidEmail(email) || !resetToken) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'BAD_REQUEST',
          message: 'Valid email and reset authorization token are required.'
        }
      });
    }

    const passwordError = validatePasswordComplexity(newPassword);
    if (passwordError) {
      return res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: passwordError
        }
      });
    }

    const tokenHash = hashValue('reset', email, resetToken);
    const now = new Date();

    // Atomically consume the verified reset record so it cannot be reused
    const claimed = await PasswordReset.findOneAndUpdate(
      {
        email,
        reset_token_hash: tokenHash,
        verified_at: { $ne: null },
        used: false,
        reset_token_expires_at: { $gt: now }
      },
      {
        $set: { used: true }
      },
      { new: true }
    );

    if (!claimed) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_RESET_TOKEN',
          message: 'Reset session is invalid or has expired. Please verify your email again.'
        }
      });
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    // Update password, clear any account lockout, and increment token_version to revoke all prior JWTs
    const updatedAdmin = await AdminUser.findOneAndUpdate(
      { _id: claimed.admin_id, email },
      {
        $set: {
          password_hash: passwordHash,
          failed_login_attempts: 0,
          lock_until: null
        },
        $inc: { token_version: 1 }
      },
      { new: true }
    );

    // Clean up all reset records for this admin
    await PasswordReset.deleteMany({ admin_id: claimed.admin_id });

    if (!updatedAdmin) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Administrator account not found.'
        }
      });
    }

    // Clear active cookie if caller is currently authenticated
    clearTokenCookie(res);

    return res.json({
      success: true,
      data: {
        message: 'Password updated successfully. Please sign in with your new password.'
      }
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  login,
  logout,
  getMe,
  forgotPassword,
  verifyResetOtp,
  resetPassword
};

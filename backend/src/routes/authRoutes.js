const express = require('express');
const router = express.Router();

const authController = require('../controllers/authController');
const requireAuth = require('../middleware/auth');
const csrfCheck = require('../middleware/csrfCheck');
const mongoSanitize = require('../middleware/mongoSanitize');
const {
  authLimiter,
  forgotPasswordLimiter,
  otpVerifyLimiter
} = require('../middleware/rateLimiter');

// Session responses carry cookies and admin identity, so they must never be cached.
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Auth payloads are tiny (email, password, 6-digit OTP): cap JSON bodies at 10 KB,
// then sanitize NoSQL operators out of the parsed body/query (F-06).
router.use(express.json({ limit: '10kb' }));
router.use(mongoSanitize);

// Login with IP rate limiter and per-account lockout
router.post('/login', authLimiter, authController.login);

// Logout (Protected + CSRF check)
router.post('/logout', requireAuth, csrfCheck, authController.logout);

// Session Verification (Protected)
router.get('/me', requireAuth, authController.getMe);

// Password Recovery Flow (Public, rate limited)
router.post('/forgot-password', forgotPasswordLimiter, authController.forgotPassword);
router.post('/verify-reset-otp', otpVerifyLimiter, authController.verifyResetOtp);
router.post('/reset-password', otpVerifyLimiter, authController.resetPassword);

module.exports = router;

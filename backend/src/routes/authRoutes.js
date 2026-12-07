const express = require('express');
const router = express.Router();

const authController = require('../controllers/authController');
const requireAuth = require('../middleware/auth');
const csrfCheck = require('../middleware/csrfCheck');
const {
  authLimiter,
  forgotPasswordLimiter,
  otpVerifyLimiter
} = require('../middleware/rateLimiter');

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

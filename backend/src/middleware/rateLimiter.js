const rateLimit = require('express-rate-limit');

// Rate limiter for lead submissions: 10 submissions per 15 minutes per IP
const leadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many quotation requests from this IP. Please wait 15 minutes before submitting again.'
      }
    });
  }
});

// IP-based defense-in-depth rate limiter for admin login (complements per-account 5-attempt lockout)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.set('Retry-After', '900');
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many failed login attempts from this IP. Please wait 15 minutes before trying again.'
      }
    });
  }
});

// Rate limiter for forgot-password OTP requests: 10 per 15 minutes per IP
const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.set('Retry-After', '900');
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many password recovery requests. Please wait 15 minutes before trying again.'
      }
    });
  }
});

// Rate limiter for OTP verification & password reset: 15 per 15 minutes per IP
const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.set('Retry-After', '900');
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many verification attempts. Please wait 15 minutes before trying again.'
      }
    });
  }
});

module.exports = {
  leadLimiter,
  authLimiter,
  forgotPasswordLimiter,
  otpVerifyLimiter
};

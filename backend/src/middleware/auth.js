const AdminUser = require('../models/AdminUser');
const { clearTokenCookie } = require('../utils/authCookie');
const { verifySessionToken } = require('../utils/sessionToken');

function sendUnauthorized(req, res, message) {
  // A rejected session cookie is unusable (expired, malformed, revoked or belonging to a
  // deleted account), so drop it instead of leaving the browser retrying it on every load.
  if (req.cookies?.token) {
    clearTokenCookie(res);
  }

  return res.status(401).json({
    success: false,
    error: {
      code: 'UNAUTHORIZED',
      message
    }
  });
}

async function requireAuth(req, res, next) {
  // Extract token from HttpOnly cookie or Authorization header
  let token = req.cookies?.token;

  if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return sendUnauthorized(req, res, 'Authentication required. Please sign in to the admin panel.');
  }

  // A missing, malformed, expired, wrongly-signed or wrongly-issued token is an
  // authentication failure (F-09 pins algorithm, issuer, audience and required claims).
  let decoded;
  try {
    decoded = verifySessionToken(token);
  } catch (err) {
    return sendUnauthorized(req, res, 'Session has expired or is invalid. Please sign in again.');
  }

  // A database failure is a server problem, not a bad session: it must never be reported
  // as 401, because that would sign an otherwise valid admin out of the panel.
  let user;
  try {
    user = await AdminUser.findById(decoded.id).select('-password_hash');
  } catch (err) {
    return next(err);
  }

  if (!user) {
    return sendUnauthorized(req, res, 'Admin user session is invalid. User account no longer exists.');
  }

  // Verify JWT token version to ensure password resets and logouts revoke all prior sessions
  const userVersion = typeof user.token_version === 'number' ? user.token_version : 0;
  const tokenVersion = typeof decoded.tv === 'number' ? decoded.tv : 0;
  if (tokenVersion !== userVersion) {
    return sendUnauthorized(req, res, 'Session is no longer valid. Please sign in again.');
  }

  req.user = user;
  return next();
}

module.exports = requireAuth;

/**
 * SM BRAND — CSRF Defense-in-Depth Middleware
 * Validates Origin or Referer header for state-changing admin requests (POST, PUT, PATCH, DELETE).
 *
 * F-07: origins are compared as parsed, normalized origins (scheme + host + port), never as
 * string prefixes. `https://admin.example.com.attacker.net` therefore does not satisfy
 * `https://admin.example.com`, and header values that cannot be parsed fail closed.
 */

function parseHttpUrl(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url;
  } catch (e) {
    return null;
  }
}

function getAllowedOrigin() {
  const url = parseHttpUrl(process.env.FRONTEND_URL);
  return url ? url.origin : null;
}

function csrfCheck(req, res, next) {
  const method = req.method.toUpperCase();
  // Safe methods do not require origin check
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    return next();
  }

  const originHeader = req.headers.origin;
  const refererHeader = req.headers.referer;
  const host = req.headers.host;

  const originUrl = parseHttpUrl(originHeader);
  const refererUrl = parseHttpUrl(refererHeader);
  const allowedOrigin = getAllowedOrigin();

  // Same host as the API that served the request (the admin panel is same-origin here).
  const isSameHost =
    (originUrl && originUrl.host === host) || (refererUrl && refererUrl.host === host);

  // Exact origin equality with the configured frontend, for a separately hosted admin UI.
  const isAllowedOrigin =
    allowedOrigin !== null &&
    ((originUrl && originUrl.origin === allowedOrigin) ||
      (refererUrl && refererUrl.origin === allowedOrigin));

  if (isSameHost || isAllowedOrigin) {
    return next();
  }

  // Non-browser tooling (curl, probes) sends neither header. Preserved for development only:
  // production requires a verifiable Origin/Referer, and malformed values never fall here.
  if (!originHeader && !refererHeader && process.env.NODE_ENV !== 'production') {
    return next();
  }

  return res.status(403).json({
    success: false,
    error: {
      code: 'FORBIDDEN',
      message: 'Cross-origin state-changing request blocked by CSRF policy.'
    }
  });
}

module.exports = csrfCheck;

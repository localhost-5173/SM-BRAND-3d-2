/**
 * SM BRAND — CSRF Defense-in-Depth Middleware
 * Validates Origin or Referer header for state-changing admin requests (POST, PUT, PATCH, DELETE).
 *
 * F-07 / M-1: origins are compared as parsed, normalized origins — scheme, hostname and port —
 * never as string prefixes, and never on hostname alone. `https://admin.example.com.attacker.net`
 * cannot satisfy `https://admin.example.com`, and `http://admin.example.com` cannot satisfy
 * `https://admin.example.com`. Header values that cannot be parsed fail closed.
 *
 * Origin precedence: `Origin` is the authoritative signal (the Fetch standard defines it as the
 * request's initiator and forbids scripts from forging it), so when an Origin header is present
 * it is the *only* value checked — a Referer, however well-formed, can never rescue a hostile or
 * malformed Origin. `Referer` is consulted only when no Origin header was sent at all.
 *
 * M-2: there is no environment-based bypass. A request that carries neither Origin nor Referer
 * is rejected in development and in production alike, so the stretch is empty exactly when the
 * browser refused to tell us where it came from.
 *
 * ---------------------------------------------------------------------------------------------
 * Assumption about the request origin (`req.protocol`)
 * ---------------------------------------------------------------------------------------------
 * The origin a request arrived on is reconstructed as `${req.protocol}://${Host}`. Express
 * derives `req.protocol` from the socket, or — when `trust proxy` is enabled via the
 * `TRUST_PROXY` setting read in `server.js` (one hop by default) — from the last trusted hop's
 * `X-Forwarded-Proto`.
 *
 * Consequences, stated plainly because the deployment topology is not finalised:
 * - If the reverse proxy (Nginx / Cloudflare / Render) sets `X-Forwarded-Proto` correctly, the
 *   comparison is exact and HTTPS admin calls are accepted as HTTPS.
 * - If a proxy terminates TLS but does not forward the original scheme, Express reports `http`,
 *   so an `https://` Origin no longer matches the request origin and the state-changing request
 *   is rejected. That is a fail-closed availability failure, not a security hole, and it is the
 *   reason this middleware does not silently accept a scheme it cannot confirm.
 * - The escape hatch for that topology is configuration, not code: setting `FRONTEND_URL` to the
 *   public HTTPS origin lets the exact-origin branch below accept the request independently of
 *   `req.protocol`.
 * - Nothing here reads `NODE_ENV`, so local development and production behave identically.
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

/**
 * The normalized origin this request was addressed to, or null when it cannot be established.
 * `URL.origin` lowercases the host and drops default ports (`:443` for https, `:80` for http),
 * so a proxy-supplied `Host: admin.example.com:443` still equals an `https://admin.example.com`
 * Origin. A missing Host or an unexpected protocol yields null, which fails closed.
 */
function getRequestOrigin(req) {
  const host = req.headers && req.headers.host;
  const protocol = typeof req.protocol === 'string' ? req.protocol.toLowerCase() : '';

  if (!host || (protocol !== 'http' && protocol !== 'https')) {
    return null;
  }

  const url = parseHttpUrl(`${protocol}://${host}`);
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

  // An empty Origin header still counts as "present": it is a malformed value, and the policy is
  // that a present Origin is authoritative rather than something to route around.
  const hasOrigin = originHeader !== undefined && originHeader !== null;

  // Origin precedence: never fall back to Referer when Origin was sent — not when it is
  // malformed, not when its scheme is unsupported, and not when it is a foreign origin.
  const candidateUrl = hasOrigin ? parseHttpUrl(originHeader) : parseHttpUrl(refererHeader);

  if (candidateUrl !== null) {
    // Exact same-origin: scheme, hostname and port must all match the request itself.
    const requestOrigin = getRequestOrigin(req);
    const isSameOrigin = requestOrigin !== null && candidateUrl.origin === requestOrigin;

    // Exact origin equality with the configured frontend, for a separately hosted admin UI.
    const allowedOrigin = getAllowedOrigin();
    const isAllowedOrigin = allowedOrigin !== null && candidateUrl.origin === allowedOrigin;

    if (isSameOrigin || isAllowedOrigin) {
      return next();
    }
  }

  // No bypass for missing headers: a browser that made a same-origin request supplies at least
  // one of them, and non-browser tooling is expected to send a matching Origin or Referer.
  return res.status(403).json({
    success: false,
    error: {
      code: 'FORBIDDEN',
      message: 'Cross-origin state-changing request blocked by CSRF policy.'
    }
  });
}

module.exports = csrfCheck;

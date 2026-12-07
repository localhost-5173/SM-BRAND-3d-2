const jwt = require('jsonwebtoken');

/**
 * SM BRAND — Session token minting and verification (F-09).
 *
 * Both sides live in this codebase, so the signing algorithm, issuer and audience are
 * fixed constants rather than environment settings: there is exactly one issuer of these
 * tokens and exactly one consumer, and pinning the values here removes any chance of the
 * sign and verify paths drifting apart.
 *
 * Verification is deliberately strict:
 * - only HS256 is accepted (no algorithm negotiation, no `alg: none`);
 * - `iss` and `aud` must match the values below, so a token minted by another service
 *   that happens to share the secret is rejected;
 * - `id` and `exp` claims are mandatory, so an eternally valid token is not accepted;
 *   expiry itself is enforced by jsonwebtoken during verification.
 *
 * No fallback secret exists: a missing JWT_SECRET throws instead of degrading to an
 * empty/predictable key.
 */

const JWT_ALGORITHM = 'HS256';
const JWT_ISSUER = 'sm-brand-admin';
const JWT_AUDIENCE = 'sm-brand-admin-panel';
// Small allowance for machine clock skew between the issuer and verifier.
const JWT_CLOCK_TOLERANCE_SECONDS = 5;

function getSigningSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is required to sign and verify session tokens.');
  }
  return secret;
}

function signSessionToken(payload, ttl) {
  return jwt.sign(payload, getSigningSecret(), {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: ttl
  });
}

function verifySessionToken(token) {
  const decoded = jwt.verify(token, getSigningSecret(), {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    clockTolerance: JWT_CLOCK_TOLERANCE_SECONDS
  });

  if (!decoded || typeof decoded !== 'object') {
    throw new Error('Session token payload is malformed.');
  }
  if (!decoded.id) {
    throw new Error('Session token is missing the administrator identifier claim.');
  }
  if (typeof decoded.exp !== 'number') {
    throw new Error('Session token is missing an expiry claim.');
  }

  return decoded;
}

module.exports = {
  JWT_ALGORITHM,
  JWT_ISSUER,
  JWT_AUDIENCE,
  signSessionToken,
  verifySessionToken
};

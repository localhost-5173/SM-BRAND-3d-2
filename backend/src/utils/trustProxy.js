/**
 * SM BRAND — Express `trust proxy` resolution (F-03).
 *
 * `req.ip` (used by every rate limiter) and `req.protocol` (used by the CSRF check) both depend
 * on this setting. A hard-coded hop count is only correct for one exact deployment topology, so
 * the value is read from `TRUST_PROXY` and validated here at boot.
 *
 * Accepted values:
 *   (unset / empty)   -> 1 (the previous hard-coded value, so existing deployments do not change)
 *   false | off | 0   -> trust no forwarding header (the app is directly reachable)
 *   1 ... 10          -> number of trusted proxy hops (more than 10 is rejected)
 *   loopback | linklocal | uniquelocal
 *   127.0.0.1 | 10.0.0.0/8 | ::1 | 2001:db8::/32   (comma separated)
 *
 * `true` is rejected: it trusts every hop, so any client can forge `X-Forwarded-For`, and
 * express-rate-limit refuses to run with that setting.
 *
 * Note: Express returns the first untrusted address walking outward from the socket. A proxy
 * that *appends* to `X-Forwarded-For` therefore lets the caller control `req.ip`, whatever the
 * trust value is. The proxy must overwrite the header (see backend/README.md §3.3).
 */

const net = require('net');

const DEFAULT_TRUST_PROXY = 1;
const MAX_TRUST_PROXY_HOPS = 10;
const TRUST_KEYWORDS = new Set(['loopback', 'linklocal', 'uniquelocal']);
const TRUE_VALUES = new Set(['true', 'on', 'yes']);
const FALSE_VALUES = new Set(['false', 'off', 'no', '0']);

function isIpOrSubnet(entry) {
  const slash = entry.lastIndexOf('/');
  const address = slash === -1 ? entry : entry.slice(0, slash);
  const kind = net.isIP(address);

  if (kind === 0) return false;
  if (slash === -1) return true;

  const prefix = entry.slice(slash + 1);
  if (!/^\d{1,3}$/.test(prefix)) return false;

  const bits = Number(prefix);
  const maxBits = kind === 6 ? 128 : 32;
  // A /0 range covers every address, so it would trust any hop. Reject it here even though
  // Express also refuses it, so the boot error names TRUST_PROXY instead of a vendor message.
  return bits >= 1 && bits <= maxBits;
}

/** True for a syntactically valid IPv4/IPv6 CIDR entry whose prefix length is 0. */
function hasZeroPrefix(entry) {
  const slash = entry.lastIndexOf('/');
  if (slash === -1) return false;
  if (net.isIP(entry.slice(0, slash)) === 0) return false;

  const prefix = entry.slice(slash + 1);
  return /^\d{1,3}$/.test(prefix) && Number(prefix) === 0;
}

/**
 * Convert a `TRUST_PROXY` string into a value Express accepts.
 * Invalid input throws, so a bad deployment setting stops the server at boot instead of
 * silently weakening or breaking client-IP handling.
 */
function parseTrustProxy(raw) {
  if (raw === undefined || raw === null) {
    return DEFAULT_TRUST_PROXY;
  }

  const value = String(raw).trim();
  if (value === '') {
    return DEFAULT_TRUST_PROXY;
  }

  const lower = value.toLowerCase();

  if (FALSE_VALUES.has(lower)) {
    return false;
  }

  if (TRUE_VALUES.has(lower)) {
    throw new Error(
      'TRUST_PROXY=true is not allowed: it trusts every hop, lets any client forge ' +
        'X-Forwarded-For, and express-rate-limit rejects it. Set a hop count or a proxy ' +
        'IP/subnet list instead.'
    );
  }

  if (/^\d+$/.test(value)) {
    const hops = Number(value);

    if (hops === 0) {
      return false;
    }

    if (hops > MAX_TRUST_PROXY_HOPS) {
      throw new Error(
        `TRUST_PROXY hop count ${hops} is too large (maximum ${MAX_TRUST_PROXY_HOPS}). ` +
          'A count above the real chain length would trust every hop, like TRUST_PROXY=true.'
      );
    }

    return hops;
  }

  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    throw new Error(`Invalid TRUST_PROXY value: "${value}"`);
  }

  for (const entry of entries) {
    if (TRUST_KEYWORDS.has(entry.toLowerCase())) continue;

    if (hasZeroPrefix(entry)) {
      throw new Error(
        `Invalid TRUST_PROXY entry: "${entry}". The /0 prefix would trust every address; ` +
          'use a narrower proxy range.'
      );
    }

    if (!isIpOrSubnet(entry)) {
      throw new Error(
        `Invalid TRUST_PROXY entry: "${entry}". Use false, a hop count, or proxy IPs/subnets.`
      );
    }
  }

  return entries;
}

function describeTrustProxy(setting) {
  if (setting === false) {
    return 'disabled (req.ip is the TCP peer address, forwarding headers ignored)';
  }
  if (setting === true) {
    return 'all hops trusted (discouraged)';
  }
  if (typeof setting === 'number') {
    return `${setting} hop(s)`;
  }
  if (Array.isArray(setting)) {
    return `trusted proxy list: ${setting.join(', ')}`;
  }
  return String(setting);
}

module.exports = {
  parseTrustProxy,
  describeTrustProxy,
  DEFAULT_TRUST_PROXY
};

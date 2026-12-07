/**
 * SM BRAND — Explicit field whitelisting for write endpoints (F-11).
 *
 * Admin write handlers previously bound whole request bodies to Mongoose models, so a
 * caller could set fields the UI never exposes (identifiers, timestamps, internal flags).
 * These helpers copy only the fields an endpoint legitimately accepts, which keeps the
 * models' server-controlled values out of reach of a request body.
 */

function pickAllowedFields(source, allowedFields) {
  const picked = {};

  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return picked;
  }

  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(source, field)) {
      picked[field] = source[field];
    }
  }

  return picked;
}

/**
 * Coerces a value to a trimmed, length-capped string. Used for nested structures
 * (product spec rows, settings depots) that the model stores as free text.
 */
function toBoundedString(value, maxLength) {
  return String(value == null ? '' : value)
    .trim()
    .slice(0, maxLength);
}

module.exports = { pickAllowedFields, toBoundedString };

const crypto = require('crypto');
const cloudinary = require('../config/cloudinary');
const logger = require('./logger');

/**
 * SM BRAND — Safe cleanup of replaced product images.
 *
 * The Product model stores one plain image URL string. Cloudinary returns the public_id
 * on upload, but the admin UI does not keep it, so the id is derived from the URL. Only
 * URLs that point at the configured cloud and the project's own folder are managed here.
 * Everything else (external hosts, other folders, hand-written paths) is left untouched.
 */

const PRODUCT_IMAGE_FOLDER = 'sm-brand/products';
const CLOUDINARY_HOST = 'res.cloudinary.com';
const MAX_URL_LENGTH = 2048;
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'];

function configuredCloudName() {
  const name = process.env.CLOUDINARY_CLOUD_NAME;
  return name ? String(name).trim().toLowerCase() : '';
}

function stripImageExtension(filename) {
  const lower = filename.toLowerCase();
  const match = IMAGE_EXTENSIONS.find((ext) => lower.endsWith(ext));
  return match ? filename.slice(0, filename.length - match.length) : filename;
}

/**
 * Derive a Cloudinary public_id from a stored product image URL.
 * Returns the public_id string, or null when the URL is not a managed product asset.
 */
function extractPublicId(rawUrl, options = {}) {
  if (typeof rawUrl !== 'string') return null;

  const url = rawUrl.trim();
  if (!url || url.length > MAX_URL_LENGTH) return null;

  let parsed;
  try {
    parsed = new URL(url);
  } catch (err) {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.hostname.toLowerCase() !== CLOUDINARY_HOST) return null;
  if (parsed.port || parsed.username || parsed.password) return null;
  if (parsed.search || parsed.hash) return null;

  const cloudName =
    options.cloudName === undefined
      ? configuredCloudName()
      : String(options.cloudName || '').trim().toLowerCase();
  if (!cloudName) return null;

  // Percent-encoding can hide extra path separators, so reject it outright.
  if (parsed.pathname.includes('%')) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 5) return null;
  if (segments[0].toLowerCase() !== cloudName) return null;
  if (segments[1] !== 'image' || segments[2] !== 'upload') return null;

  let rest = segments.slice(3);
  while (rest.length > 0 && /^v\d+$/.test(rest[0])) {
    rest = rest.slice(1);
  }

  // Exactly <folder>/<subfolder>/<file>: no nested public ids and no extra segments.
  if (rest.length !== 3) return null;
  if (rest[0] !== 'sm-brand' || rest[1] !== 'products') return null;

  const file = rest[2];
  if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(file)) return null;

  const base = stripImageExtension(file);
  if (!base || base === '.' || base === '..') return null;

  return `${PRODUCT_IMAGE_FOLDER}/${base}`;
}

async function countImageReferences(imageUrl, Product) {
  if (!Product || typeof Product.countDocuments !== 'function') return null;
  try {
    return await Product.countDocuments({ img: imageUrl });
  } catch (err) {
    return null;
  }
}

/**
 * Delete a product image from Cloudinary only when no product references it any more.
 * Never throws: the database write has already succeeded, so cleanup failure must not
 * change the API result.
 */
async function removeProductImageIfUnused(imageUrl, Product, options = {}) {
  if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
    return { deleted: false, reason: 'no-image' };
  }

  const publicId = extractPublicId(imageUrl, options);
  if (!publicId) {
    return { deleted: false, reason: 'not-managed' };
  }

  const references = await countImageReferences(imageUrl, Product);
  if (references === null) {
    logger.warn('Image cleanup skipped: reference check failed.', { publicId });
    return { deleted: false, reason: 'reference-check-failed', publicId };
  }
  if (references > 0) {
    return { deleted: false, reason: 'still-referenced', references, publicId };
  }

  if (typeof cloudinary.isConfigured === 'function' && !cloudinary.isConfigured()) {
    logger.warn('Image cleanup skipped: Cloudinary is not configured.', { publicId });
    return { deleted: false, reason: 'not-configured', publicId };
  }

  try {
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true
    });
    const outcome = result && result.result ? result.result : 'unknown';

    if (outcome === 'ok' || outcome === 'not found') {
      return { deleted: outcome === 'ok', reason: outcome, publicId };
    }

    logger.error('Image cleanup returned an unexpected result.', {
      ref: crypto.randomUUID(),
      publicId,
      result: String(outcome)
    });
    return { deleted: false, reason: 'unexpected-result', publicId };
  } catch (err) {
    // Provider errors can name the account, so only the reference and public id are logged.
    logger.error('Image cleanup failed.', {
      ref: crypto.randomUUID(),
      publicId,
      error: err && err.message ? err.message : 'unknown error'
    });
    return { deleted: false, reason: 'delete-failed', publicId };
  }
}

/**
 * Cleanup for a product update: skip when the URL did not change.
 */
async function removeReplacedProductImage(previousImageUrl, nextImageUrl, Product, options = {}) {
  if (typeof previousImageUrl !== 'string' || !previousImageUrl.trim()) {
    return { deleted: false, reason: 'no-previous-image' };
  }
  if (previousImageUrl === nextImageUrl) {
    return { deleted: false, reason: 'unchanged' };
  }
  return removeProductImageIfUnused(previousImageUrl, Product, options);
}

module.exports = {
  PRODUCT_IMAGE_FOLDER,
  extractPublicId,
  removeProductImageIfUnused,
  removeReplacedProductImage
};

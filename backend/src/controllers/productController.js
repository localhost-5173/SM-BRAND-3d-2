const mongoose = require('mongoose');
const Product = require('../models/Product');
const { pickAllowedFields, toBoundedString } = require('../utils/fieldWhitelist');
const { escapeRegex } = require('../utils/safeRegex');
const { removeReplacedProductImage, removeProductImageIfUnused } = require('../utils/media');

// F-11: fields the product editor legitimately writes. Anything else in the body
// (identifiers, timestamps, internal flags) is dropped rather than bound to the model.
const PRODUCT_WRITABLE_FIELDS = [
  'slug',
  'name',
  'price_label',
  'spec',
  'badge',
  'category',
  'tag',
  'img',
  'description',
  'specs',
  'price_numeric',
  'is_active',
  'sort_order',
  'is_compared',
  'compare_order'
];

const MAX_SPEC_ROWS = 40;
const SPEC_CELL_MAX_LENGTH = 160;

function buildProductPayload(body) {
  const payload = pickAllowedFields(body, PRODUCT_WRITABLE_FIELDS);

  if (Object.prototype.hasOwnProperty.call(payload, 'specs')) {
    payload.specs = Array.isArray(payload.specs)
      ? payload.specs.slice(0, MAX_SPEC_ROWS).map((row) =>
          Array.isArray(row)
            ? [
                toBoundedString(row[0], SPEC_CELL_MAX_LENGTH),
                toBoundedString(row[1], SPEC_CELL_MAX_LENGTH)
              ]
            : []
        )
      : [];
  }

  return payload;
}

/**
 * Public: List active products for catalog grids.
 * Preserves raw JSON array response for backward compatibility with assets/js/sm.js.
 */
async function getPublicProducts(req, res, next) {
  try {
    const { category, tag, compared } = req.query;
    const filter = { is_active: true };

    if (category) {
      filter.category = String(category).trim();
    }
    if (tag) {
      filter.tag = String(tag).trim();
    }

    let sort = { sort_order: 1, name: 1 };
    if (compared === 'true') {
      filter.is_compared = true;
      sort = { compare_order: 1, name: 1 };
    }

    const products = await Product.find(filter).sort(sort).lean();
    // Return raw array directly to match frontend expectations
    return res.json(products);
  } catch (err) {
    next(err);
  }
}

/**
 * Public: Get single product by slug or id.
 * Returns raw JSON object for backward compatibility.
 */
async function getPublicProductBySlug(req, res, next) {
  try {
    const { slug } = req.params;
    let product = await Product.findOne({ slug: slug, is_active: true }).lean();

    // Fallback lookup if key is a valid 24-character hex ObjectId
    if (!product && mongoose.Types.ObjectId.isValid(slug)) {
      product = await Product.findOne({ _id: slug, is_active: true }).lean();
    }

    if (!product) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Product with slug '${slug}' not found.`
        }
      });
    }

    return res.json(product);
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: List all products (active and inactive) with optional filters.
 */
async function getAdminProducts(req, res, next) {
  try {
    const { category, search } = req.query;
    const filter = {};

    if (category && category !== 'all') {
      filter.category = category;
    }
    if (search) {
      // F-12: escape metacharacters and cap the length so caller text stays a literal
      // substring instead of a backtracking pattern evaluated by MongoDB.
      const q = escapeRegex(search);
      if (q) {
        filter.$or = [
          { name: { $regex: q, $options: 'i' } },
          { slug: { $regex: q, $options: 'i' } }
        ];
      }
    }

    const products = await Product.find(filter).sort({ sort_order: 1, createdAt: -1 }).lean();
    return res.json({
      success: true,
      data: products
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Create a new product.
 */
async function createAdminProduct(req, res, next) {
  try {
    const product = await Product.create(buildProductPayload(req.body));
    return res.status(201).json({
      success: true,
      data: product
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Update an existing product.
 * Enforces slug immutability: rejects with VALIDATION_ERROR if slug change is attempted.
 */
async function updateAdminProduct(req, res, next) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Product with ID '${id}' not found.`
        }
      });
    }

    const existing = await Product.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Product with ID '${id}' not found.`
        }
      });
    }

    // Reject slug modification
    if (req.body.slug && req.body.slug !== existing.slug) {
      return res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Product slug is immutable and cannot be changed after creation.'
        }
      });
    }

    // Whitelisted payload only; slug is immutable and was equality-checked above.
    const payload = buildProductPayload(req.body);
    delete payload.slug;

    // Old image is captured before the save so the asset can be cleaned up afterwards.
    const previousImg = existing.img;

    Object.assign(existing, payload);
    const updated = await existing.save();

    // Database write is final at this point; cleanup never changes the response.
    await removeReplacedProductImage(previousImg, updated.img, Product);

    return res.json({
      success: true,
      data: updated
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Delete a product permanently.
 */
async function deleteAdminProduct(req, res, next) {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Product with ID '${id}' not found.`
        }
      });
    }

    const deleted = await Product.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Product with ID '${id}' not found.`
        }
      });
    }

    // Record is gone first; the asset is removed only if nothing else uses it.
    await removeProductImageIfUnused(deleted.img, Product);

    return res.json({
      success: true,
      data: {
        message: 'Product deleted successfully.'
      }
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getPublicProducts,
  getPublicProductBySlug,
  getAdminProducts,
  createAdminProduct,
  updateAdminProduct,
  deleteAdminProduct
};

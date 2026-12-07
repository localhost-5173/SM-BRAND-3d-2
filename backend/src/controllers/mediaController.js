const crypto = require('crypto');
const cloudinary = require('../config/cloudinary');
const { validateImageSignature } = require('../middleware/upload');
const logger = require('../utils/logger');
const path = require('path');

/**
 * Admin: Upload product photography to Cloudinary with binary signature verification.
 */
async function uploadImage(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'BAD_REQUEST',
          message: 'No image file uploaded in the request.'
        }
      });
    }

    // Verify binary magic bytes
    const isValidSignature = validateImageSignature(req.file.buffer);
    if (!isValidSignature) {
      return res.status(422).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'File binary signature does not match a valid JPEG, PNG, or WebP image.'
        }
      });
    }

    // Check if Cloudinary service is properly configured with real credentials
    if (typeof cloudinary.isConfigured === 'function' && !cloudinary.isConfigured()) {
      return res.status(503).json({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Cloudinary image service is not configured. Please supply valid credentials (CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET) in backend/.env'
        }
      });
    }

    // Sanitize filename
    const parsedName = path.parse(req.file.originalname).name;
    const cleanBase = parsedName.toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 40);
    const uniquePublicId = `${cleanBase}-${Date.now()}`;

    // Upload buffer to Cloudinary folder sm-brand/products
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: 'sm-brand/products',
        public_id: uniquePublicId,
        resource_type: 'image'
      },
      (error, result) => {
        if (error) {
          // Provider text can name the account, request ids and quota state, so it is logged
          // with a correlation id instead of being echoed to the caller (F-10).
          const errorRef = crypto.randomUUID();
          logger.error(
            `[${errorRef}] Cloudinary upload failed: ${error.message} (http_code: ${error.http_code || 500})`
          );
          return res.status(error.http_code === 401 ? 502 : 500).json({
            success: false,
            error: {
              code: error.http_code === 401 ? 'UPSTREAM_AUTH_ERROR' : 'UPLOAD_FAILED',
              message:
                error.http_code === 401
                  ? 'Image storage credentials were rejected. Please contact the system administrator.'
                  : 'Image upload failed while contacting the image provider. Please try again.',
              ref: errorRef
            }
          });
        }

        return res.status(201).json({
          success: true,
          data: {
            url: result.secure_url,
            public_id: result.public_id,
            format: result.format,
            width: result.width,
            height: result.height
          }
        });
      }
    );

    uploadStream.end(req.file.buffer);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  uploadImage
};

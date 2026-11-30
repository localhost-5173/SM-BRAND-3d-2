const path = require('path');
const cloudinary = require('cloudinary').v2;
const logger = require('../utils/logger');

// Defensive fallback: ensure backend/.env is loaded if config is required standalone
if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY) {
  require('dotenv').config({ path: path.join(__dirname, '../../.env') });
}

// Safely sanitize and trim credentials to prevent accidental whitespace/newline issues
const cloudName = process.env.CLOUDINARY_CLOUD_NAME ? String(process.env.CLOUDINARY_CLOUD_NAME).trim() : '';
const apiKey = process.env.CLOUDINARY_API_KEY ? String(process.env.CLOUDINARY_API_KEY).trim() : '';
const apiSecret = process.env.CLOUDINARY_API_SECRET ? String(process.env.CLOUDINARY_API_SECRET).trim() : '';

const isPlaceholder = (val) => !val || val.toLowerCase().startsWith('your_') || val.toLowerCase().includes('placeholder');

const missingVars = [];
if (!cloudName) missingVars.push('CLOUDINARY_CLOUD_NAME');
if (!apiKey) missingVars.push('CLOUDINARY_API_KEY');
if (!apiSecret) missingVars.push('CLOUDINARY_API_SECRET');

const placeholderVars = [];
if (cloudName && isPlaceholder(cloudName)) placeholderVars.push('CLOUDINARY_CLOUD_NAME');
if (apiKey && isPlaceholder(apiKey)) placeholderVars.push('CLOUDINARY_API_KEY');
if (apiSecret && isPlaceholder(apiSecret)) placeholderVars.push('CLOUDINARY_API_SECRET');

const isConfigured = missingVars.length === 0 && placeholderVars.length === 0;

if (isConfigured) {
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true
  });
  logger.info('Cloudinary configured successfully.');
} else if (placeholderVars.length > 0) {
  logger.warn(`Cloudinary credentials in backend/.env contain placeholder values: ${placeholderVars.join(', ')}. Image uploads will fail until real keys are provided.`);
} else {
  logger.warn(`Cloudinary credentials missing in environment: ${missingVars.join(', ')}.`);
}

// Expose helper to safely inspect configuration state without exposing secrets
cloudinary.isConfigured = () => isConfigured;

module.exports = cloudinary;

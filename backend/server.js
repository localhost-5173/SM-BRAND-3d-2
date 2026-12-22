const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');

const connectDB = require('./src/config/db');
const logger = require('./src/utils/logger');
const { globalLimiter } = require('./src/middleware/rateLimiter');
const errorHandler = require('./src/middleware/errorHandler');
const { parseTrustProxy, describeTrustProxy } = require('./src/utils/trustProxy');

const publicRoutes = require('./src/routes/publicRoutes');
const authRoutes = require('./src/routes/authRoutes');
const adminRoutes = require('./src/routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

// 1. Deployment proxy configuration (F-03). `req.ip` feeds every rate limiter and
//    `req.protocol` feeds the CSRF scheme check, so the hop count is read from TRUST_PROXY
//    instead of being hard-coded. The default stays 1 so existing deployments do not change.
//    The proxy must overwrite X-Forwarded-For; see backend/README.md §3.3.
//    Parsed before the database connect so an invalid value stops the boot immediately.
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
app.set('trust proxy', trustProxy);

// Connect to MongoDB Atlas
connectDB();

// 2. Security HTTP headers via Helmet
app.use(
  helmet({
    contentSecurityPolicy: false, // Disabled to allow procedural Three.js canvases, GSAP, and Google Fonts
    crossOriginEmbedderPolicy: false
  })
);

// 3. Global API abuse limiter — mounted before any body parser so oversized or
//    abusive payloads are rejected without being read into memory. Scoped to /api
//    so static site assets (images, vendor JS, 3D models) never count against it.
app.use('/api', globalLimiter);

// 4. Cookie parsing. Body parsing + NoSQL sanitization are mounted per-router
//    (see src/routes/*) so each endpoint group gets a size limit suited to its payload.
app.use(cookieParser());

// 5. Strict Whitelist: Only explicitly allowed public paths may be served over HTTP
const NOT_FOUND_PAGE = path.join(__dirname, '../frontend/404.html');

const ALLOWED_ROOT_PATHS = new Set([
  '/',
  '/index.html',
  '/machines.html',
  '/product.html',
  '/rolls.html',
  '/tools.html',
  '/service.html',
  '/contact.html',
  '/404.html',
  '/favicon.ico',
  '/robots.txt',
  '/index',
  '/machines',
  '/product',
  '/rolls',
  '/tools',
  '/service',
  '/contact',
  '/404'
]);

const BLOCKED_PREFIXES = ['/docs', '/backend', '/node_modules', '/src'];
const BLOCKED_EXACT = new Set([
  '/.env',
  '/.gitignore',
  '/backend_readme.md',
  '/readme.md',
  '/package.json',
  '/package-lock.json',
  '/server.js',
  '/load-test.js'
]);

function isBlockedPath(p) {
  if (p.startsWith('/.') || p.includes('/.')) return true;
  if (BLOCKED_EXACT.has(p)) return true;
  return BLOCKED_PREFIXES.some((prefix) => p === prefix || p.startsWith(prefix + '/'));
}

function sendNotFoundPage(req, res) {
  if ((req.method === 'GET' || req.method === 'HEAD') && req.accepts('html')) {
    return res.status(404).sendFile(NOT_FOUND_PAGE);
  }
  return res.status(404).send('Not Found');
}

app.use((req, res, next) => {
  const p = req.path.toLowerCase();

  // Always block sensitive repository paths with plain 404
  if (isBlockedPath(p)) return res.status(404).send('Not Found');

  // Allow REST API endpoints
  if (p === '/api' || p.startsWith('/api/')) return next();

  // Allow Admin dashboard
  if (p === '/admin' || p.startsWith('/admin/')) return next();

  // Allow Static frontend assets (css, js, img)
  if (p.startsWith('/assets/')) return next();

  // Serve custom 404 page with HTTP 404 status if requested directly
  if (p === '/404' || p === '/404.html') return sendNotFoundPage(req, res);

  // Allow Whitelisted root pages
  if (ALLOWED_ROOT_PATHS.has(p)) return next();

  // Unknown frontend routes render the custom 404 page with HTTP 404 status
  return sendNotFoundPage(req, res);
});

// 6. Mount REST API Routers
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', publicRoutes);

// 7. Mount Admin Dashboard (Phase 4 placeholder)
app.use('/admin', express.static(path.join(__dirname, '../admin')));

// 8. Serve Public Frontend Static Assets (Allowed: HTML files, assets/css, assets/js, assets/img)
app.use(
  express.static(path.join(__dirname, '../frontend'), {
    dotfiles: 'ignore',
    index: ['index.html'],
    extensions: ['html']
  })
);

// 9. API 404 Route Handler
app.all('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `API endpoint '${req.method} ${req.url}' was not found.`
    }
  });
});

// 10. Fallback 404 Handler
app.use((req, res) => {
  if (req.path.toLowerCase().startsWith('/assets/')) {
    return res.status(404).send('Not Found');
  }
  return sendNotFoundPage(req, res);
});

// 11. Centralized JSON Error Handler
app.use(errorHandler);

// Start HTTP Server
const server = app.listen(PORT, () => {
  logger.info(`SM BRAND Server running on port ${PORT} [NODE_ENV: ${process.env.NODE_ENV || 'development'}]`);
  logger.info(`Trust proxy: ${describeTrustProxy(trustProxy)}`);
  logger.info(`Public Website: http://localhost:${PORT}`);
  logger.info(`Admin Portal:   http://localhost:${PORT}/admin`);
  logger.info(`API Base URL:   http://localhost:${PORT}/api`);
});

module.exports = { app, server };

const test = require('node:test');
const assert = require('node:assert');

function createResponse() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    }
  };
  return res;
}

test('F-10: a 500 does not echo internal error text, but logs it with a reference', () => {
  const logCalls = [];
  const loggerPath = require.resolve('../src/utils/logger');
  require.cache[loggerPath] = {
    id: loggerPath,
    filename: loggerPath,
    loaded: true,
    exports: {
      info() {},
      warn() {},
      error: (message, stack) => logCalls.push({ message, stack })
    }
  };

  const errorHandler = require('../src/middleware/errorHandler');

  const err = new Error("connect ECONNREFUSED 10.0.0.5:27017 at /srv/app/backend/.env");
  const res = createResponse();
  errorHandler(err, { method: 'GET', url: '/api/leads' }, res, () => {});

  assert.strictEqual(res.statusCode, 500);
  assert.strictEqual(res.body.error.code, 'INTERNAL_SERVER_ERROR');
  assert.strictEqual(res.body.error.message, 'An unexpected internal server error occurred.');
  assert.ok(!JSON.stringify(res.body).includes('ECONNREFUSED'));
  assert.ok(!JSON.stringify(res.body).includes('/srv/app'));
  assert.match(res.body.error.ref, /^[0-9a-f-]{36}$/);

  assert.strictEqual(logCalls.length, 1);
  assert.ok(logCalls[0].message.includes(res.body.error.ref));
  assert.ok(logCalls[0].message.includes('ECONNREFUSED'));
  assert.ok(typeof logCalls[0].stack === 'string');
});

test('F-10: an internal error code never replaces the public error code', () => {
  const loggerPath = require.resolve('../src/utils/logger');
  require.cache[loggerPath] = {
    id: loggerPath,
    filename: loggerPath,
    loaded: true,
    exports: { info() {}, warn() {}, error() {} }
  };

  const errorHandler = require('../src/middleware/errorHandler');
  const err = new Error('driver failure');
  err.code = 'ECONNRESET';
  err.statusCode = 500;

  const res = createResponse();
  errorHandler(err, { method: 'POST', url: '/api/admin/products' }, res, () => {});

  assert.strictEqual(res.statusCode, 500);
  assert.strictEqual(res.body.error.code, 'INTERNAL_SERVER_ERROR');
  assert.strictEqual(res.body.error.message, 'An unexpected internal server error occurred.');
});

test('F-10: deliberate 4xx application messages are preserved', () => {
  const loggerPath = require.resolve('../src/utils/logger');
  require.cache[loggerPath] = {
    id: loggerPath,
    filename: loggerPath,
    loaded: true,
    exports: { info() {}, warn() {}, error() {} }
  };

  const errorHandler = require('../src/middleware/errorHandler');
  const err = new Error('Password must include at least one uppercase letter.');
  err.statusCode = 422;

  const res = createResponse();
  errorHandler(err, { method: 'POST', url: '/api/auth/reset-password' }, res, () => {});

  assert.strictEqual(res.statusCode, 422);
  assert.strictEqual(res.body.error.message, 'Password must include at least one uppercase letter.');
  assert.strictEqual(res.body.error.ref, undefined);
});

test('F-10: a CastError no longer echoes the raw cast value', () => {
  const loggerPath = require.resolve('../src/utils/logger');
  require.cache[loggerPath] = {
    id: loggerPath,
    filename: loggerPath,
    loaded: true,
    exports: { info() {}, warn() {}, error() {} }
  };

  const errorHandler = require('../src/middleware/errorHandler');
  const err = { name: 'CastError', message: 'Cast to ObjectId failed', value: 'customer@example.com' };

  const res = createResponse();
  errorHandler(err, { method: 'GET', url: '/api/products/x' }, res, () => {});

  assert.strictEqual(res.statusCode, 404);
  assert.strictEqual(res.body.error.message, 'The requested resource was not found.');
  assert.ok(!JSON.stringify(res.body).includes('customer@example.com'));
});

test('F-10: body-parser and payload-limit branches keep their existing contracts', () => {
  const loggerPath = require.resolve('../src/utils/logger');
  require.cache[loggerPath] = {
    id: loggerPath,
    filename: loggerPath,
    loaded: true,
    exports: { info() {}, warn() {}, error() {} }
  };

  const errorHandler = require('../src/middleware/errorHandler');

  const syntaxError = new SyntaxError('Unexpected token');
  syntaxError.status = 400;
  syntaxError.body = {};
  const syntaxRes = createResponse();
  errorHandler(syntaxError, { method: 'POST', url: '/api/leads' }, syntaxRes, () => {});
  assert.strictEqual(syntaxRes.statusCode, 400);
  assert.strictEqual(syntaxRes.body.error.code, 'BAD_REQUEST');

  const tooLarge = new Error('request entity too large');
  tooLarge.type = 'entity.too.large';
  const largeRes = createResponse();
  errorHandler(tooLarge, { method: 'POST', url: '/api/admin/products' }, largeRes, () => {});
  assert.strictEqual(largeRes.statusCode, 413);
  assert.strictEqual(largeRes.body.error.code, 'PAYLOAD_TOO_LARGE');
});

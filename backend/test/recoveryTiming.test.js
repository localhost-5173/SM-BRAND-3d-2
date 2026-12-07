const test = require('node:test');
const assert = require('node:assert');

process.env.JWT_SECRET = 'recovery-test-secret-0123456789abcdef';

const UNIFORM_MESSAGE =
  'If an administrator account exists for that email, a 6-digit verification code has been sent.';
const RESPONSE_FLOOR_MS = 300;

function createResponse() {
  const res = {
    statusCode: 200,
    body: null,
    respondedAt: null,
    headers: {},
    status(code) {
      res.statusCode = code;
      return res;
    },
    set(name, value) {
      res.headers[name.toLowerCase()] = value;
      return res;
    },
    json(payload) {
      res.body = payload;
      res.respondedAt = Date.now();
      return res;
    }
  };
  return res;
}

function stubModule(relativePath, exports) {
  const filename = require.resolve(relativePath);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

const state = {
  adminUser: null,
  existingReset: null,
  emailCalls: [],
  emailBehaviour: 'resolve',
  deletedRecords: [],
  createdRecords: [],
  nextError: null
};

stubModule('../src/utils/logger', { info() {}, warn() {}, error() {} });

stubModule('../src/utils/emailService', {
  isEmailConfigured: () => true,
  sendOtpEmail: (args) => {
    state.emailCalls.push({ ...args, calledAt: Date.now() });
    if (state.emailBehaviour === 'reject') {
      return Promise.reject(new Error('smtp unavailable'));
    }
    return Promise.resolve();
  }
});

stubModule('../src/models/AdminUser', {
  findOne: async () => state.adminUser
});

stubModule('../src/models/PasswordReset', {
  findOne: () => ({ sort: async () => state.existingReset }),
  deleteMany: async () => {},
  create: async (doc) => {
    state.createdRecords.push(doc);
    return { _id: 'reset-1', ...doc };
  },
  deleteOne: async (query) => {
    state.deletedRecords.push(query);
  }
});

const authController = require('../src/controllers/authController');

function nextHandler() {
  return (err) => {
    state.nextError = err;
  };
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

test.beforeEach(() => {
  state.adminUser = null;
  state.existingReset = null;
  state.emailCalls.length = 0;
  state.emailBehaviour = 'resolve';
  state.deletedRecords.length = 0;
  state.createdRecords.length = 0;
  state.nextError = null;
});

test('F-08: a non-existent account gets the uniform success body and no email', async () => {
  const res = createResponse();
  await authController.forgotPassword(
    { body: { email: 'unknown-account@example.com' } },
    res,
    nextHandler()
  );

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.data.message, UNIFORM_MESSAGE);
  assert.strictEqual(state.emailCalls.length, 0);
});

test('F-08: an existing account gets the same body, and the email is dispatched after the response', async () => {
  state.adminUser = { _id: 'admin-1', email: 'admin@example.com', name: 'Admin' };

  const res = createResponse();
  await authController.forgotPassword({ body: { email: 'admin@example.com' } }, res, nextHandler());

  assert.strictEqual(state.nextError, null);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.data.message, UNIFORM_MESSAGE);
  // Nothing has been sent yet at the moment the response was produced.
  assert.strictEqual(state.emailCalls.length, 0);

  await wait(50);

  assert.strictEqual(state.emailCalls.length, 1);
  assert.strictEqual(state.emailCalls[0].to, 'admin@example.com');
  assert.match(state.emailCalls[0].otp, /^\d{6}$/);
  assert.ok(state.emailCalls[0].calledAt >= res.respondedAt);
});

test('F-08: existing and non-existent accounts respond in comparable time', async () => {
  state.adminUser = { _id: 'admin-1', email: 'timing-existing@example.com', name: 'Admin' };
  const existingRes = createResponse();
  const existingStarted = Date.now();
  await authController.forgotPassword(
    { body: { email: 'timing-existing@example.com' } },
    existingRes,
    nextHandler()
  );
  const existingElapsed = Date.now() - existingStarted;

  state.adminUser = null;
  const missingRes = createResponse();
  const missingStarted = Date.now();
  await authController.forgotPassword(
    { body: { email: 'timing-missing@example.com' } },
    missingRes,
    nextHandler()
  );
  const missingElapsed = Date.now() - missingStarted;

  assert.strictEqual(existingRes.statusCode, 200);
  assert.strictEqual(missingRes.statusCode, 200);
  assert.ok(
    existingElapsed >= RESPONSE_FLOOR_MS - 60,
    `existing response returned too fast: ${existingElapsed}ms`
  );
  assert.ok(
    missingElapsed >= RESPONSE_FLOOR_MS - 60,
    `non-existent response returned too fast: ${missingElapsed}ms`
  );
  assert.ok(
    Math.abs(existingElapsed - missingElapsed) <= 200,
    `timing gap too large: ${existingElapsed}ms vs ${missingElapsed}ms`
  );
});

test('F-08: the cooldown response is identical for existing and non-existent accounts', async () => {
  state.adminUser = null;
  const missingFirst = createResponse();
  await authController.forgotPassword(
    { body: { email: 'cooldown-missing@example.com' } },
    missingFirst,
    nextHandler()
  );

  const missingSecond = createResponse();
  await authController.forgotPassword(
    { body: { email: 'cooldown-missing@example.com' } },
    missingSecond,
    nextHandler()
  );

  state.adminUser = { _id: 'admin-1', email: 'cooldown-existing@example.com', name: 'Admin' };
  state.existingReset = { last_sent_at: new Date() };
  const existingSecond = createResponse();
  await authController.forgotPassword(
    { body: { email: 'cooldown-existing@example.com' } },
    existingSecond,
    nextHandler()
  );

  assert.strictEqual(missingSecond.statusCode, 429);
  assert.strictEqual(existingSecond.statusCode, 429);
  assert.strictEqual(missingSecond.body.error.code, 'COOLDOWN_ACTIVE');
  assert.strictEqual(existingSecond.body.error.code, 'COOLDOWN_ACTIVE');
  assert.ok(missingSecond.headers['retry-after']);
  assert.ok(existingSecond.headers['retry-after']);
});

test('F-08: a failed out-of-band send is logged and removes the orphaned reset record', async () => {
  state.adminUser = { _id: 'admin-1', email: 'smtp-failure@example.com', name: 'Admin' };
  state.emailBehaviour = 'reject';

  const res = createResponse();
  await authController.forgotPassword(
    { body: { email: 'smtp-failure@example.com' } },
    res,
    nextHandler()
  );

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.data.message, UNIFORM_MESSAGE);

  await wait(100);

  assert.strictEqual(state.emailCalls.length, 1);
  assert.deepStrictEqual(state.deletedRecords, [{ _id: 'reset-1' }]);
});

test('F-08: OTP hashing, expiry and single-record rules are unchanged', async () => {
  state.adminUser = { _id: 'admin-1', email: 'otp-shape@example.com', name: 'Admin' };

  const res = createResponse();
  await authController.forgotPassword(
    { body: { email: 'otp-shape@example.com' } },
    res,
    nextHandler()
  );

  assert.strictEqual(state.createdRecords.length, 1);
  const record = state.createdRecords[0];

  assert.match(record.otp_hash, /^[0-9a-f]{64}$/);
  assert.strictEqual(record.attempts, 0);
  assert.strictEqual(record.used, false);
  const lifetimeMs = record.otp_expires_at.getTime() - record.last_sent_at.getTime();
  assert.ok(lifetimeMs >= 9 * 60 * 1000 && lifetimeMs <= 10 * 60 * 1000, `lifetime ${lifetimeMs}`);
});

test('F-08: invalid email addresses are still rejected before any lookup', async () => {
  const res = createResponse();
  await authController.forgotPassword({ body: { email: 'not-an-email' } }, res, nextHandler());

  assert.strictEqual(res.statusCode, 422);
  assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  assert.strictEqual(state.emailCalls.length, 0);
});

const test = require('node:test');
const assert = require('node:assert');

// The success path signs a real session token, so JWT_SECRET must exist. These values live only
// in this test process and are never written to an environment file.
process.env.JWT_SECRET = 'test-only-login-secret-0123456789abcdef';
process.env.NODE_ENV = 'test';

const bcrypt = require('bcryptjs');
const AdminUser = require('../src/models/AdminUser');
const authController = require('../src/controllers/authController');

const USER_ID = '507f191e810c19729de860ea';

function makeUser(overrides = {}) {
  return {
    _id: USER_ID,
    name: 'SM Brand Admin',
    email: 'admin@example.com',
    role: 'admin',
    token_version: 2,
    failed_login_attempts: 0,
    lock_until: null,
    comparePassword: async () => false,
    ...overrides
  };
}

function createResponse() {
  const res = {
    statusCode: 200,
    body: null,
    cookies: [],
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
    cookie(name, value, options) {
      res.cookies.push({ name, value, options });
      return res;
    },
    clearCookie() {
      return res;
    },
    set() {
      return res;
    }
  };
  return res;
}

function overrideStatic(target, name, value) {
  const previous = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, writable: true, value });
  return () => {
    if (previous) Object.defineProperty(target, name, previous);
    else delete target[name];
  };
}

/**
 * Replace the four model/bcrypt calls the login path uses. The controller awaits these statics,
 * so plain promises stand in for Mongoose queries without a database connection.
 */
function installLoginStubs({
  user = null,
  fresh = null,
  compareResult = false,
  updated = null,
  findError = null
} = {}) {
  const calls = { findOne: [], findOneAndUpdate: [], findByIdAndUpdate: [], compare: [] };
  const restores = [];

  restores.push(
    overrideStatic(AdminUser, 'findOne', (query) => {
      calls.findOne.push(query);
      // The controller chains `.select('+password_hash')`, so the stub must be chainable.
      return {
        select: () => (findError ? Promise.reject(findError) : Promise.resolve(user))
      };
    })
  );

  restores.push(
    overrideStatic(AdminUser, 'findOneAndUpdate', (filter, update, options) => {
      calls.findOneAndUpdate.push({ filter, update, options });
      return Promise.resolve(updated);
    })
  );

  restores.push(
    overrideStatic(AdminUser, 'findByIdAndUpdate', (id, update, options) => {
      calls.findByIdAndUpdate.push({ id, update, options });
      return Promise.resolve(fresh || makeUser(update.$set));
    })
  );

  restores.push(
    overrideStatic(bcrypt, 'compare', async (plain, hash) => {
      calls.compare.push({ plain, hash });
      return compareResult;
    })
  );

  return {
    calls,
    restore() {
      for (const restore of restores.reverse()) restore();
    }
  };
}

async function attemptLogin(body, stubs) {
  const res = createResponse();
  let nextError = null;

  try {
    await authController.login({ body }, res, (error) => {
      nextError = error;
    });
  } finally {
    stubs.restore();
  }

  return { res, nextError };
}

const GENERIC_FAILURE = {
  success: false,
  error: {
    code: 'UNAUTHORIZED',
    message: 'Invalid email or password.'
  }
};

// --- F-04: generic responses ---------------------------------------------------------------

test('F-04: a locked account returns the same generic 401 as a wrong password', async () => {
  const locked = await attemptLogin(
    { email: 'admin@example.com', password: 'wrong-password' },
    installLoginStubs({
      user: makeUser({ lock_until: new Date(Date.now() + 15 * 60 * 1000), failed_login_attempts: 5 })
    })
  );

  const wrong = await attemptLogin(
    { email: 'admin@example.com', password: 'wrong-password' },
    installLoginStubs({ user: makeUser(), updated: { failed_login_attempts: 1 } })
  );

  assert.strictEqual(locked.res.statusCode, 401);
  assert.deepStrictEqual(locked.res.body, GENERIC_FAILURE);
  assert.deepStrictEqual(locked.res.body, wrong.res.body);
  assert.strictEqual(locked.res.statusCode, wrong.res.statusCode);
});

test('F-04: locked-account responses never carry a lock code or lock wording', async () => {
  const { res } = await attemptLogin(
    { email: 'admin@example.com', password: 'wrong-password' },
    installLoginStubs({ user: makeUser({ lock_until: new Date(Date.now() + 60 * 1000) }) })
  );

  const serialized = JSON.stringify(res.body).toLowerCase();
  assert.strictEqual(res.statusCode, 401);
  assert.ok(!serialized.includes('locked'));
  assert.ok(!serialized.includes('account_locked'));
});

test('F-04: attempts made during a lock are not written back, so the lock is not extended', async () => {
  const stubs = installLoginStubs({
    user: makeUser({ lock_until: new Date(Date.now() + 60 * 1000), failed_login_attempts: 5 })
  });

  await attemptLogin({ email: 'admin@example.com', password: 'wrong-password' }, stubs);

  assert.strictEqual(stubs.calls.findOneAndUpdate.length, 0);
  assert.strictEqual(stubs.calls.findByIdAndUpdate.length, 0);
});

test('F-04: a locked account still costs one password comparison (timing parity)', async () => {
  const stubs = installLoginStubs({
    user: makeUser({ lock_until: new Date(Date.now() + 60 * 1000) })
  });

  await attemptLogin({ email: 'admin@example.com', password: 'wrong-password' }, stubs);

  assert.strictEqual(stubs.calls.compare.length, 1);
});

test('F-04: reaching the attempt threshold returns a generic 401, not a lock notice', async () => {
  const stubs = installLoginStubs({
    user: makeUser(),
    updated: { failed_login_attempts: 5 }
  });

  const { res } = await attemptLogin(
    { email: 'admin@example.com', password: 'wrong-password' },
    stubs
  );

  assert.strictEqual(stubs.calls.findOneAndUpdate.length, 1);
  assert.strictEqual(res.statusCode, 401);
  assert.deepStrictEqual(res.body, GENERIC_FAILURE);
});

test('F-04: an unknown email and a wrong password are indistinguishable', async () => {
  const unknown = await attemptLogin(
    { email: 'nobody@example.com', password: 'wrong-password' },
    installLoginStubs({ user: null })
  );

  const wrong = await attemptLogin(
    { email: 'admin@example.com', password: 'wrong-password' },
    installLoginStubs({ user: makeUser(), updated: { failed_login_attempts: 1 } })
  );

  assert.strictEqual(unknown.res.statusCode, 401);
  assert.deepStrictEqual(unknown.res.body, wrong.res.body);
});

test('F-04: an unknown email still pays for a password comparison', async () => {
  const stubs = installLoginStubs({ user: null });

  await attemptLogin({ email: 'nobody@example.com', password: 'wrong-password' }, stubs);

  assert.strictEqual(stubs.calls.compare.length, 1);
});

// --- F-04: correct behaviour on success and on bad input ------------------------------------

test('F-04: a correct password resets the counters, signs a session and sets the cookie', async () => {
  const stubs = installLoginStubs({
    user: makeUser({ comparePassword: async () => true }),
    fresh: makeUser({ token_version: 2 })
  });

  const { res, nextError } = await attemptLogin(
    { email: '  Admin@Example.com ', password: 'Correct#Pass123' },
    stubs
  );

  assert.strictEqual(nextError, null);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.data.user.email, 'admin@example.com');

  assert.deepStrictEqual(stubs.calls.findOne[0], { email: 'admin@example.com' });

  const reset = stubs.calls.findByIdAndUpdate[0].update.$set;
  assert.strictEqual(reset.failed_login_attempts, 0);
  assert.strictEqual(reset.lock_until, null);
  assert.ok(reset.last_login instanceof Date);

  assert.strictEqual(res.cookies.length, 1);
  assert.strictEqual(res.cookies[0].name, 'token');
  assert.strictEqual(res.cookies[0].options.httpOnly, true);
  assert.ok(res.cookies[0].options.maxAge > 0);
});

test('F-04: an expired lock does not block the correct password', async () => {
  const { res } = await attemptLogin(
    { email: 'admin@example.com', password: 'Correct#Pass123' },
    installLoginStubs({
      user: makeUser({
        comparePassword: async () => true,
        lock_until: new Date(Date.now() - 1000),
        failed_login_attempts: 5
      })
    })
  );

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
});

test('F-04: missing credentials return 400 without a database lookup', async () => {
  const stubs = installLoginStubs({ user: null });
  const { res } = await attemptLogin({ email: '', password: '' }, stubs);

  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(res.body.error.code, 'BAD_REQUEST');
  assert.strictEqual(stubs.calls.findOne.length, 0);
  assert.strictEqual(stubs.calls.compare.length, 0);
});

test('F-04: a database failure reaches the error handler, not a 401', async () => {
  const failure = new Error('db unavailable');
  const { res, nextError } = await attemptLogin(
    { email: 'admin@example.com', password: 'wrong-password' },
    installLoginStubs({ findError: failure })
  );

  assert.strictEqual(nextError, failure);
  assert.strictEqual(res.body, null);
  assert.strictEqual(res.statusCode, 200);
});

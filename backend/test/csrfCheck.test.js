const test = require('node:test');
const assert = require('node:assert');

const csrfCheck = require('../src/middleware/csrfCheck');

const ALLOWED_ORIGIN = 'https://admin.example.com';

function createResponse() {
  const res = {
    statusCode: 200,
    body: null,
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
      return res;
    }
  };
  return res;
}

function run({
  method = 'POST',
  host = 'admin.example.com',
  origin,
  referer,
  env = 'production',
  frontend = ALLOWED_ORIGIN
} = {}) {
  const previousEnv = process.env.NODE_ENV;
  const previousFrontend = process.env.FRONTEND_URL;

  process.env.NODE_ENV = env;
  if (frontend === null) {
    delete process.env.FRONTEND_URL;
  } else {
    process.env.FRONTEND_URL = frontend;
  }

  const headers = { host };
  if (origin !== undefined) headers.origin = origin;
  if (referer !== undefined) headers.referer = referer;

  let nextCalled = false;
  const res = createResponse();
  csrfCheck({ method, headers }, res, () => {
    nextCalled = true;
  });

  if (previousEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousEnv;

  if (previousFrontend === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = previousFrontend;

  return { nextCalled, res };
}

test('F-07: same-host Origin is accepted', () => {
  const { nextCalled } = run({ origin: 'https://admin.example.com' });
  assert.strictEqual(nextCalled, true);
});

test('F-07: Origin is normalized before comparison (case-insensitive host)', () => {
  const { nextCalled } = run({ origin: 'https://ADMIN.Example.COM' });
  assert.strictEqual(nextCalled, true);
});

test('F-07: exact FRONTEND_URL origin is accepted for a separately hosted admin UI', () => {
  const { nextCalled } = run({ host: 'api.example.com', origin: ALLOWED_ORIGIN });
  assert.strictEqual(nextCalled, true);
});

test('F-07: Referer with a path on an allowed origin is accepted', () => {
  const { nextCalled } = run({
    host: 'api.example.com',
    referer: 'https://admin.example.com/admin/index.html'
  });
  assert.strictEqual(nextCalled, true);
});

test('F-07: prefixed attack host in Referer is rejected (no startsWith matching)', () => {
  const { nextCalled, res } = run({
    host: 'api.example.com',
    referer: 'https://admin.example.com.attacker.net/x'
  });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});

test('F-07: prefixed attack host in Origin is rejected', () => {
  const { nextCalled, res } = run({
    host: 'api.example.com',
    origin: 'https://admin.example.com.attacker.net'
  });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});

test('F-07: scheme mismatch is rejected', () => {
  const { nextCalled, res } = run({ host: 'api.example.com', origin: 'http://admin.example.com' });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});

test('F-07: malformed Origin fails closed', () => {
  const { nextCalled, res } = run({ host: 'api.example.com', origin: 'not a url' });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});

test('F-07: malformed Referer fails closed', () => {
  const { nextCalled, res } = run({ host: 'api.example.com', referer: '://broken' });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});

test('F-07: missing Origin and Referer are rejected in production', () => {
  const { nextCalled, res } = run({ host: 'api.example.com', env: 'production' });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});

test('F-07: missing Origin and Referer remain allowed in development tooling flows', () => {
  const { nextCalled } = run({ host: 'api.example.com', env: 'development' });
  assert.strictEqual(nextCalled, true);
});

test('F-07: a trailing slash in FRONTEND_URL is normalized', () => {
  const { nextCalled } = run({
    host: 'api.example.com',
    origin: ALLOWED_ORIGIN,
    frontend: 'https://admin.example.com/'
  });
  assert.strictEqual(nextCalled, true);
});

test('F-07: safe methods bypass the origin check', () => {
  const { nextCalled } = run({ method: 'GET', origin: 'https://evil.example.net' });
  assert.strictEqual(nextCalled, true);
});

test('F-07: unset FRONTEND_URL still allows same-host requests only', () => {
  const sameHost = run({ origin: 'https://admin.example.com', frontend: null });
  assert.strictEqual(sameHost.nextCalled, true);

  const foreign = run({
    host: 'api.example.com',
    origin: ALLOWED_ORIGIN,
    frontend: null
  });
  assert.strictEqual(foreign.nextCalled, false);
  assert.strictEqual(foreign.res.statusCode, 403);
});

test('F-07: blocked response keeps the existing FORBIDDEN contract', () => {
  const { res } = run({ host: 'api.example.com', origin: 'https://evil.example.net' });
  assert.strictEqual(res.body.success, false);
  assert.strictEqual(res.body.error.code, 'FORBIDDEN');
});

const test = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');

const {
  signSessionToken,
  verifySessionToken,
  JWT_ISSUER,
  JWT_AUDIENCE
} = require('../src/utils/sessionToken');

const TEST_SECRET = 'session-token-test-secret-0123456789';
const ISSUER_OPTIONS = { algorithm: 'HS256', issuer: JWT_ISSUER, audience: JWT_AUDIENCE };

test.beforeEach(() => {
  process.env.JWT_SECRET = TEST_SECRET;
});

test.afterEach(() => {
  process.env.JWT_SECRET = TEST_SECRET;
});

test('F-09: a token minted by signSessionToken verifies and carries issuer/audience/expiry', () => {
  const token = signSessionToken({ id: 'admin-1', role: 'admin', tv: 3 }, '1h');
  const decoded = verifySessionToken(token);

  assert.strictEqual(decoded.id, 'admin-1');
  assert.strictEqual(decoded.tv, 3);
  assert.strictEqual(decoded.iss, JWT_ISSUER);
  assert.strictEqual(decoded.aud, JWT_AUDIENCE);
  assert.strictEqual(decoded.exp - decoded.iat, 3600);
});

test('F-09: a token signed with a different HMAC algorithm is rejected', () => {
  const token = jwt.sign({ id: 'admin-1' }, TEST_SECRET, {
    algorithm: 'HS384',
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: '1h'
  });

  assert.throws(() => verifySessionToken(token));
});

test('F-09: an unsigned (alg: none) token is rejected', () => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'none', typ: 'JWT' });
  const payload = encode({ id: 'admin-1', exp: Math.floor(Date.now() / 1000) + 3600 });

  assert.throws(() => verifySessionToken(`${header}.${payload}.`));
});

test('F-09: a token signed with the wrong secret is rejected', () => {
  const token = jwt.sign({ id: 'admin-1' }, 'a-different-secret-value-000000000000', {
    ...ISSUER_OPTIONS,
    expiresIn: '1h'
  });

  assert.throws(() => verifySessionToken(token));
});

test('F-09: a token from a foreign issuer is rejected', () => {
  const token = jwt.sign({ id: 'admin-1' }, TEST_SECRET, {
    algorithm: 'HS256',
    issuer: 'another-service',
    audience: JWT_AUDIENCE,
    expiresIn: '1h'
  });

  assert.throws(() => verifySessionToken(token));
});

test('F-09: a token for a foreign audience is rejected', () => {
  const token = jwt.sign({ id: 'admin-1' }, TEST_SECRET, {
    algorithm: 'HS256',
    issuer: JWT_ISSUER,
    audience: 'another-audience',
    expiresIn: '1h'
  });

  assert.throws(() => verifySessionToken(token));
});

test('F-09: a token without an expiry claim is rejected', () => {
  const token = jwt.sign({ id: 'admin-1' }, TEST_SECRET, ISSUER_OPTIONS);

  assert.throws(() => verifySessionToken(token), /expiry claim/);
});

test('F-09: a token without an administrator identifier is rejected', () => {
  const token = jwt.sign({ sub: 'admin-1' }, TEST_SECRET, {
    ...ISSUER_OPTIONS,
    expiresIn: '1h'
  });

  assert.throws(() => verifySessionToken(token), /administrator identifier/);
});

test('F-09: an expired token is rejected even when signed correctly', () => {
  const token = jwt.sign({ id: 'admin-1' }, TEST_SECRET, {
    ...ISSUER_OPTIONS,
    expiresIn: '-10s'
  });

  assert.throws(() => verifySessionToken(token), /expired/i);
});

test('F-09: garbage and empty tokens are rejected', () => {
  assert.throws(() => verifySessionToken('not-a-jwt'));
  assert.throws(() => verifySessionToken(''));
});

test('F-09: a missing JWT_SECRET throws instead of using a fallback secret', () => {
  delete process.env.JWT_SECRET;

  assert.throws(() => signSessionToken({ id: 'admin-1' }, '1h'), /JWT_SECRET is required/);
  assert.throws(() => verifySessionToken('any.token.here'), /JWT_SECRET is required/);
});

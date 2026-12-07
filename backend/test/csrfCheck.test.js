const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');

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

/**
 * `protocol` mirrors Express's `req.protocol` — the scheme the request itself arrived on.
 * In production this honours `trust proxy` and therefore X-Forwarded-Proto.
 */
function run({
  method = 'POST',
  host = 'admin.example.com',
  protocol = 'https',
  origin,
  referer,
  env = 'production',
  frontend = ALLOWED_ORIGIN
} = {}) {
  const previousEnv = process.env.NODE_ENV;
  const previousFrontend = process.env.FRONTEND_URL;

  // `env: undefined` deletes the variable rather than storing the string "undefined".
  if (env === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = env;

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
  csrfCheck({ method, headers, protocol }, res, () => {
    nextCalled = true;
  });

  if (previousEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousEnv;

  if (previousFrontend === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = previousFrontend;

  return { nextCalled, res };
}

function assertBlocked(result) {
  assert.strictEqual(result.nextCalled, false);
  assert.strictEqual(result.res.statusCode, 403);
  assert.strictEqual(result.res.body.error.code, 'FORBIDDEN');
}

// --- 1-6: exact same-origin comparison (scheme + hostname + port) -----------------------------

test('M-1: same HTTPS origin is accepted', () => {
  const { nextCalled } = run({ protocol: 'https', origin: 'https://admin.example.com' });
  assert.strictEqual(nextCalled, true);
});

test('M-1: same HTTP origin is accepted only when the request itself is HTTP', () => {
  const overHttp = run({ protocol: 'http', origin: 'http://admin.example.com', frontend: null });
  assert.strictEqual(overHttp.nextCalled, true);

  const overHttps = run({ protocol: 'https', origin: 'http://admin.example.com', frontend: null });
  assertBlocked(overHttps);
});

test('M-1: an HTTP origin is rejected against an HTTPS request', () => {
  assertBlocked(
    run({ protocol: 'https', origin: 'http://admin.example.com', frontend: null })
  );
});

test('M-1: an HTTPS origin is rejected against an HTTP request', () => {
  assertBlocked(
    run({ protocol: 'http', origin: 'https://admin.example.com', frontend: null })
  );
});

test('M-1: a different port is rejected while the default port is normalized', () => {
  assertBlocked(
    run({
      protocol: 'https',
      origin: 'https://admin.example.com:8443',
      frontend: null
    })
  );

  const defaultPort = run({
    protocol: 'https',
    host: 'admin.example.com:443',
    origin: 'https://admin.example.com',
    frontend: null
  });
  assert.strictEqual(defaultPort.nextCalled, true);
});

test('M-1: a different host is rejected', () => {
  assertBlocked(
    run({ protocol: 'https', origin: 'https://api.example.com', frontend: null })
  );
});

// --- 7: configured FRONTEND_URL remains an exact-origin allowance ------------------------------

test('M-1: the configured FRONTEND_URL is accepted exactly', () => {
  const separated = run({
    host: 'api.example.com',
    protocol: 'https',
    origin: ALLOWED_ORIGIN
  });
  assert.strictEqual(separated.nextCalled, true);

  const withPath = run({
    host: 'api.example.com',
    protocol: 'https',
    referer: 'https://admin.example.com/admin/index.html'
  });
  assert.strictEqual(withPath.nextCalled, true);
});

test('M-1: FRONTEND_URL matching ignores neither scheme nor host prefix', () => {
  // Same host as FRONTEND_URL but the other scheme must not match the configured origin.
  assertBlocked(
    run({
      host: 'api.example.com',
      protocol: 'http',
      origin: 'http://admin.example.com',
      frontend: 'https://admin.example.com'
    })
  );

  // Prefix attack against the configured origin.
  assertBlocked(
    run({
      host: 'api.example.com',
      protocol: 'https',
      origin: 'https://admin.example.com.attacker.net'
    })
  );

  const trailingSlash = run({
    host: 'api.example.com',
    protocol: 'https',
    origin: ALLOWED_ORIGIN,
    frontend: 'https://admin.example.com/'
  });
  assert.strictEqual(trailingSlash.nextCalled, true);
});

// --- 8-9: no fail-open bypass for missing headers ---------------------------------------------

test('M-2: missing Origin and Referer are rejected in development', () => {
  assertBlocked(
    run({ host: 'api.example.com', protocol: 'https', env: 'development' })
  );
});

test('M-2: missing Origin and Referer are rejected in production', () => {
  assertBlocked(
    run({ host: 'api.example.com', protocol: 'https', env: 'production' })
  );
});

test('M-2: missing Origin and Referer are rejected with FRONTEND_URL unset', () => {
  assertBlocked(
    run({ host: 'api.example.com', protocol: 'https', frontend: null, env: 'development' })
  );
});

test('M-2: an unset NODE_ENV does not create a bypass either', () => {
  assertBlocked(run({ host: 'api.example.com', protocol: 'https', env: undefined }));
});

// --- 10: malformed and unsupported-scheme headers fail closed ---------------------------------

test('M-1: malformed Origin and Referer values fail closed', () => {
  assertBlocked(run({ protocol: 'https', origin: 'not a url', frontend: null }));
  assertBlocked(run({ protocol: 'https', referer: '://broken', frontend: null }));
  assertBlocked(run({ protocol: 'https', origin: '', frontend: null }));
});

test('M-1: unsupported Origin schemes fail closed', () => {
  for (const origin of [
    'ftp://admin.example.com',
    'file://admin.example.com',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'null'
  ]) {
    assertBlocked(run({ protocol: 'https', origin, frontend: null }));
  }
});

test('M-1: a request origin that cannot be established fails closed', () => {
  assertBlocked(
    csrfCheckOriginOnly({ protocol: 'https', headers: {}, origin: 'https://admin.example.com' })
  );
  assertBlocked(
    csrfCheckOriginOnly({ protocol: 'ftp', headers: { host: 'admin.example.com' }, origin: 'ftp://admin.example.com' })
  );
});

function csrfCheckOriginOnly({ protocol, headers, origin }) {
  const res = createResponse();
  let nextCalled = false;

  const previousFrontend = process.env.FRONTEND_URL;
  delete process.env.FRONTEND_URL;

  csrfCheck(
    { method: 'POST', protocol, headers: { ...headers, origin } },
    res,
    () => {
      nextCalled = true;
    }
  );

  if (previousFrontend === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = previousFrontend;

  return { nextCalled, res };
}

// --- preserved Batch 2 / F-07 behavior ---------------------------------------------------------

test('F-07: Origin host casing is normalized before comparison', () => {
  const { nextCalled } = run({ protocol: 'https', origin: 'https://ADMIN.Example.COM' });
  assert.strictEqual(nextCalled, true);
});

test('F-07: a prefixed attack host in Referer is rejected', () => {
  assertBlocked(
    run({
      host: 'api.example.com',
      protocol: 'https',
      referer: 'https://admin.example.com.attacker.net/x'
    })
  );
});

test('F-07: safe methods bypass the origin check', () => {
  const { nextCalled } = run({ method: 'GET', origin: 'https://evil.example.net' });
  assert.strictEqual(nextCalled, true);
});

test('F-07: unset FRONTEND_URL still allows same-origin requests only', () => {
  const sameOrigin = run({
    protocol: 'https',
    origin: 'https://admin.example.com',
    frontend: null
  });
  assert.strictEqual(sameOrigin.nextCalled, true);

  assertBlocked(
    run({ host: 'api.example.com', protocol: 'https', origin: ALLOWED_ORIGIN, frontend: null })
  );
});

test('F-07: blocked response keeps the existing FORBIDDEN contract', () => {
  const { res } = run({
    host: 'api.example.com',
    protocol: 'https',
    origin: 'https://evil.example.net'
  });
  assert.strictEqual(res.body.success, false);
  assert.strictEqual(res.body.error.code, 'FORBIDDEN');
  assert.strictEqual(
    res.body.error.message,
    'Cross-origin state-changing request blocked by CSRF policy.'
  );
});

// --- Origin precedence ------------------------------------------------------------------------
// Origin is authoritative when present: a Referer can never rescue a bad Origin, and a bad
// Referer can never invalidate a good Origin.

test('Origin precedence: a malicious Origin is rejected even with a trusted Referer', () => {
  assertBlocked(
    run({
      protocol: 'https',
      origin: 'https://evil.example',
      referer: 'https://admin.example.com/admin/index.html',
      frontend: null
    })
  );
});

test('Origin precedence: a trusted Origin is accepted even with a malicious Referer', () => {
  const { nextCalled } = run({
    protocol: 'https',
    origin: 'https://admin.example.com',
    referer: 'https://evil.example/x',
    frontend: null
  });
  assert.strictEqual(nextCalled, true);
});

test('Origin precedence: Referer alone is still enough when no Origin is sent', () => {
  const { nextCalled } = run({
    protocol: 'https',
    referer: 'https://admin.example.com/admin/index.html',
    frontend: null
  });
  assert.strictEqual(nextCalled, true);
});

test('Origin precedence: a malformed Origin is rejected without falling back to Referer', () => {
  assertBlocked(
    run({
      protocol: 'https',
      origin: 'not a url',
      referer: 'https://admin.example.com/admin/index.html',
      frontend: null
    })
  );
});

test('Origin precedence: an unsupported Origin scheme is rejected without falling back', () => {
  assertBlocked(
    run({
      protocol: 'https',
      origin: 'ftp://admin.example.com',
      referer: 'https://admin.example.com/admin/index.html',
      frontend: null
    })
  );
});

// --- FRONTEND_URL trust boundary ---------------------------------------------------------------

test('FRONTEND_URL: only the origin of a configured value is trusted, not its path', () => {
  const allowed = run({
    host: 'api.example.com',
    protocol: 'https',
    origin: 'https://admin.example.com',
    frontend: 'https://admin.example.com/admin/index.html'
  });
  assert.strictEqual(allowed.nextCalled, true);

  assertBlocked(
    run({
      host: 'api.example.com',
      protocol: 'https',
      origin: 'https://admin.example.com:8443',
      frontend: 'https://admin.example.com/admin/index.html'
    })
  );
});

test('FRONTEND_URL: a malformed value disables the allowance but leaves same-origin working', () => {
  assertBlocked(
    run({
      host: 'api.example.com',
      protocol: 'https',
      origin: 'https://admin.example.com',
      frontend: 'not a url'
    })
  );

  const sameOrigin = run({
    host: 'admin.example.com',
    protocol: 'https',
    origin: 'https://admin.example.com',
    frontend: 'not a url'
  });
  assert.strictEqual(sameOrigin.nextCalled, true);
});

// --- Host / subdomain boundaries ----------------------------------------------------------------

test('Origin precedence: a trusted Origin is rejected when the request Host differs', () => {
  assertBlocked(
    run({
      host: 'attacker.example',
      protocol: 'https',
      origin: 'https://admin.example.com',
      frontend: null
    })
  );
});

test('Origin precedence: a subdomain of the trusted host is not trusted', () => {
  // Against the request origin.
  assertBlocked(
    run({
      protocol: 'https',
      origin: 'https://evil.admin.example.com',
      frontend: null
    })
  );

  // Against the configured FRONTEND_URL origin.
  assertBlocked(
    run({
      host: 'api.example.com',
      protocol: 'https',
      origin: 'https://evil.admin.example.com',
      frontend: ALLOWED_ORIGIN
    })
  );

  // The exact trusted origin still passes, so the rejection is not an accident of the setup.
  const trusted = run({ protocol: 'https', origin: ALLOWED_ORIGIN, frontend: null });
  assert.strictEqual(trusted.nextCalled, true);
});

// --- Real Express pipeline: proxy scheme and duplicate headers --------------------------------
// These run the middleware inside an actual Express app with `trust proxy` set exactly as
// server.js sets it, so `req.protocol` resolution is exercised rather than mocked.

function withGuardApp(runAgainst) {
  const app = express();
  app.set('trust proxy', 1);
  app.post('/guard', csrfCheck, (req, res) => res.json({ ok: true, protocol: req.protocol }));

  const server = app.listen(0, '127.0.0.1');

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', async () => {
      try {
        await runAgainst(server.address().port);
        resolve();
      } catch (error) {
        reject(error);
      } finally {
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
        await new Promise((done) => server.close(done));
      }
    });
  });
}

function rawPost(port, headers) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      // `agent: false` keeps the connection from being pooled, so server.close() cannot hang.
      { host: '127.0.0.1', port, path: '/guard', method: 'POST', headers, agent: false },
      (response) => {
        let body = '';
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      }
    );
    request.on('error', reject);
    request.end();
  });
}

async function withoutFrontendUrl(callback) {
  const previous = process.env.FRONTEND_URL;
  delete process.env.FRONTEND_URL;
  try {
    await callback();
  } finally {
    if (previous === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = previous;
  }
}

test('X-Forwarded-Proto: trust proxy 1 decides which scheme an Origin must claim', async () => {
  await withoutFrontendUrl(async () => {
    await withGuardApp(async (port) => {
      const host = `127.0.0.1:${port}`;

      const behindTls = await rawPost(port, {
        Host: host,
        Origin: `https://${host}`,
        'X-Forwarded-Proto': 'https'
      });
      assert.strictEqual(behindTls.status, 200);
      assert.strictEqual(JSON.parse(behindTls.body).protocol, 'https');

      // Same header, other scheme: rejected.
      const httpOriginBehindTls = await rawPost(port, {
        Host: host,
        Origin: `http://${host}`,
        'X-Forwarded-Proto': 'https'
      });
      assert.strictEqual(httpOriginBehindTls.status, 403);

      // No proxy header: the request really is HTTP, so https must not match...
      const httpsOnPlainHttp = await rawPost(port, { Host: host, Origin: `https://${host}` });
      assert.strictEqual(httpsOnPlainHttp.status, 403);

      // ...while the http origin does.
      const httpOnPlainHttp = await rawPost(port, { Host: host, Origin: `http://${host}` });
      assert.strictEqual(httpOnPlainHttp.status, 200);
    });
  });
});

test('Origin precedence: duplicate Origin headers are rejected', async () => {
  await withoutFrontendUrl(async () => {
    await withGuardApp(async (port) => {
      const host = `127.0.0.1:${port}`;

      // Two Origin headers: Node joins them into one comma-separated value, which is not a
      // parsable URL. The trusted half must not rescue the untrusted half.
      const duplicate = await rawPost(port, {
        Host: host,
        Origin: ['https://evil.example', `http://${host}`]
      });
      assert.strictEqual(duplicate.status, 403);

      // The same value as a single comma-joined string.
      const joined = await rawPost(port, {
        Host: host,
        Origin: `https://evil.example, http://${host}`
      });
      assert.strictEqual(joined.status, 403);
    });
  });
});

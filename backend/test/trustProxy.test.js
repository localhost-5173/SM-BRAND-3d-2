const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');

const {
  parseTrustProxy,
  describeTrustProxy,
  DEFAULT_TRUST_PROXY
} = require('../src/utils/trustProxy');

// --- parsing -----------------------------------------------------------------------------------

test('F-03: unset or empty TRUST_PROXY keeps the previous one-hop default', () => {
  assert.strictEqual(parseTrustProxy(undefined), 1);
  assert.strictEqual(parseTrustProxy(null), 1);
  assert.strictEqual(parseTrustProxy(''), 1);
  assert.strictEqual(parseTrustProxy('   '), 1);
  assert.strictEqual(DEFAULT_TRUST_PROXY, 1);
});

test('F-03: false-like values disable forwarding-header trust', () => {
  for (const value of ['false', 'FALSE', 'off', 'no', '0', ' false ']) {
    assert.strictEqual(parseTrustProxy(value), false, `value: ${value}`);
  }
});

test('F-03: hop counts are parsed as numbers', () => {
  assert.strictEqual(parseTrustProxy('1'), 1);
  assert.strictEqual(parseTrustProxy('2'), 2);
  assert.strictEqual(parseTrustProxy(' 3 '), 3);
});

test('F-03: named ranges and IP/subnet lists are accepted', () => {
  assert.deepStrictEqual(parseTrustProxy('loopback'), ['loopback']);
  assert.deepStrictEqual(parseTrustProxy('127.0.0.1'), ['127.0.0.1']);
  assert.deepStrictEqual(parseTrustProxy('::1'), ['::1']);
  assert.deepStrictEqual(parseTrustProxy('10.0.0.0/8'), ['10.0.0.0/8']);
  assert.deepStrictEqual(parseTrustProxy('2001:db8::/32'), ['2001:db8::/32']);
  assert.deepStrictEqual(parseTrustProxy('127.0.0.1, 10.0.0.0/8'), [
    '127.0.0.1',
    '10.0.0.0/8'
  ]);
});

test('F-03: invalid settings fail at boot instead of silently changing trust', () => {
  for (const value of ['abc', '10.0.0.0/64', '::1/129', '1.5', ',', '10.0.0.0/x']) {
    assert.throws(() => parseTrustProxy(value), /TRUST_PROXY/, `value: ${value}`);
  }
});

test('F-03: TRUST_PROXY=true is rejected (it trusts every hop)', () => {
  for (const value of ['true', 'on', 'yes']) {
    assert.throws(() => parseTrustProxy(value), /trusts every hop/);
  }
});

test('F-03: the boot log describes the effective setting', () => {
  assert.match(describeTrustProxy(false), /disabled/);
  assert.match(describeTrustProxy(1), /1 hop/);
  assert.match(describeTrustProxy(2), /2 hop/);
  assert.match(describeTrustProxy(['127.0.0.1', '10.0.0.0/8']), /127\.0\.0\.1/);
});

test('F-03: hop counts above 10 are rejected', () => {
  assert.throws(() => parseTrustProxy('11'), /hop count/);
  assert.throws(() => parseTrustProxy('999'), /hop count/);
  assert.throws(() => parseTrustProxy('1000000'), /hop count/);
});

test('F-03: hop counts 1 to 10 and the 0 alias stay supported', () => {
  for (let hops = 1; hops <= 10; hops += 1) {
    assert.strictEqual(parseTrustProxy(String(hops)), hops);
  }
  assert.strictEqual(parseTrustProxy('0'), false);
});

test('F-03: a /0 CIDR range is rejected with a clear error', () => {
  assert.throws(() => parseTrustProxy('0.0.0.0/0'), /\/0 prefix/);
  assert.throws(() => parseTrustProxy('10.0.0.0/0'), /\/0 prefix/);
  assert.throws(() => parseTrustProxy('::/0'), /\/0 prefix/);
});

test('F-03: valid IPs, CIDRs, ranges and false are still accepted', () => {
  assert.strictEqual(parseTrustProxy('false'), false);
  assert.strictEqual(parseTrustProxy('1'), 1);
  assert.strictEqual(parseTrustProxy('10'), 10);
  assert.deepStrictEqual(parseTrustProxy('127.0.0.1'), ['127.0.0.1']);
  assert.deepStrictEqual(parseTrustProxy('10.0.0.0/8'), ['10.0.0.0/8']);
  assert.deepStrictEqual(parseTrustProxy('::1'), ['::1']);
  assert.deepStrictEqual(parseTrustProxy('2001:db8::/32'), ['2001:db8::/32']);
  assert.deepStrictEqual(parseTrustProxy('loopback'), ['loopback']);
});

// --- real Express probes -----------------------------------------------------------------------
// These run Express itself, so the results come from Express/proxy-addr behaviour, not a mock.
// They record the risk that made this setting configurable: with one trusted hop and a proxy
// that appends to X-Forwarded-For, the caller chooses req.ip (the key of every rate limiter).

function probeIp(trustProxy, headers) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.get('/ip', (req, res) => res.json({ ip: req.ip }));

  const server = app.listen(0, '127.0.0.1');

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', () => {
      const { port } = server.address();
      const request = http.request(
        { host: '127.0.0.1', port, path: '/ip', method: 'GET', headers, agent: false },
        (response) => {
          let body = '';
          response.on('data', (chunk) => {
            body += chunk;
          });
          response.on('end', () => {
            if (typeof server.closeAllConnections === 'function') {
              server.closeAllConnections();
            }
            server.close(() => {
              try {
                resolve(JSON.parse(body).ip);
              } catch (error) {
                reject(error);
              }
            });
          });
        }
      );
      request.on('error', (error) => {
        server.close(() => reject(error));
      });
      request.end();
    });
  });
}

test('F-03 probe: one trusted hop lets a caller-supplied X-Forwarded-For become req.ip', async () => {
  const ip = await probeIp(parseTrustProxy('1'), { 'X-Forwarded-For': '203.0.113.9' });
  assert.strictEqual(ip, '203.0.113.9');
});

test('F-03 probe: TRUST_PROXY=false ignores X-Forwarded-For and keeps the peer address', async () => {
  const ip = await probeIp(parseTrustProxy('false'), { 'X-Forwarded-For': '203.0.113.9' });
  assert.match(ip, /127\.0\.0\.1$/);
});

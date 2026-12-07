const test = require('node:test');
const assert = require('node:assert');

const { BoundedExpiryMap } = require('../src/utils/boundedExpiryMap');

test('F-16: expired entries are dropped and active ones are preserved', () => {
  const store = new BoundedExpiryMap({ maxEntries: 10, ttlMs: 60000 });
  const now = Date.now();

  store.set('expired@example.com', now - 61000);
  store.set('active@example.com', now - 1000);

  assert.strictEqual(store.get('expired@example.com'), undefined);
  assert.strictEqual(store.get('active@example.com'), now - 1000);
  assert.strictEqual(store.size, 1);
});

test('F-16: storage never exceeds maxEntries', () => {
  const store = new BoundedExpiryMap({ maxEntries: 3, ttlMs: 60000 });
  const now = Date.now();

  for (let i = 0; i < 25; i += 1) {
    store.set(`address-${i}@example.com`, now);
    assert.ok(store.size <= 3);
  }

  assert.strictEqual(store.size, 3);
  assert.strictEqual(store.get('address-24@example.com'), now);
  assert.strictEqual(store.get('address-0@example.com'), undefined);
});

test('F-16: rewriting a key refreshes its position so active cooldowns are not dropped first', () => {
  const store = new BoundedExpiryMap({ maxEntries: 3, ttlMs: 60000 });
  const now = Date.now();

  store.set('k0', now);
  store.set('k1', now);
  store.set('k2', now);
  store.set('k0', now + 1);

  store.set('k3', now + 2);

  assert.strictEqual(store.size, 3);
  assert.strictEqual(store.get('k0'), now + 1);
  assert.strictEqual(store.get('k2'), now);
  assert.strictEqual(store.get('k3'), now + 2);
  assert.strictEqual(store.get('k1'), undefined);
});

test('F-16: sweep removes only entries older than the TTL', () => {
  const store = new BoundedExpiryMap({ maxEntries: 100, ttlMs: 60000 });
  const now = Date.now();

  store.set('old@example.com', now - 90000);
  store.set('fresh@example.com', now - 30000);

  store.sweep(now);

  assert.strictEqual(store.size, 1);
  assert.strictEqual(store.get('fresh@example.com'), now - 30000);
});

test('F-16: invalid configuration is rejected', () => {
  assert.throws(() => new BoundedExpiryMap({ maxEntries: 0, ttlMs: 60000 }), /maxEntries/);
  assert.throws(() => new BoundedExpiryMap({ maxEntries: 10, ttlMs: 0 }), /ttlMs/);
  assert.throws(() => new BoundedExpiryMap({ maxEntries: 10 }), /ttlMs/);
});

/**
 * SM BRAND — Bounded, TTL-scoped in-memory map (F-16).
 *
 * Used by the password-recovery flow to remember recent requests for e-mail addresses
 * that do not belong to an administrator, so the "cooldown active" response cannot be
 * used to tell existing accounts apart from non-existing ones (F-08).
 *
 * Storage is deliberately bounded: expired entries are dropped on access, and the oldest
 * entries are evicted once `maxEntries` is reached, so a stream of distinct addresses
 * cannot grow the process heap without limit.
 *
 * Limitations inherent to in-memory storage:
 * - Every Node process owns a separate map, so a cooldown is not shared across processes
 *   or machines. Under a multi-instance deployment a client can receive one extra
 *   recovery request per instance during the cooldown window.
 * - The map is lost on restart, so a deploy clears any active cooldown.
 * - This map only equalises responses. Brute-force protection comes from the IP rate
 *   limiters and the per-account login lockout, neither of which uses this store.
 */
class BoundedExpiryMap {
  constructor({ maxEntries = 5000, ttlMs } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new Error('BoundedExpiryMap requires a positive integer maxEntries.');
    }
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new Error('BoundedExpiryMap requires a positive ttlMs.');
    }

    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.entries = new Map();
  }

  get size() {
    return this.entries.size;
  }

  get(key) {
    this.sweep();
    return this.entries.get(key);
  }

  set(key, timestamp = Date.now()) {
    // Re-insert so iteration order always runs oldest entry first.
    this.entries.delete(key);
    this.entries.set(key, timestamp);
    this.sweep(timestamp);
    return this;
  }

  sweep(nowMs = Date.now()) {
    const cutoff = nowMs - this.ttlMs;

    for (const [key, timestamp] of this.entries) {
      // Entries are stored in ascending timestamp order, so the first live entry ends the scan.
      if (timestamp > cutoff) break;
      this.entries.delete(key);
    }

    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      this.entries.delete(oldestKey);
    }

    return this;
  }
}

module.exports = { BoundedExpiryMap };

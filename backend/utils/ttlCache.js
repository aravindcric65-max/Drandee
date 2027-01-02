/**
 * Bounded in-memory TTL LRU cache with centralized invalidation.
 * Used ONLY for public, non-user-specific responses and hot metadata.
 */

const cacheRegistry = new Set();

class TTLCache {
  constructor(options = {}) {
    this.maxEntries = Math.max(1, Number(options.maxEntries) || 200);
    this.defaultTtlMs = Math.max(1000, Number(options.defaultTtlMs) || 45000);
    this.store = new Map();
    cacheRegistry.add(this);
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    const { hasExpiredSignedUrl } = require('./mediaUrl');
    if (entry.expiresAt <= Date.now() || hasExpiredSignedUrl(entry.value)) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh recency for LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs) {
    const ttl = Math.max(1000, Number(ttlMs) || this.defaultTtlMs);
    let expiresAt = Date.now() + ttl;
    const { getEarliestSignedExpiryMs, SIGNED_EXPIRY_SKEW_MS } = require('./mediaUrl');
    const earliestSignedExpiry = getEarliestSignedExpiryMs(value);
    if (earliestSignedExpiry !== null) {
      const safeCeiling = earliestSignedExpiry - SIGNED_EXPIRY_SKEW_MS;
      if (safeCeiling <= Date.now()) {
        // Never cache an expired or imminently expiring signed URL
        this.store.delete(key);
        return value;
      }
      expiresAt = Math.min(expiresAt, safeCeiling);
    }

    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt,
    });
    return value;
  }

  delete(key) {
    return this.store.delete(key);
  }

  deleteByPrefix(prefix) {
    for (const key of this.store.keys()) {
      if (typeof key === 'string' && key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  clear() {
    this.store.clear();
  }

  size() {
    return this.store.size;
  }
}

function clearPublicCaches() {
  for (const cache of cacheRegistry) {
    try {
      cache.clear();
    } catch (_) {
      // Ignore cache clear failure
    }
  }
}

module.exports = {
  TTLCache,
  clearPublicCaches,
};

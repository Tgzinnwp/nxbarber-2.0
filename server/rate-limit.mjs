import { ApiError } from './responses.mjs';

export function tooManyRequests(message, retryAfter) {
  return new ApiError(message, 429, { 'retry-after':String(retryAfter) });
}

export function createRateLimit(maxAttempts, windowMs, message, maxEntries = 10_000) {
  const entries = new Map();
  function check(key, now = performance.now()) {
    const entry = entries.get(key);
    if (entry?.count >= maxAttempts && entry.expires > now) {
      throw tooManyRequests(message, Math.ceil((entry.expires - now) / 1000));
    }
  }
  return {
    check,
    take(key, now = performance.now()) {
      check(key, now);
      let entry = entries.get(key);
      if (!entry || entry.expires <= now) {
        // Windows expire in insertion order. A full map evicts the oldest entry.
        for (const [oldest, window] of entries) {
          if (window.expires > now && entries.size < maxEntries) break;
          entries.delete(oldest);
        }
        entry = { count:0, expires:now + windowMs };
        entries.set(key, entry);
      }
      entry.count++;
    },
    reset(key) { entries.delete(key); }
  };
}

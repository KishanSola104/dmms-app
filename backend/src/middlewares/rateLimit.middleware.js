// Zero-dependency in-memory sliding window rate limiter
const stores = new Map();

function createRateLimiter({
  name = 'default',
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = 'Too many attempts. Please wait a little while and try again.',
  keyGenerator = null
} = {}) {
  if (!stores.has(name)) {
    stores.set(name, new Map());
  }
  const bucket = stores.get(name);

  // Periodic cleanup every 5 minutes (unref so it doesn't keep Node alive)
  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of bucket.entries()) {
      const kept = timestamps.filter((t) => t > cutoff);
      if (kept.length === 0) bucket.delete(key);
      else bucket.set(key, kept);
    }
  }, Math.min(windowMs, 5 * 60 * 1000));
  if (typeof timer.unref === 'function') timer.unref();

  return (req, res, next) => {
    const key = keyGenerator
      ? keyGenerator(req)
      : `${req.ip || req.socket?.remoteAddress || 'unknown'}:${req.user?.userId || ''}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = bucket.get(key) || [];
    const active = prev.filter((t) => t > cutoff);

    if (active.length >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((active[0] + windowMs - now) / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterSeconds,
        message
      });
    }

    active.push(now);
    bucket.set(key, active);
    next();
  };
}

module.exports = { createRateLimiter };

/**
 * 轻量内存限流中间件（单进程）。多实例部署请换成 Redis 等共享存储。
 * 用于登录、注册、发码刷接口的第一道防线。
 */
export function rateLimit({
  windowMs = 60 * 1000,
  max = 60,
  scope = 'default',
  keyGenerator = (req) => req.ip,
  message = '操作过于频繁，请稍后再试',
  skip = null,
} = {}) {
  const buckets = new Map();
  let lastSweep = Date.now();

  return (req, res, next) => {
    if (skip && skip(req)) return next();
    const now = Date.now();
    if (now - lastSweep > windowMs && buckets.size > 1000) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
      lastSweep = now;
    }
    let key;
    try {
      key = `${scope}:${keyGenerator(req) || 'unknown'}`;
    } catch {
      key = `${scope}:unknown`;
    }
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message },
      });
    }
    return next();
  };
}

export default rateLimit;

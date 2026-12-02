import type { NextFunction, Request, Response } from 'express';

/**
 * A fixed-window counter per key, in memory. Enough for one API process behind a reverse proxy;
 * move the counters to Redis when the API runs on several machines.
 */
export function createRateLimiter(opts: { limit: number; windowMs: number; key?: (req: Request) => string; skip?: (req: Request) => boolean }) {
  const windows = new Map<string, { count: number; resetAt: number }>();
  const key = opts.key ?? ((req) => req.ip ?? 'unknown');
  let sweep = Date.now();
  return (req: Request, res: Response, next: NextFunction) => {
    if (opts.limit <= 0 || opts.skip?.(req)) return next();
    const now = Date.now();
    if (now - sweep > opts.windowMs) {
      for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
      sweep = now;
    }
    const k = key(req);
    const w = windows.get(k);
    const current = w && w.resetAt > now ? w : { count: 0, resetAt: now + opts.windowMs };
    current.count += 1;
    windows.set(k, current);
    res.setHeader('x-ratelimit-limit', String(opts.limit));
    res.setHeader('x-ratelimit-remaining', String(Math.max(0, opts.limit - current.count)));
    if (current.count > opts.limit) {
      res.setHeader('retry-after', String(Math.ceil((current.resetAt - now) / 1000)));
      res.status(429).json({ message: 'Too many requests; slow down and try again' });
      return;
    }
    next();
  };
}

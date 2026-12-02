// The in-memory rate limiter on its own: counts per key, 429 above the limit, resets per window.
import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '../src/common/rate-limit.js';

function call(limiter: ReturnType<typeof createRateLimiter>, ip: string) {
  const headers: Record<string, string> = {};
  let status = 200;
  let body: unknown;
  const res = { setHeader: (k: string, v: string) => (headers[k] = v), status: (s: number) => ((status = s), res), json: (b: unknown) => ((body = b), res) } as unknown as Response;
  let passed = false;
  limiter({ ip } as Request, res, () => (passed = true));
  return { passed, status, headers, body };
}

describe('rate limiter', () => {
  it('lets a key through up to the limit, then answers 429 with retry-after', () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
    expect(call(limiter, 'a').passed).toBe(true);
    expect(call(limiter, 'a').passed).toBe(true);
    const third = call(limiter, 'a');
    expect(third.passed).toBe(true);
    expect(third.headers['x-ratelimit-remaining']).toBe('0');
    const fourth = call(limiter, 'a');
    expect(fourth.passed).toBe(false);
    expect(fourth.status).toBe(429);
    expect(Number(fourth.headers['retry-after'])).toBeGreaterThan(0);
    // Another key is counted on its own.
    expect(call(limiter, 'b').passed).toBe(true);
  });

  it('is off at limit 0 and honours skip', () => {
    expect(call(createRateLimiter({ limit: 0, windowMs: 1000 }), 'a').passed).toBe(true);
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, skip: (req) => req.ip === 'trusted' });
    expect(call(limiter, 'trusted').passed).toBe(true);
    expect(call(limiter, 'trusted').passed).toBe(true);
  });
});

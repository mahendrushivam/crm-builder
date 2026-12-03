import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { ipAndEmailKey, rateLimit, resetRateLimits } from '../rateLimit.js';

function fakeRes() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
  };
  return Object.assign(res, {
    status(code: number) {
      res.statusCode = code;
      return this;
    },
    json(body: unknown) {
      res.body = body;
      return this;
    },
    setHeader(name: string, value: string) {
      res.headers[name] = value;
    },
  });
}

describe('rateLimit', () => {
  it('allows up to max requests per window, then answers 429 with Retry-After', () => {
    const limiter = rateLimit({ windowMs: 60_000, max: 2 });
    const req = { ip: '1.2.3.4' } as Request;
    const next = vi.fn();

    limiter(req, fakeRes() as unknown as Response, next);
    limiter(req, fakeRes() as unknown as Response, next);
    const blocked = fakeRes();
    limiter(req, blocked as unknown as Response, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['Retry-After'])).toBeGreaterThan(0);
  });

  it('starts a fresh window after windowMs', () => {
    vi.useFakeTimers();
    try {
      const limiter = rateLimit({ windowMs: 1000, max: 1 });
      const req = { ip: '1.2.3.4' } as Request;
      const next = vi.fn();

      limiter(req, fakeRes() as unknown as Response, next);
      limiter(req, fakeRes() as unknown as Response, next);
      expect(next).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1001);
      limiter(req, fakeRes() as unknown as Response, next);
      expect(next).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('can be reset (used between tests)', () => {
    const limiter = rateLimit({ windowMs: 60_000, max: 1 });
    const req = { ip: '9.9.9.9' } as Request;
    const next = vi.fn();
    limiter(req, fakeRes() as unknown as Response, next);
    resetRateLimits();
    limiter(req, fakeRes() as unknown as Response, next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});

describe('ipAndEmailKey', () => {
  it('normalizes the email so case variants share a bucket', () => {
    const a = ipAndEmailKey({ ip: '1.1.1.1', body: { email: 'Bob@Acme.test' } } as Request);
    const b = ipAndEmailKey({ ip: '1.1.1.1', body: { email: ' bob@acme.test' } } as Request);
    expect(a).toBe(b);
  });
});

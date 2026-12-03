import type { Request, RequestHandler } from 'express';

/**
 * Minimal fixed-window rate limiter for unauthenticated auth endpoints.
 *
 * In-memory and per-process: good enough for a single instance. When the API runs on
 * more than one instance, swap the store for Redis (same interface). It was kept
 * dependency-free on purpose; see the M0 notes in docs/roadmap/README.md.
 */

interface Window {
  count: number;
  resetAt: number;
}

const stores = new Set<Map<string, Window>>();

export interface RateLimitOptions {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Requests allowed per key per window. */
  max: number;
  /** Derives the bucket key. Defaults to the client IP. */
  key?: (req: Request) => string;
  message?: string;
}

export function rateLimit({
  windowMs,
  max,
  key = (req) => req.ip ?? 'unknown',
  message,
}: RateLimitOptions): RequestHandler {
  const hits = new Map<string, Window>();
  stores.add(hits);

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    const bucket = key(req);
    let window = hits.get(bucket);

    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + windowMs };
      hits.set(bucket, window);
    }

    window.count += 1;

    if (window.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((window.resetAt - now) / 1000)));
      return res
        .status(429)
        .json({ error: message ?? 'Too many requests. Please try again later.' });
    }

    // Opportunistic cleanup so the map cannot grow without bound.
    if (hits.size > 10_000) {
      for (const [k, w] of hits) if (w.resetAt <= now) hits.delete(k);
    }

    next();
  };
}

/** Clears all limiter state. Used by the test suite between tests. */
export function resetRateLimits(): void {
  for (const store of stores) store.clear();
}

/** Keys by IP + normalized email so one attacker can't lock every user out from a shared IP. */
export function ipAndEmailKey(req: Request): string {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return `${req.ip ?? 'unknown'}|${email}`;
}

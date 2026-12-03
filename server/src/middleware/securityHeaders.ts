import type { Request, Response, NextFunction } from 'express';

/**
 * Baseline security headers for every API response. (Kept dependency-free; equivalent to the
 * relevant subset of `helmet` for a JSON API.) File responses add a stricter CSP in
 * lib/fileServing.ts. SAMEORIGIN rather than DENY so the app can embed previews (M1).
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
}

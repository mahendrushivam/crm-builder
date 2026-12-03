import type { SessionUser } from '../lib/jwt.js';

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export {};

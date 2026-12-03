import { describe, expect, it } from 'vitest';
import { signToken, verifyToken } from '../jwt.js';

describe('jwt', () => {
  it('carries the user id and session version only', () => {
    const token = signToken({ id: 1, sessionVersion: 3 });
    const payload = verifyToken(token);
    expect(payload).toMatchObject({ id: 1, sv: 3 });
    expect(payload).not.toHaveProperty('role');
    expect(payload).not.toHaveProperty('companyId');
  });

  it('throws on an invalid token', () => {
    expect(() => verifyToken('not-a-real-token')).toThrow();
  });
});

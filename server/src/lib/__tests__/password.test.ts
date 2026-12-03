import { describe, expect, it } from 'vitest';
import { comparePassword, hashPassword } from '../password.js';

describe('password', () => {
  it('hashes and verifies a matching password', async () => {
    const hash = await hashPassword('correct-horse');
    expect(await comparePassword('correct-horse', hash)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('correct-horse');
    expect(await comparePassword('wrong-password', hash)).toBe(false);
  });
});

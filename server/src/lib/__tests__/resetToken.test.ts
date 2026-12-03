import { describe, expect, it } from 'vitest';
import { generateResetToken, hashResetToken } from '../resetToken.js';

describe('resetToken', () => {
  it('generates unique tokens', () => {
    expect(generateResetToken()).not.toBe(generateResetToken());
  });

  it('hashes deterministically', () => {
    const token = generateResetToken();
    expect(hashResetToken(token)).toBe(hashResetToken(token));
  });

  it('produces different hashes for different tokens', () => {
    expect(hashResetToken(generateResetToken())).not.toBe(hashResetToken(generateResetToken()));
  });
});

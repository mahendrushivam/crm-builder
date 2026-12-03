import { describe, expect, it } from 'vitest';
import { passwordStrength } from '../passwordStrength';

describe('passwordStrength', () => {
  it('scores length and variety', () => {
    expect(passwordStrength('')).toBe(0);
    expect(passwordStrength('abc')).toBe(1);
    expect(passwordStrength('password')).toBe(1);
    expect(passwordStrength('longerpassword')).toBe(2);
    expect(passwordStrength('LongerPassword')).toBe(3);
    expect(passwordStrength('Longer-Passw0rd')).toBe(4);
  });
});

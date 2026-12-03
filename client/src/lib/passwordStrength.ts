export type Strength = 0 | 1 | 2 | 3 | 4;

/** Rough strength score from length and variety. A hint for people, not a security control. */
export function passwordStrength(password: string): Strength {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  else if (/\d/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 0.5;
  return Math.max(1, Math.min(4, Math.floor(score))) as Strength;
}

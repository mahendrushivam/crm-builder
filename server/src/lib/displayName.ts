/** "alex.morgan@acme.test" → "Alex Morgan". Used when someone hasn't set a name yet. */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? email;
  const name = local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
  return name || email;
}

export function displayName(user: { name?: string | null; email: string }): string {
  return user.name?.trim() || nameFromEmail(user.email);
}

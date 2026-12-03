import { HttpError } from './http.js';

// Postgres `serial` / `integer` upper bound. Anything larger can never match a row
// and would make Postgres throw "out of range for type integer".
const MAX_INT32 = 2_147_483_647;

/**
 * Parses a route id param. Anything that isn't a positive 32-bit integer can never
 * identify a row, so it is a 404, not a database error (defect D1).
 */
export function parseId(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) {
    throw new HttpError(404, 'Not found');
  }
  const id = Number(value);
  if (id > MAX_INT32) {
    throw new HttpError(404, 'Not found');
  }
  return id;
}

interface StringRules {
  maxLength?: number;
}

/**
 * Returns the value if it is a string, `undefined` if it is absent, and rejects any other
 * JSON type (objects, arrays, numbers). Request bodies are untrusted: `{"token": {}}` used to
 * reach `crypto.createHash().update()` and crash the process (defect D1).
 */
export function optionalString(
  value: unknown,
  field: string,
  rules: StringRules = {},
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new HttpError(400, `${field} must be a string`);
  }
  if (rules.maxLength !== undefined && value.length > rules.maxLength) {
    throw new HttpError(400, `${field} must be at most ${rules.maxLength} characters`);
  }
  return value;
}

/** Emails are case-insensitive identities: compare and store them trimmed and lower-cased (defect D7). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function optionalEmail(value: unknown, field = 'Email'): string | undefined {
  const raw = optionalString(value, field, { maxLength: 255 });
  if (raw === undefined) return undefined;
  const email = normalizeEmail(raw);
  return email === '' ? undefined : email;
}

/**
 * Escapes LIKE/ILIKE wildcards so user input is matched literally (defect D9).
 * Postgres uses backslash as the default LIKE escape character.
 */
export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (char) => `\\${char}`);
}

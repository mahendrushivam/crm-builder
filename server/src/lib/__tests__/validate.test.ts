import { describe, expect, it } from 'vitest';
import { HttpError } from '../http.js';
import { escapeLike, normalizeEmail, optionalEmail, optionalString, parseId } from '../validate.js';

describe('parseId', () => {
  it.each(['1', '42', '2147483647'])('accepts %s', (value) => {
    expect(parseId(value)).toBe(Number(value));
  });

  it.each([
    'abc',
    '',
    '0',
    '-1',
    '1.5',
    '1e3',
    ' 1',
    '01',
    '2147483648',
    '99999999999',
    undefined,
    5,
  ])('rejects %s with a 404', (value) => {
    expect(() => parseId(value)).toThrow(HttpError);
    try {
      parseId(value);
    } catch (err) {
      expect((err as HttpError).status).toBe(404);
    }
  });
});

describe('optionalString', () => {
  it('passes strings through and treats null/undefined as absent', () => {
    expect(optionalString('x', 'F')).toBe('x');
    expect(optionalString(undefined, 'F')).toBeUndefined();
    expect(optionalString(null, 'F')).toBeUndefined();
  });

  it.each([{}, [], 1, true])('rejects non-string %j with a 400', (value) => {
    expect(() => optionalString(value, 'Token')).toThrow(/Token must be a string/);
  });

  it('enforces maxLength', () => {
    expect(() => optionalString('abcd', 'Title', { maxLength: 3 })).toThrow(/at most 3/);
  });
});

describe('emails', () => {
  it('normalizes case and whitespace', () => {
    expect(normalizeEmail('  Bob@Acme.TEST ')).toBe('bob@acme.test');
    expect(optionalEmail(' A@B.C ')).toBe('a@b.c');
    expect(optionalEmail('   ')).toBeUndefined();
  });
});

describe('escapeLike', () => {
  it('escapes LIKE wildcards and the escape character', () => {
    expect(escapeLike('100%')).toBe('100\\%');
    expect(escapeLike('a_b')).toBe('a\\_b');
    expect(escapeLike('c:\\path')).toBe('c:\\\\path');
    expect(escapeLike('plain')).toBe('plain');
  });
});

import { describe, expect, it } from 'vitest';
import { contentDisposition, downloadFilename } from '../fileServing.js';

describe('downloadFilename', () => {
  it('appends the stored extension to the title', () => {
    expect(downloadFilename('Handbook', 'uuid-handbook.PDF')).toBe('Handbook.pdf');
  });

  it('does not double the extension', () => {
    expect(downloadFilename('handbook.pdf', 'uuid-handbook.pdf')).toBe('handbook.pdf');
  });

  it('falls back when the title is blank', () => {
    expect(downloadFilename('  ', 'uuid-x.txt')).toBe('download.txt');
  });
});

describe('contentDisposition', () => {
  it('includes an ASCII fallback and an RFC 5987 UTF-8 filename', () => {
    expect(contentDisposition('attachment', 'Política "v2".pdf')).toBe(
      `attachment; filename="Pol_tica _v2_.pdf"; filename*=UTF-8''Pol%C3%ADtica%20%22v2%22.pdf`,
    );
  });

  it('cannot be used to inject extra header parameters', () => {
    const value = contentDisposition('inline', 'a"; filename="evil.html');
    expect(value.startsWith('inline; filename="a_; filename=_evil.html";')).toBe(true);
  });
});

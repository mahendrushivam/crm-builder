import { describe, expect, it } from 'vitest';
import { detectUploadType, sniffStoredKind } from '../fileTypes.js';

const PDF = Buffer.from('%PDF-1.7\n...');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
const HTML = Buffer.from('<html><script>alert(1)</script></html>');
const BINARY = Buffer.from([0x00, 0x01, 0x02, 0x03]);

describe('detectUploadType', () => {
  it.each([
    ['policy.pdf', PDF, 'application/pdf'],
    ['diagram.PNG', PNG, 'image/png'],
    ['photo.jpg', JPEG, 'image/jpeg'],
    ['photo.jpeg', JPEG, 'image/jpeg'],
    [
      'handbook.docx',
      ZIP,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    ['budget.xlsx', ZIP, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['deck.pptx', ZIP, 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ['notes.txt', Buffer.from('hello'), 'text/plain'],
    ['README.md', Buffer.from('# Title'), 'text/markdown'],
  ])('accepts %s', (name, head, mimeType) => {
    expect(detectUploadType(name, head)?.mimeType).toBe(mimeType);
  });

  it.each([
    ['evil.html', HTML],
    ['evil.svg', Buffer.from('<svg onload="alert(1)"/>')],
    ['script.js', Buffer.from('alert(1)')],
    ['no-extension', PDF],
    ['fake.pdf', HTML],
    ['fake.png', JPEG],
    ['fake.docx', PDF],
    ['binary.txt', BINARY],
  ])('rejects %s', (name, head) => {
    expect(detectUploadType(name, head)).toBeNull();
  });
});

describe('sniffStoredKind', () => {
  it('classifies by content, ignoring names and stored MIME types', () => {
    expect(sniffStoredKind(PDF)).toBe('pdf');
    expect(sniffStoredKind(PNG)).toBe('png');
    expect(sniffStoredKind(JPEG)).toBe('jpeg');
    expect(sniffStoredKind(HTML)).toBe('text');
    expect(sniffStoredKind(ZIP)).toBe('binary');
    expect(sniffStoredKind(BINARY)).toBe('binary');
  });
});

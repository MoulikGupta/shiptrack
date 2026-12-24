// File rules and signed download links for shipment documents (E-04).
const { URL } = require('node:url');
const { detectContentType, cleanFileName } = require('../src/modules/documents/fileRules');
const { createDownloadLink, isValidDownloadLink } = require('../src/modules/documents/downloadLinks');

describe('detectContentType', () => {
  it.each([
    ['a PDF', Buffer.from('%PDF-1.7\n'), 'application/pdf'],
    ['a JPEG', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]), 'image/jpeg'],
    ['a PNG', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), 'image/png'],
  ])('recognises %s by its first bytes', (_label, bytes, expected) => {
    expect(detectContentType(bytes)).toBe(expected);
  });

  it.each([
    ['plain text', Buffer.from('hello')],
    ['an empty file', Buffer.alloc(0)],
    ['a GIF', Buffer.from('GIF89a')],
  ])('returns null for %s', (_label, bytes) => {
    expect(detectContentType(bytes)).toBeNull();
  });
});

describe('cleanFileName', () => {
  it.each([
    ['Invoice 12.pdf', 'Invoice 12.pdf'],
    ['../../etc/passwd', 'passwd'],
    ['C:\\Users\\me\\scan.png', 'scan.png'],
    ['a<b>"c"|d.pdf', 'a_b__c__d.pdf'],
    ['.hidden.pdf', 'hidden.pdf'],
    ['चालान.pdf', 'चालान.pdf'],
    ['', 'document'],
    ['...', 'document'],
  ])('%j → %j', (input, expected) => {
    expect(cleanFileName(input)).toBe(expected);
  });

  it('shortens long names to 200 characters and keeps the extension', () => {
    const name = cleanFileName(`${'x'.repeat(300)}.pdf`);

    expect(name).toHaveLength(200);
    expect(name.endsWith('.pdf')).toBe(true);
  });
});

describe('download links', () => {
  const parse = (url) => Object.fromEntries(new URL(url, 'http://x').searchParams);

  it('makes a link for this document that is valid for 5 minutes', () => {
    const now = Date.UTC(2026, 11, 21, 10, 0, 0);
    const link = createDownloadLink(7, now);
    const { expires, signature } = parse(link.url);

    expect(link.url).toMatch(/^\/api\/documents\/7\/file\?expires=\d+&signature=[0-9a-f]{64}$/);
    expect(link.expiresAt).toBe('2026-12-21T10:05:00.000Z');
    expect(isValidDownloadLink(7, Number(expires), signature, now)).toBe(true);
  });

  it('rejects an expired link, another document, a changed expiry and a wrong signature', () => {
    const now = Date.now();
    const { expires, signature } = parse(createDownloadLink(7, now).url);

    expect(isValidDownloadLink(7, Number(expires), signature, now + 6 * 60 * 1000)).toBe(false);
    expect(isValidDownloadLink(8, Number(expires), signature, now)).toBe(false);
    expect(isValidDownloadLink(7, Number(expires) + 3600, signature, now)).toBe(false);
    expect(isValidDownloadLink(7, Number(expires), '0'.repeat(64), now)).toBe(false);
  });
});

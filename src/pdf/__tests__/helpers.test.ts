/**
 * The two small helpers around the PDF reader: writing bytes as base64 text,
 * and checking what the hidden reader sends back.
 *
 * @jest-environment node
 */
import { bytesToBase64 } from '../base64';
import { checkPages, MAX_PAGES } from '../from-web-view';

describe('bytesToBase64', () => {
  it('matches the well-known examples', () => {
    const bytes = (text: string) => new TextEncoder().encode(text);
    expect(bytesToBase64(bytes(''))).toBe('');
    expect(bytesToBase64(bytes('f'))).toBe('Zg==');
    expect(bytesToBase64(bytes('fo'))).toBe('Zm8=');
    expect(bytesToBase64(bytes('foo'))).toBe('Zm9v');
    expect(bytesToBase64(bytes('%PDF-1.4'))).toBe('JVBERi0xLjQ=');
  });

  it('agrees with Node on every byte value, at every length up to a few thousand', () => {
    const bytes = new Uint8Array(30_000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7 + (i >> 8)) % 256;
    for (const length of [1, 2, 3, 4, 255, 256, 257, 6143, 6144, 6145, 30_000]) {
      const part = bytes.subarray(0, length);
      expect(bytesToBase64(part)).toBe(Buffer.from(part).toString('base64'));
    }
  });
});

describe('checkPages', () => {
  const piece = { text: 'KOPI PLACE', x: 40, y: 700, width: 50, height: 9 };

  it('lets real pages through', () => {
    expect(checkPages([[piece], []])).toEqual([[piece], []]);
  });

  it('keeps only the five known fields', () => {
    expect(checkPages([[{ ...piece, extra: 'ignore me', fontName: 'x' }]])).toEqual([[piece]]);
  });

  it('refuses anything that is not pages of pieces', () => {
    expect(checkPages(null)).toBeNull();
    expect(checkPages('pages')).toBeNull();
    expect(checkPages({ 0: [piece] })).toBeNull();
    expect(checkPages([piece])).toBeNull();
    expect(checkPages([[null]])).toBeNull();
    expect(checkPages([[{ ...piece, text: 5 }]])).toBeNull();
    expect(checkPages([[{ ...piece, x: '40' }]])).toBeNull();
    expect(checkPages([[{ ...piece, y: Number.NaN }]])).toBeNull();
    expect(checkPages([[{ ...piece, width: Number.POSITIVE_INFINITY }]])).toBeNull();
  });

  it('refuses more pages than a statement has', () => {
    expect(checkPages(new Array(MAX_PAGES).fill([]))).toHaveLength(MAX_PAGES);
    expect(checkPages(new Array(MAX_PAGES + 1).fill([]))).toBeNull();
  });

  it('cuts one absurdly long piece of text short', () => {
    const pages = checkPages([[{ ...piece, text: 'x'.repeat(5000) }]]);
    expect(pages?.[0][0].text).toHaveLength(500);
  });
});

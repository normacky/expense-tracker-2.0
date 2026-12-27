/**
 * The photo reader's files are a copy of someone else's work, wrapped in
 * JSON so the app can carry them (see vendor/tesseract/README.md). This test
 * unwraps each one and checks its fingerprint against the original file's.
 * If a wrapped file is ever changed by hand, or damaged, this fails.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = join(__dirname, '..', '..', '..', 'vendor', 'tesseract');
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const wrapped = (name: string) => JSON.parse(readFileSync(join(folder, 'embedded', name), 'utf8')) as Record<string, string>;

describe('the photo reader’s files are the originals, byte for byte', () => {
  it('the starter script', () => {
    expect(sha256(readFileSync(join(folder, 'tesseract.min.js')))).toBe('000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e');
  });

  it('the worker script', () => {
    expect(sha256(Buffer.from(wrapped('worker.json').source, 'utf8'))).toBe('576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d');
  });

  it('the core program', () => {
    expect(sha256(Buffer.from(wrapped('core-simd-lstm.json').source, 'utf8'))).toBe('c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38');
  });

  it('the English language file', () => {
    const bytes = Buffer.from(wrapped('eng.json').gzBase64, 'base64');
    expect(sha256(bytes)).toBe('45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91');
    // It is a gzip file: those start with the two bytes 1F 8B.
    expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]);
  });

  it('the README lists the same four fingerprints', () => {
    const readme = readFileSync(join(folder, 'README.md'), 'utf8');
    for (const print of [
      '000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e',
      '576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d',
      'c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38',
      '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91',
    ]) {
      expect(readme).toContain(print);
    }
  });
});

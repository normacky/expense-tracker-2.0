/**
 * CHECKING WHAT THE HIDDEN PDF READER SENDS BACK
 *
 * The PDF is read inside a web view (`components/pdf-reader.tsx`). A PDF is a
 * file from outside, and the web view is where it gets opened. So whatever
 * comes back from there is treated like anything else from outside: it is
 * checked before the app uses it. Only pieces of text with five plain
 * fields get through, and only so many of them.
 */

import type { PdfText } from '../engine/pdf-table';
import { MAX_PAGES } from './extract-text';

export { MAX_PAGES };
/** A full page of small print is a few thousand pieces of text. */
const MAX_PIECES_ON_A_PAGE = 20_000;
/** One piece of text is a word or a line, not a book. */
const MAX_TEXT_LENGTH = 500;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Returns the pages, cleaned, or null if this is not what a PDF reader sends. */
export function checkPages(value: unknown): PdfText[][] | null {
  if (!Array.isArray(value) || value.length > MAX_PAGES) return null;
  const pages: PdfText[][] = [];
  for (const page of value) {
    if (!Array.isArray(page) || page.length > MAX_PIECES_ON_A_PAGE) return null;
    const pieces: PdfText[] = [];
    for (const piece of page) {
      if (typeof piece !== 'object' || piece === null) return null;
      const { text, x, y, width, height } = piece as Record<string, unknown>;
      if (typeof text !== 'string' || !isNumber(x) || !isNumber(y) || !isNumber(width) || !isNumber(height)) return null;
      // Only the five known fields are kept. Anything else on the piece is dropped.
      pieces.push({ text: text.slice(0, MAX_TEXT_LENGTH), x, y, width, height });
    }
    pages.push(pieces);
  }
  return pages;
}

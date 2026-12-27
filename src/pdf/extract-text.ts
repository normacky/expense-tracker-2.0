/**
 * THE TEXT OF A PDF, WITH WHERE EACH PIECE SITS
 *
 * This is the only place the app calls PDF.js, the PDF reader in
 * `vendor/pdfjs`. It opens a PDF that is already in memory and hands back
 * every piece of text on every page with its position. It draws nothing.
 *
 * The reader itself is passed in as `pdfjs`, so the same function serves two
 * callers: the hidden web view on the phone (`components/pdf-reader.tsx`)
 * and the automatic tests, which run it on made-up sample PDFs.
 *
 * What to do with the text (find the table, read the lines) is not decided
 * here. That is `engine/pdf-table.ts`.
 */

import type { PdfText } from '../engine/pdf-table';

/** Why a PDF could not be read. */
export type PdfProblem = 'password' | 'unreadable';

export type PdfOutcome = { pages: PdfText[][] } | { problem: PdfProblem };

/** A statement is a few pages. A file far beyond that is not one, and reading it would freeze the phone. */
export const MAX_PAGES = 60;

/**
 * The little of PDF.js this file uses, described for the type checker.
 * (The vendor files are plain JavaScript and carry no descriptions of their own.)
 */
export interface PdfJs {
  getDocument(options: Record<string, unknown>): {
    promise: Promise<{
      numPages: number;
      getPage(pageNumber: number): Promise<{
        getTextContent(): Promise<{ items: unknown[] }>;
      }>;
      destroy(): Promise<void>;
    }>;
  };
}

interface TextItem {
  str: string;
  /** Six numbers that place the text. The last two are x and y. */
  transform: number[];
  width: number;
  height: number;
}

const isTextItem = (item: unknown): item is TextItem =>
  typeof item === 'object' && item !== null && typeof (item as TextItem).str === 'string' && Array.isArray((item as TextItem).transform);

export async function extractPdfText(pdfjs: PdfJs, data: Uint8Array): Promise<PdfOutcome> {
  try {
    const doc = await pdfjs.getDocument({
      data,
      // SAFETY: this switches off the feature behind a known hole in this
      // version of PDF.js (CVE-2024-4367). Do not remove it. See vendor/pdfjs/README.md.
      isEvalSupported: false,
      // The app only reads text. It never needs the PDF's own fonts or pictures.
      disableFontFace: true,
      useSystemFonts: false,
      // Never fetch anything. The file is already here, and nothing leaves the phone.
      disableRange: true,
      disableStream: true,
      disableAutoFetch: true,
      // 0 means: report errors only. Without it PDF.js chatters about fonts it does not need here.
      verbosity: 0,
    }).promise;

    const pages: PdfText[][] = [];
    for (let number = 1; number <= Math.min(doc.numPages, MAX_PAGES); number++) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      pages.push(
        content.items.filter(isTextItem).map((item) => ({
          text: item.str,
          x: item.transform[4],
          y: item.transform[5],
          width: item.width,
          // Some PDFs report no height for a piece. The scale in `transform` is the letter size.
          height: item.height || Math.abs(item.transform[3]) || 0,
        }))
      );
    }
    await doc.destroy();
    return { pages };
  } catch (error) {
    // PDF.js names its errors. A locked file fails with "PasswordException".
    const name = typeof error === 'object' && error !== null ? String((error as { name?: unknown }).name) : '';
    return { problem: name === 'PasswordException' ? 'password' : 'unreadable' };
  }
}

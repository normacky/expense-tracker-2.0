'use dom';

/**
 * THE HIDDEN PDF READER
 *
 * A phone app cannot open a PDF by itself. A web browser can, with a reader
 * called PDF.js (kept in `vendor/pdfjs`). The line `'use dom'` at the top of
 * this file tells Expo to run this one component inside a small hidden web
 * view, which is a web browser inside the app. Everything else in the app
 * stays ordinary phone code.
 *
 * What it does: takes the PDF's bytes, pulls out every piece of text with
 * its position, and hands that back. It shows nothing on the screen.
 *
 * What it does NOT do: it never sends the file anywhere. PDF.js runs here,
 * on the phone. It also decides nothing about money. Finding the table and
 * reading the amounts is `engine/pdf-table.ts`, which has the tests.
 *
 * Only plain data can cross into and out of a web view. So the file comes in
 * as base64 text, and the two `on...` functions are how the answer gets out.
 */

import { useEffect, useRef } from 'react';

import type { PdfText } from '@/engine/pdf-table';
import { extractPdfText, type PdfJs, type PdfProblem } from '@/pdf/extract-text';

// PDF.js is plain JavaScript, so it is loaded with `require`.
const pdfjs: PdfJs = require('../../vendor/pdfjs/pdf.min.js');
// PDF.js normally starts a second program (a "worker") to do the decoding.
// Handing it the worker's code here makes it decode in this same web view,
// with nothing extra to load.
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = require('../../vendor/pdfjs/pdf.worker.min.js');

interface Props {
  /** The PDF file, written as base64 text. */
  base64: string;
  /** Called with the text of every page when the PDF could be read. */
  onPages: (pages: PdfText[][]) => Promise<void>;
  /** Called when it could not: the file is locked, or is not a PDF at all. */
  onProblem: (problem: PdfProblem) => Promise<void>;
  /** Expo's own settings for the web view. */
  dom?: import('expo/dom').DOMProps;
}

export default function PdfReader({ base64, onPages, onProblem }: Props) {
  // The newest functions are kept here, so the reading below always answers
  // to the screen as it is now.
  const answer = useRef({ onPages, onProblem });
  answer.current = { onPages, onProblem };

  useEffect(() => {
    // If the screen asks for another file while this one is being read, this one's answer is dropped.
    let dropped = false;
    (async () => {
      let bytes: Uint8Array;
      try {
        // `atob` turns base64 text back into the file's bytes.
        const binary = atob(base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      } catch {
        if (!dropped) await answer.current.onProblem('unreadable');
        return;
      }
      const outcome = await extractPdfText(pdfjs, bytes);
      if (dropped) return;
      if ('problem' in outcome) await answer.current.onProblem(outcome.problem);
      else await answer.current.onPages(outcome.pages);
    })();
    return () => {
      dropped = true;
    };
  }, [base64]);

  return null;
}

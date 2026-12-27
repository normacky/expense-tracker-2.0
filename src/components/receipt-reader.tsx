'use dom';

/**
 * THE HIDDEN PHOTO READER
 *
 * Reads the text in a photo of a receipt or an invoice. Like the PDF reader
 * next to this file, it runs inside a small hidden web view, because the
 * text reader (Tesseract, kept in `vendor/tesseract`) is made for web
 * browsers. The line `'use dom'` above is what tells Expo to do that.
 *
 * What it does: takes the photo, shrinks it, reads it, and hands back the
 * lines of text. It shows nothing on the screen.
 *
 * What it does NOT do: it never sends the photo anywhere, and it never
 * downloads anything. Everything the reader needs comes along inside the
 * app. `ocr/read-photo.ts` holds the lines that enforce that.
 *
 * Only plain data can cross into and out of a web view. So the photo comes
 * in as base64 text, and the two `on...` functions are how the answer gets
 * out.
 */

import { useEffect, useRef } from 'react';

import { readPhoto, workerPrelude, type PhotoProblem, type TesseractJs } from '@/ocr/read-photo';

// The reader's own small starter script. Plain JavaScript, so it is loaded with `require`.
const tesseract: TesseractJs = require('../../vendor/tesseract/tesseract.min.js');
// Its three large parts, each stored inside a JSON file (see vendor/tesseract/README.md).
const workerScript: { source: string } = require('../../vendor/tesseract/embedded/worker.json');
const coreScript: { source: string } = require('../../vendor/tesseract/embedded/core-simd-lstm.json');
const language: { gzBase64: string } = require('../../vendor/tesseract/embedded/eng.json');

/** A photo is shrunk so its longer side is at most this many dots. Bigger is slower, not better. */
const LONGEST_SIDE = 2200;

/**
 * A tiny test program. A browser that accepts it can run the fast kind of
 * maths the reader's core needs ("SIMD"). Phones from about 2021 on can.
 */
const SIMD_TEST = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
]);

interface Props {
  /** The photo, written as base64 text. */
  base64: string;
  /** What kind of picture it is, such as "image/jpeg". */
  mime: string;
  /** Called with the lines of text when the photo could be read. */
  onText: (lines: string[], confidence: number) => Promise<void>;
  /** Called when it could not. */
  onProblem: (problem: PhotoProblem) => Promise<void>;
  /** Expo's own settings for the web view. */
  dom?: import('expo/dom').DOMProps;
}

/** A "blob:" address for some data held in memory. It is not a place on the internet. */
function inMemory(parts: BlobPart[], type: string): string {
  return URL.createObjectURL(new Blob(parts, { type }));
}

/** Opens the photo and draws it, shrunk, onto a canvas the reader can use. Null if it is not a picture. */
async function shrink(base64: string, mime: string): Promise<HTMLCanvasElement | null> {
  try {
    const picture = new Image();
    picture.src = `data:${mime};base64,${base64}`;
    await picture.decode();
    const longest = Math.max(picture.naturalWidth, picture.naturalHeight);
    if (longest === 0) return null;
    const scale = Math.min(1, LONGEST_SIDE / longest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(picture.naturalWidth * scale);
    canvas.height = Math.round(picture.naturalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) return null;
    // A white sheet first, so a see-through picture does not turn black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch {
    return null;
  }
}

export default function ReceiptReader({ base64, mime, onText, onProblem }: Props) {
  // The newest functions are kept here, so the reading below always answers
  // to the screen as it is now.
  const answer = useRef({ onText, onProblem });
  answer.current = { onText, onProblem };

  useEffect(() => {
    // If the screen asks for another photo while this one is being read, this one's answer is dropped.
    let dropped = false;
    const made: string[] = [];
    (async () => {
      if (typeof WebAssembly !== 'object' || !WebAssembly.validate(SIMD_TEST)) {
        if (!dropped) await answer.current.onProblem('too-old');
        return;
      }
      const canvas = await shrink(base64, mime);
      if (!canvas) {
        if (!dropped) await answer.current.onProblem('unreadable');
        return;
      }
      // Hand the reader its parts from memory. See `workerPrelude` for why.
      const languageBytes = Uint8Array.from(atob(language.gzBase64), (c) => c.charCodeAt(0));
      const coreUrl = inMemory([coreScript.source], 'application/javascript');
      const languageUrl = inMemory([languageBytes], 'application/gzip');
      const workerUrl = inMemory([workerPrelude(coreUrl, languageUrl), workerScript.source], 'application/javascript');
      made.push(coreUrl, languageUrl, workerUrl);

      const outcome = await readPhoto(tesseract, workerUrl, canvas);
      if (dropped) return;
      if ('problem' in outcome) await answer.current.onProblem(outcome.problem);
      else await answer.current.onText(outcome.lines, outcome.confidence);
    })().finally(() => {
      // Free the memory the three addresses held.
      for (const url of made) URL.revokeObjectURL(url);
    });
    return () => {
      dropped = true;
    };
  }, [base64, mime]);

  return null;
}

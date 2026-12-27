/**
 * READING THE TEXT IN A PHOTO
 *
 * The app reads a receipt photo with Tesseract, an open-source text reader
 * (kept in `vendor/tesseract`). It runs ON THE PHONE, inside the hidden web
 * view of `components/receipt-reader.tsx`. The photo is sent nowhere.
 *
 * This file is the only place that talks to Tesseract. It holds:
 * - the names the reader is told to load its two parts from,
 * - the few lines of code that hand it those parts from memory and REFUSE
 *   everything else, so the reader can never go online,
 * - the call that reads one picture and gives back its lines of text.
 *
 * It decides nothing about money. Finding the shop, the date and the total
 * in the lines is `engine/receipt.ts`, which has the tests.
 */

/** Made-up addresses. The reader asks for these, and `workerPrelude` answers them from memory. */
export const CORE_NAME = 'memory:core.wasm.js';
export const LANGUAGE_FOLDER = 'memory:language';
export const LANGUAGE_FILE = `${LANGUAGE_FOLDER}/eng.traineddata.gz`;

/** The most text the rest of the app will look at. A receipt is far shorter. */
export const MAX_LINES = 200;
export const MAX_LINE_LENGTH = 200;

/** Why a photo could not be read. */
export type PhotoProblem =
  /** The picture itself could not be opened. */
  | 'unreadable'
  /** This phone's built-in browser is too old to run the reader. */
  | 'too-old'
  /** The reader started but did not finish. */
  | 'failed';

export interface PhotoText {
  lines: string[];
  /** How sure the reader is, from 0 to 100. Its own number, shown as a hint only. */
  confidence: number;
}

/** The little of Tesseract that this file uses. */
export interface TesseractWorker {
  recognize: (image: unknown) => Promise<{ data: { text: string; confidence: number } }>;
  terminate: () => Promise<unknown>;
}
export interface TesseractJs {
  createWorker: (language: string, engine: number, options: Record<string, unknown>) => Promise<TesseractWorker>;
}

/**
 * Code put in front of the reader's worker script.
 *
 * Left alone, the reader downloads its core program and its language file
 * from the internet the first time it runs. That must never happen here. So
 * these lines replace the worker's two ways of loading things:
 * - asked for CORE_NAME, it gets the core program the app handed over,
 * - asked for LANGUAGE_FILE, it gets the language file the app handed over,
 * - asked for ANYTHING else, it is refused.
 *
 * `coreUrl` and `languageUrl` are "blob:" addresses. They point at data held
 * in the web view's memory, not at a place on the internet.
 */
export function workerPrelude(coreUrl: string, languageUrl: string): string {
  return `(function () {
  var CORE = ${JSON.stringify(coreUrl)};
  var LANGUAGE = ${JSON.stringify(languageUrl)};
  var load = self.importScripts.bind(self);
  self.importScripts = function (url) {
    if (arguments.length === 1 && url === ${JSON.stringify(CORE_NAME)}) return load(CORE);
    throw new Error('The text reader asked for a file it was not given.');
  };
  var get = self.fetch.bind(self);
  self.fetch = function (url) {
    if (url === ${JSON.stringify(LANGUAGE_FILE)}) return get(LANGUAGE);
    return Promise.reject(new Error('The text reader tried to go online. That is not allowed.'));
  };
  // The two older ways of reaching the internet are switched off as well.
  self.XMLHttpRequest = undefined;
  self.WebSocket = undefined;
})();
`;
}

/** Splits what the reader returns into tidy lines, and caps how much is kept. */
export function tidyLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim().slice(0, MAX_LINE_LENGTH))
    .filter((line) => line !== '')
    .slice(0, MAX_LINES);
}

/**
 * Reads one picture. `workerUrl` is the worker script with `workerPrelude`
 * in front of it. `image` is anything the reader can open (here: a canvas).
 *
 * It never throws. Anything that goes wrong comes back as a problem.
 */
export async function readPhoto(
  tesseract: TesseractJs,
  workerUrl: string,
  image: unknown
): Promise<PhotoText | { problem: PhotoProblem }> {
  let worker: TesseractWorker | null = null;
  try {
    // If the reader fails while it starts, its own promise never finishes.
    // `errorHandler` is how it reports that, so the wait ends here instead.
    worker = await new Promise<TesseractWorker>((resolve, reject) => {
      tesseract
        .createWorker('eng', 1 /* the newer of its two engines, the only one shipped here */, {
          workerPath: workerUrl,
          workerBlobURL: false, // the worker address above is already complete
          corePath: CORE_NAME,
          langPath: LANGUAGE_FOLDER,
          gzip: true,
          cacheMethod: 'none', // keep nothing in the web view's storage
          errorHandler: (error: unknown) => reject(new Error(String(error))),
        })
        .then(resolve, reject);
    });
    const { data } = await worker.recognize(image);
    const confidence = Number.isFinite(data.confidence) ? Math.max(0, Math.min(100, Math.round(data.confidence))) : 0;
    return { lines: tidyLines(String(data.text ?? '')), confidence };
  } catch {
    return { problem: 'failed' };
  } finally {
    // Stop the worker so it frees its memory. A failure to stop changes nothing.
    if (worker) await worker.terminate().catch(() => undefined);
  }
}

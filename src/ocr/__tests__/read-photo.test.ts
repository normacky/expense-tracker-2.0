/**
 * The few lines that keep the photo reader offline, and the call that reads
 * one picture. The reader itself (Tesseract) is not run here: it needs a web
 * browser. A stand-in plays its part.
 */
import vm from 'node:vm';

import { checkPhotoProblem, checkPhotoText } from '../from-web-view';
import {
  CORE_NAME, LANGUAGE_FILE, LANGUAGE_FOLDER, MAX_LINE_LENGTH, MAX_LINES, readPhoto, tidyLines, workerPrelude,
  type TesseractJs, type TesseractWorker,
} from '../read-photo';

describe('workerPrelude: the reader can only load what the app hands it', () => {
  /** Runs the prelude the way a worker would, with stand-ins for its two ways of loading things. */
  function worker() {
    const loaded: string[] = [];
    const fetched: string[] = [];
    const self: Record<string, unknown> = {
      importScripts: (...urls: string[]) => loaded.push(...urls),
      fetch: (url: string) => {
        fetched.push(url);
        return Promise.resolve('the language file');
      },
      XMLHttpRequest: function () {},
      WebSocket: function () {},
    };
    vm.runInNewContext(workerPrelude('blob:core-in-memory', 'blob:language-in-memory'), { self });
    return {
      self: self as { importScripts: (...urls: string[]) => void; fetch: (url: string) => Promise<unknown> } & Record<string, unknown>,
      loaded,
      fetched,
    };
  }

  it('gives the core program when asked for it by its made-up name', () => {
    const { self, loaded } = worker();
    self.importScripts(CORE_NAME);
    expect(loaded).toEqual(['blob:core-in-memory']);
  });

  it('gives the language file when asked for it by its made-up name', async () => {
    const { self, fetched } = worker();
    await expect(self.fetch(LANGUAGE_FILE)).resolves.toBe('the language file');
    expect(fetched).toEqual(['blob:language-in-memory']);
    expect(LANGUAGE_FILE).toBe(`${LANGUAGE_FOLDER}/eng.traineddata.gz`);
  });

  it('refuses every other script, including the place the reader would download its core from', () => {
    const { self, loaded } = worker();
    for (const url of ['https://cdn.jsdelivr.net/npm/tesseract.js-core@v7.0.0/tesseract-core-simd-lstm.wasm.js', 'https://example.com/x.js', 'blob:core-in-memory', '']) {
      expect(() => self.importScripts(url)).toThrow(/not given/);
    }
    // Two scripts at once is not how the reader asks for its core, so that is refused too.
    expect(() => self.importScripts(CORE_NAME, 'https://example.com/x.js')).toThrow(/not given/);
    expect(loaded).toEqual([]);
  });

  it('refuses every other download, including the place the reader would get its language file from', async () => {
    const { self, fetched } = worker();
    for (const url of ['https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'https://example.com/photo', `${LANGUAGE_FOLDER}/fra.traineddata.gz`]) {
      await expect(self.fetch(url)).rejects.toThrow(/go online/);
    }
    expect(fetched).toEqual([]);
  });

  it('switches off the two older ways of reaching the internet', () => {
    const { self } = worker();
    expect(self.XMLHttpRequest).toBeUndefined();
    expect(self.WebSocket).toBeUndefined();
  });

  it('cannot be broken out of by an odd address', () => {
    // The two addresses are written into the code as text. Quotes in them must stay text.
    const code = workerPrelude('blob:a"; self.leak = 1; "', "blob:b'; self.leak = 2; '");
    const self: Record<string, unknown> = { importScripts: () => undefined, fetch: () => Promise.resolve(null) };
    vm.runInNewContext(code, { self });
    expect(self.leak).toBeUndefined();
  });
});

describe('readPhoto', () => {
  const fakeWorker = (text: string, confidence = 91): TesseractWorker & { stopped: number } => {
    const worker = {
      stopped: 0,
      recognize: async () => ({ data: { text, confidence } }),
      terminate: async () => {
        worker.stopped += 1;
      },
    };
    return worker;
  };

  it('asks the reader to load everything from memory, and nothing from the internet', async () => {
    let asked: { language: string; engine: number; options: Record<string, unknown> } | null = null;
    const tesseract: TesseractJs = {
      createWorker: async (language, engine, options) => {
        asked = { language, engine, options };
        return fakeWorker('TOTAL 5.00');
      },
    };
    await readPhoto(tesseract, 'blob:worker', 'a picture');
    expect(asked).toMatchObject({
      language: 'eng',
      engine: 1,
      options: {
        workerPath: 'blob:worker', workerBlobURL: false, corePath: CORE_NAME, langPath: LANGUAGE_FOLDER,
        gzip: true, cacheMethod: 'none',
      },
    });
    // The reader only takes its core from one exact file when the name ends in "js".
    expect(CORE_NAME.endsWith('js')).toBe(true);
  });

  it('gives back tidy lines and the reader’s confidence, then stops the reader', async () => {
    const worker = fakeWorker('  GREEN   BASKET MART \n\n\r\nTOTAL    30.41\n', 90.6);
    const outcome = await readPhoto({ createWorker: async () => worker }, 'blob:worker', 'a picture');
    expect(outcome).toEqual({ lines: ['GREEN BASKET MART', 'TOTAL 30.41'], confidence: 91 });
    expect(worker.stopped).toBe(1);
  });

  it('reports a problem when the reader fails to read, and still stops it', async () => {
    const worker = fakeWorker('');
    worker.recognize = async () => {
      throw new Error('out of memory');
    };
    expect(await readPhoto({ createWorker: async () => worker }, 'blob:worker', 'a picture')).toEqual({ problem: 'failed' });
    expect(worker.stopped).toBe(1);
  });

  it('reports a problem when the reader cannot start', async () => {
    const tesseract: TesseractJs = { createWorker: async () => Promise.reject(new Error('no worker')) };
    expect(await readPhoto(tesseract, 'blob:worker', 'a picture')).toEqual({ problem: 'failed' });
  });

  it('does not wait for ever when the reader reports a failure but never finishes starting', async () => {
    // This is what the real reader does when its language file is bad: it
    // calls errorHandler and its own promise stays open.
    const tesseract: TesseractJs = {
      createWorker: (_language, _engine, options) => {
        (options.errorHandler as (error: unknown) => void)('initialization failed');
        return new Promise<TesseractWorker>(() => undefined);
      },
    };
    expect(await readPhoto(tesseract, 'blob:worker', 'a picture')).toEqual({ problem: 'failed' });
  });

  it('keeps an odd confidence inside 0 to 100', async () => {
    const read = async (confidence: number) => readPhoto({ createWorker: async () => fakeWorker('A 1.00', confidence) }, 'w', 'p');
    expect(await read(140)).toMatchObject({ confidence: 100 });
    expect(await read(-3)).toMatchObject({ confidence: 0 });
    expect(await read(Number.NaN)).toMatchObject({ confidence: 0 });
  });
});

describe('tidyLines', () => {
  it('drops empty lines, squeezes spaces, and caps how much is kept', () => {
    expect(tidyLines('a\n\n  b   c \r\n\t\n')).toEqual(['a', 'b c']);
    const many = tidyLines(Array.from({ length: MAX_LINES + 50 }, (_, i) => `line ${i}`).join('\n'));
    expect(many).toHaveLength(MAX_LINES);
    expect(tidyLines('x'.repeat(MAX_LINE_LENGTH + 80))[0]).toHaveLength(MAX_LINE_LENGTH);
  });
});

describe('what comes back from the hidden reader is checked before it is used', () => {
  it('accepts a list of short lines and a confidence', () => {
    expect(checkPhotoText(['TOTAL 5.00', 'Thank you'], 88.4)).toEqual({ lines: ['TOTAL 5.00', 'Thank you'], confidence: 88 });
    expect(checkPhotoText([], 0)).toEqual({ lines: [], confidence: 0 });
  });

  it('refuses anything else', () => {
    expect(checkPhotoText('TOTAL 5.00', 90)).toBeNull();
    expect(checkPhotoText([1, 2], 90)).toBeNull();
    expect(checkPhotoText([{ text: 'TOTAL' }], 90)).toBeNull();
    expect(checkPhotoText(['x'.repeat(MAX_LINE_LENGTH + 1)], 90)).toBeNull();
    expect(checkPhotoText(Array.from({ length: MAX_LINES + 1 }, () => 'a'), 90)).toBeNull();
    expect(checkPhotoText(['a'], '90')).toBeNull();
    expect(checkPhotoText(['a'], 101)).toBeNull();
    expect(checkPhotoText(['a'], Number.NaN)).toBeNull();
  });

  it('turns an unknown problem into "failed"', () => {
    expect(checkPhotoProblem('too-old')).toBe('too-old');
    expect(checkPhotoProblem('unreadable')).toBe('unreadable');
    expect(checkPhotoProblem('something else')).toBe('failed');
    expect(checkPhotoProblem(undefined)).toBe('failed');
  });
});

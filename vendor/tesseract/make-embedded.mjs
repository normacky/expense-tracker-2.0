// Wraps three files of the text reader so that the app's bundler can carry them.
//
// WHY: the reader needs a worker script, a core program and an English
// language file. The app's bundler can only carry JavaScript and JSON, and
// the reader must never download anything. So each file is stored inside a
// small JSON file: the two scripts as text, the language file as base64.
// Nothing about the files' contents is changed. README.md has the
// fingerprints, and a test (src/ocr/__tests__/vendor.test.ts) checks them.
//
// HOW TO RUN (only needed when moving to a new version):
//   npm pack tesseract.js@7.0.0 tesseract.js-core@7.0.0 @tesseract.js-data/eng@1.0.0
//   unpack the three .tgz files into one folder, then:
//   node vendor/tesseract/make-embedded.mjs <folder with the three unpacked packages>
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , from] = process.argv;
if (!from) {
  console.error('Give the folder that holds tesseract.js, tesseract.js-core and tesseract.js-data-eng.');
  process.exit(1);
}
const out = join(dirname(fileURLToPath(import.meta.url)), 'embedded');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

const files = [
  { from: 'tesseract.js/dist/worker.min.js', to: 'worker.json', as: 'text' },
  { from: 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js', to: 'core-simd-lstm.json', as: 'text' },
  { from: 'tesseract.js-data-eng/4.0.0_best_int/eng.traineddata.gz', to: 'eng.json', as: 'base64' },
];
for (const file of files) {
  const bytes = readFileSync(join(from, file.from));
  const wrapped = file.as === 'text' ? { source: bytes.toString('utf8') } : { gzBase64: bytes.toString('base64') };
  // A script must survive the trip into text and back, byte for byte.
  if (file.as === 'text' && !Buffer.from(wrapped.source, 'utf8').equals(bytes)) {
    throw new Error(`${file.from} is not plain UTF-8 text, so it cannot be stored as text.`);
  }
  writeFileSync(join(out, file.to), JSON.stringify(wrapped));
  console.log(`${sha(bytes)}  ${bytes.length} bytes  ${file.from} -> embedded/${file.to}`);
}

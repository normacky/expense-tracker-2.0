# Tesseract (a copy kept inside this repo)

These files read the text in a photo. The app uses them to read a receipt or
an invoice **on the phone**. The photo is sent nowhere, and nothing is
downloaded when the app runs.

They come from **Tesseract.js**, a web version of Tesseract, an open-source
text reader that has been around since the 1980s.

| File | What it is |
| --- | --- |
| `tesseract.min.js` | The small starter script. Copied unchanged. |
| `embedded/worker.json` | The worker script, stored as text inside a JSON file. |
| `embedded/core-simd-lstm.json` | The core program that does the reading, stored the same way. |
| `embedded/eng.json` | What English letters and digits look like, stored as base64. |
| `make-embedded.mjs` | The small script that made the three JSON files. |
| `LICENSE-*`, `*.LICENSE.txt` | Their licences. They let anyone use and share the files. |

## Why three files are wrapped in JSON

The reader normally **downloads** its worker, its core and its language file
from the internet the first time it runs. The app must never do that. The
app's bundler can only carry JavaScript and JSON, so each of the three is
stored inside a JSON file and handed to the reader from memory.
`src/ocr/read-photo.ts` holds the few lines that do the handing over and
refuse every other request.

Wrapping changes nothing inside the files. To check, unwrap one and compare
its fingerprint with the original's. A test does exactly that on every run:
`src/ocr/__tests__/vendor.test.ts`.

## Where they come from

Three packages from the npm registry, fetched on 27 Dec 2026:

| Package | Version | Licence | File used |
| --- | --- | --- | --- |
| `tesseract.js` | 7.0.0 | Apache 2.0 | `dist/tesseract.min.js`, `dist/worker.min.js` |
| `tesseract.js-core` | 7.0.0 | Apache 2.0 | `tesseract-core-simd-lstm.wasm.js` |
| `@tesseract.js-data/eng` | 1.0.0 | MIT, as the package states | `4.0.0_best_int/eng.traineddata.gz` |

Fingerprints (SHA-256) of the original files:

```
000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e  tesseract.min.js
576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d  worker.min.js
c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38  tesseract-core-simd-lstm.wasm.js
45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91  eng.traineddata.gz
```

And of the three packages as downloaded:

```
9a93bf51c3387f945d10a24bf8b3a4bf2e45c7c7161b8242aafbaf9d3c4b606a  tesseract.js-7.0.0.tgz
ba584355515eaff877552022853c0e71f2cb70466e759d1d6940484929718ee0  tesseract.js-core-7.0.0.tgz
c9bddf2e2f0a214ac7918f3f4a3caf45e09ce8674fe26662ae7787ac8927f7bb  tesseract.js-data-eng-1.0.0.tgz
```

## Why a copy, and why these choices

- **A copy** means the reader is all here. It is not an npm dependency, and
  it cannot change under the app.
- **One core, the "simd-lstm" one.** The package holds six. This one is the
  fastest that runs on phones from about 2021 on. An older phone is told
  plainly that it cannot read photos. Carrying all six would add about 25 MB.
- **English only.** The reader knows the letters and digits of English.
  Receipts in other scripts will not read well.

## What to know when changing it

- `src/ocr/read-photo.ts` is the only file that talks to the reader.
- The reader's own guide says it "does not support React Native". That is
  about running it directly in the app. Here it runs inside a hidden web
  view (`src/components/receipt-reader.tsx`), which is a web browser.
- Version 7.0.0 has a fault: handing it the language file as data makes it
  fail to start. That is why the app hands the file over by answering the
  reader's own download request from memory instead.
- If the reader fails while starting, its own promise never finishes.
  `readPhoto` ends the wait through the reader's `errorHandler`.
- To move to a new version, follow the steps at the top of
  `make-embedded.mjs`, then update the fingerprints here and in the test.

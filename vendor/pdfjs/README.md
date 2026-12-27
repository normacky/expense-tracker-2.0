# PDF.js (a copy kept inside this repo)

These two files read the text out of a PDF. They come from **PDF.js**, the
PDF reader that Mozilla makes for the Firefox browser. The app uses them to
read a PDF bank statement **on the phone**. Nothing is sent anywhere.

| File | What it is |
| --- | --- |
| `pdf.min.js` | The reader. |
| `pdf.worker.min.js` | The part that does the heavy work of decoding the file. |
| `LICENSE` | Their licence (Apache 2.0). It lets anyone use and share the files. |

## Where they come from

The npm package `pdfjs-dist`, version **3.11.174**, folder `legacy/build`.
They are copied here unchanged. To check that, compare their fingerprints:

```
sha256sum vendor/pdfjs/pdf.min.js vendor/pdfjs/pdf.worker.min.js
978fd1b2d134a98e98966186a97777bebf87d8e770dadab1ece3687e21a5aa6c  pdf.min.js
38cde5311957b86bc3669f93e7d2566de333a90055ed6635bef60d9bf00e96f2  pdf.worker.min.js
```

## Why a copy, and why this version

- **A copy** means updating the app needs no install step. A `git pull` is
  enough.
- **This version** is the last one built in the older file style that the
  app's bundler (Metro) can read. Newer versions use `import.meta`, which
  Metro cannot.

## One safety setting that must stay

Versions of PDF.js before 4.2.67 have a known hole (CVE-2024-4367): a
crafted PDF could run its own code while a font is being drawn. The app
closes it in two ways:

- `isEvalSupported: false` switches off the feature the hole needs. It is set
  in `src/pdf/extract-text.ts`, the only place the app calls PDF.js.
- The app never draws a page. It only reads the text.

The files also run inside a web view, a sealed box inside the app
(`src/components/pdf-reader.tsx`). Code in there cannot reach the app's
data. What comes back out of the box is checked before the app uses it
(`src/pdf/from-web-view.ts`).

**Do not remove `isEvalSupported: false`.**

## One line in `metro.config.js` goes with these files

PDF.js is also written to run on a computer, outside a browser, and there it
loads six tools that a phone does not have (`canvas`, `fs`, `http`, `https`,
`url`, `zlib`). The app never uses them. But the bundler stops if it cannot
find a file that code names. So `metro.config.js` tells it those six are
empty, and only when the request comes from this folder.

# Changelog


## 0.1.1 (2026-11-30)

- The reader now sets border-box sizing for everything inside it. On a page with no global border-box reset, text on plate pages (a front note's title page, the closing plate) sat right of center.

## 0.1.0 (2026-11-30)

First release, extracted from the reader behind books.garysheng.com.

- `PictureBookReader`, the React component, unchanged in behavior from the
  reader it was extracted from.
- `mountReader(element, props)`: a browser bundle with React and
  `react-pageflip` inside, as an ES module (`dist/mount.js`) and a classic
  script (`dist/mount.global.js`, `window.PictureBookReader`).
- `resolveAsset(kind, name)`: say where each art and audio file is fetched
  from, for files that are not plain paths under `assetBase`.
- `Book.closing: { quote?, quoteRef?, note[] }`. A book with no quotation shows
  no quotation line. `closingVerse`, `closingVerseRef` and `closingNote` still
  work.
- `Book.edition: { of, label }`. Reading events carry the label as `edition`.
- `reader.css` now styles the few layout classes it used to take from a host's
  Tailwind, with the same values, so a page without Tailwind renders the same.

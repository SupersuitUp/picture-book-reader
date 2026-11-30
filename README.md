# @supersuit/picture-book-reader

A page-turning, listen-along picture book reader. Give it a book manifest and
tell it where the book's art and narration live. It draws a two-page flip book
with:

- narration per page, with each word lit as it is spoken
- play, pause, four speeds, and continuous play that turns the pages
- deep links (`#12`, `#note`, `#end`), a page grid and a seek bar
- an optional front note page, and a closing plate
- reading events (what was read, heard and for how long), with no names in them
- a print hook, a share hook, and a "turn your phone sideways" hint

It ships two ways:

- **A React component**, `PictureBookReader`, for an app that has React.
- **A browser bundle**, `mountReader(element, props)`, with React and
  `react-pageflip` inside, for a static page with no build.

The package holds no books. Each host brings its own manifests and files.

## Install

```bash
pnpm add @supersuit/picture-book-reader react react-dom react-pageflip
```

React 19 or later. `react-pageflip` 2.x.

## Use it in React

```tsx
import { PictureBookReader, type Book } from "@supersuit/picture-book-reader";
import "@supersuit/picture-book-reader/reader.css";

const book: Book = {
  slug: "the-lighthouse",
  title: "The Lighthouse",
  subtitle: "A story about keeping watch",
  author: "A. Writer",
  shareHint: "Share this book",
  layout: "full-spread",
  spreads: [
    { n: 1, lines: ["The lamp was lit at dusk."] },
    { n: 2, lines: ["The keeper climbed the stairs."], pos: "top" },
  ],
  closing: { note: ["Thank you for reading."] },
  hasAudio: true,
};

export function Reader() {
  return <PictureBookReader book={book} assetBase="/books/the-lighthouse" />;
}
```

The component is a client component (the built file starts with `"use client"`).

## Use it on a static page (mountReader)

```html
<link rel="stylesheet" href="https://unpkg.com/@supersuit/picture-book-reader@0.1.0/dist/reader.css">
<div id="book"></div>
<script type="module">
  import { mountReader } from "https://unpkg.com/@supersuit/picture-book-reader@0.1.0/dist/mount.js";
  const book = JSON.parse(document.getElementById("manifest").textContent);
  const reader = mountReader(document.getElementById("book"), {
    book,
    assetBase: "/books/the-lighthouse",
  });
  // later: reader.update({ ...newProps }) or reader.unmount()
</script>
```

Serve the files yourself if you prefer: copy `dist/mount.js` (or
`dist/mount.global.js`) and `dist/reader.css` from the package.

`dist/mount.global.js` is a classic script. It sets `window.PictureBookReader`,
so `PictureBookReader.mountReader(element, props)` works with no module script.

`mountReader` takes the same props as the React component.

## Where the files are

By default every file is a path under `assetBase`:

| File | Address |
|---|---|
| Cover art | `<assetBase>/spreads/spread-00-cover.webp` |
| Spread art | `<assetBase>/spreads/spread-01.webp`, `spread-02.webp`, ... |
| Closing plate | `<assetBase>/spreads/spread-<N+1>.webp` (falls back to the cover) |
| Cover narration | `<assetBase>/audio/cover.mp3` |
| Front note narration | `<assetBase>/audio/front-note.mp3` |
| Spread narration | `<assetBase>/audio/spread-01.mp3`, ... |
| Closing narration | `<assetBase>/audio/end.mp3` |
| Word timings | the same names with `.timings.json` in place of `.mp3` |

When the files are not plain paths, pass `resolveAsset(kind, name)`. It
receives `"art"` or `"audio"` and the file name, and returns the address. It
wins over `assetBase`. For example, a key on every request:

```ts
mountReader(el, {
  book,
  resolveAsset: (kind, name) =>
    `/books/the-lighthouse/${kind === "art" ? "spreads" : "audio"}/${name}?lk=${key}`,
});
```

The reader re-reads the resolver only when the address it gives for the cover
changes, so an inline function is safe.

## The book manifest

The full type is `Book` in the type files. The fields most books set:

| Field | What it is |
|---|---|
| `slug`, `title`, `subtitle`, `author` | identity |
| `layout` | `"full-spread"` or `"art-and-text"` |
| `spreads` | `{ n, lines, pos? }` per page; `pos` places the caption on the art |
| `front` | optional note page after the cover (`kicker`, `lines`, `signature?`, `eyebrow?`, `link?`) |
| `closing` | `{ quote?, quoteRef?, note[] }`; no `quote` means no quotation line |
| `edition` | `{ of, label }` for a sister edition of another book |
| `hasAudio` | `false` hides the listen button and fetches no audio |
| `theme` | colors: `desk`, `deskGlow`, `paper`, `ink`, `gold`, `goldDeep`, `wisp` |
| `loop` | play forever, for a book with no ending |

`closingVerse`, `closingVerseRef` and `closingNote` still work as an alias for
`closing`. `closingOf(book)` returns the closing in its new shape.

Captions may mark `*emphasis*`; the reader draws it in italics.

## Reading events

Pass `onEvent` and the reader reports what a reader did. Leave it out and the
reader tracks nothing.

```ts
<PictureBookReader book={book} assetBase={base} onEvent={(e) => send(e)} />
```

Each event has `{ v: 1, type, book, edition?, session, at, spread }`. Types:
`opened`, `page_left` (with `dwell_ms`, `heard_s`, `clip_s`, `via`, `rate`),
`audio_started`, `audio_paused`, `speed_changed`, `deep_link`, `finished`,
`printed`, `closed`. `session` is a random id made when the page loads.
`edition` is the book's `edition.label`. No event carries a name, an email or
anything a person typed. The reader sends nothing over the network: where
events go is the host's choice.

## Other props

| Prop | What it does |
|---|---|
| `startAtSpread` | open at a spread (0 cover, `N+1` the closing plate) |
| `onSpreadChange(spread)` | the visible spread changed |
| `onFinished()` | first reach of the closing plate |
| `onShare()` | replaces the default share (copy the link, with no `#` position) |
| `onPrint()`, `printBusy` | show a print button; the host builds the file |
| `rotateHint` | the phone-sideways hint; default `true`, embeds pass `false` |
| `closingOrnament`, `endSlot`, `endPanel` | slots for a host's own flourishes |
| `externalAudioRef`, `startListening`, `continuousActive`, `onAdvance`, `showContinuousToggle`, `continuousOn`, `onToggleContinuous`, `nextUpTitle` | continuous play across several books |

## Styles

`reader.css` holds every style the reader needs, including the few layout
rules it once took from a host's Tailwind. It sets no rules on `html` or
`body`. The fonts come from two CSS variables, `--font-fraunces` (display) and
`--font-alegreya` (body), and fall back to Georgia.

Only one reader plays at a time on a page, and across same-origin tabs.

## Develop

```bash
pnpm install
pnpm check      # typecheck, build, test (the tests include the built bundle)
```

`check/` holds a browser check of the mount bundle (see `check/README.md`).

## Release

A version tag publishes through GitHub Actions with npm trusted publishing
(OIDC). No token is stored anywhere. Bump the version, add the CHANGELOG entry,
commit, then `git tag v<version> && git push origin v<version>`.

## License

MIT

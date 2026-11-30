# Browser check of the mount bundle

`flip-check.mjs` loads the BUILT `dist/mount.global.js` and `dist/mount.js` on
a static page (`page.html`) with a synthetic five-page book, and turns pages
in WebKit and Chromium at iPhone 15 size, portrait and landscape.

It taps next and previous DURING flips, screenshots after each tap, then waits
past the flip and screenshots the settled page. Each placeholder page is one
flat hue (`make-fixture.mjs`), so every settled frame is read by machine: the
art must be the hue of the page the counter names, with the reader's own
overlays (captions, controls, arrows) left out. A settled frame with a slice
of another page fails. Frames taken mid-flip may show two pages, and the
report shows they do.

Every file goes through `resolveAsset`, which adds a key (`?lk=check`); the
check fails on any art request without it, and on any page error.

```bash
pnpm build
PLAYWRIGHT_DIR=/path/with/node_modules/playwright \
CHROMIUM_PATH="/path/to/chromium" \
  pnpm check:browser
```

`PLAYWRIGHT_DIR` and `CHROMIUM_PATH` are optional. Screenshots and
`report.json` go to `check/out/`. The fixture is rebuilt into `check/fixture/`
on every run. Both folders are gitignored.

Playwright's WebKit paints nothing inside a CSS `filter` at a pixel density of
2 or 3. The reader drops that filter on touch devices, so the phone runs paint;
a blank book in a desktop-sized WebKit run at density 2 or 3 is that, not
missing art.

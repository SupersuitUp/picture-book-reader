// Writes check/fixture/: a synthetic five-spread book with flat-colored
// placeholder plates, one hue per page, so a screenshot can be read by
// machine: a SETTLED frame must hold one page's hue only. No real book's
// words or art. The folder is gitignored and rebuilt by every run.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "fixture");

// Hue per slot, far apart and far from the reader's gold (about 40 degrees).
export const HUES = { cover: 0, 1: 120, 2: 220, 3: 300, 4: 175, 5: 265, end: 85 };
export const N = 5;

const svg = (w, h, hue, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<rect width="${w}" height="${h}" fill="hsl(${hue} 85% 50%)"/>
<text x="${w / 2}" y="${h / 2}" font-family="Helvetica, Arial, sans-serif" font-size="${h / 3}" font-weight="700" fill="rgba(255,255,255,0.9)" text-anchor="middle" dominant-baseline="central">${label}</text>
</svg>`;

export function makeFixture() {
  mkdirSync(join(out, "spreads"), { recursive: true });
  writeFileSync(join(out, "spreads", "spread-00-cover.svg"), svg(480, 640, HUES.cover, "C"));
  for (let s = 1; s <= N; s++) {
    writeFileSync(join(out, "spreads", `spread-${String(s).padStart(2, "0")}.svg`), svg(960, 640, HUES[s], String(s)));
  }
  writeFileSync(join(out, "spreads", `spread-${String(N + 1).padStart(2, "0")}.svg`), svg(480, 640, HUES.end, "E"));
  const book = {
    slug: "flip-check",
    title: "Flip Check",
    subtitle: "Placeholder plates",
    author: "The check",
    shareHint: "",
    layout: "full-spread",
    hasAudio: false,
    spreads: Array.from({ length: N }, (_, i) => ({ n: i + 1, lines: [`Page ${i + 1}.`], pos: "bottom" })),
    closing: { note: ["The end of the check."] },
  };
  writeFileSync(join(out, "book.json"), JSON.stringify(book, null, 2));
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(makeFixture());

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bookGeometry } from "../src/geometry";
import {
  idlePrefetchTargetsFor,
  narrationTargets,
  prefetchTargetsFor,
} from "../src/narration-prefetch";

/**
 * Front matter: an optional text-only page between the cover and spread 1
 * (Gary, 2026-11-30: the second edition of "An Honest Primer on AI" opens on
 * "A note before you begin", as its legacy site does).
 *
 * The reader used to speak only in SPREADS (0 cover, 1..N, N+1 closing plate).
 * It now speaks in SLOTS (0 cover, 1..F front matter, F+1..F+N spreads,
 * F+N+1 closing plate), and a spread is slot - F. With F = 0 every function
 * must return exactly what the old spread math returned, so a book without
 * `front` cannot tell anything changed. The ORACLES below are the pre-change
 * helpers from BookReader.tsx, copied verbatim, and the first block pins the
 * new geometry against them over every page of books of several lengths.
 */

// ---- oracle: BookReader.tsx before front matter (e473489) ----
const lastPage = (n: number) => n * 2 + 1;
function spreadForPage(p: number, n: number): number {
  if (p <= 0) return 0;
  if (p >= lastPage(n)) return n + 1;
  return Math.min(n, Math.ceil(p / 2));
}
const pad2 = (n: number) => String(n).padStart(2, "0");
function coverSrc(assetBase: string) {
  return `${assetBase}/spreads/spread-00-cover.webp`;
}
function spreadSrc(assetBase: string, s: number) {
  return `${assetBase}/spreads/spread-${pad2(s)}.webp`;
}
function audioForSpread(s: number, n: number, assetBase: string): string {
  if (s <= 0) return `${assetBase}/audio/cover.mp3`;
  if (s > n) return `${assetBase}/audio/end.mp3`;
  return `${assetBase}/audio/spread-${pad2(s)}.mp3`;
}
function pageForHashOld(h: string, n: number): number {
  if (h === "end") return lastPage(n);
  const v = parseInt(h, 10);
  if (!Number.isFinite(v) || v < 1 || v > n) return 0;
  return v * 2 - 1;
}
function pageForValue(v: number, n: number): number {
  if (v <= 0) return 0;
  if (v >= n + 1) return lastPage(n);
  return v * 2 - 1;
}
function timingsForSpread(s: number, n: number, assetBase: string): string {
  if (s <= 0) return `${assetBase}/audio/cover.timings.json`;
  if (s > n) return `${assetBase}/audio/end.timings.json`;
  return `${assetBase}/audio/spread-${pad2(s)}.timings.json`;
}
function thumbForValue(v: number, n: number, assetBase: string): string {
  if (v <= 0) return coverSrc(assetBase);
  const s = v >= n + 1 ? n + 1 : v;
  return spreadSrc(assetBase, s);
}
function labelForValue(v: number, n: number): string {
  if (v <= 0) return "Cover";
  if (v >= n + 1) return "The end";
  return `Page ${v}`;
}
const oldHash = (s: number, n: number) => (s === 0 ? "" : s > n ? "#end" : `#${s}`);
const oldMediaTitle = (s: number, n: number) =>
  s <= 0 ? "Cover" : s > n ? "The End" : `Page ${s} of ${n}`;
const oldGridLabel = (v: number, n: number) => (v === 0 ? "Cover" : v === n + 1 ? "End" : String(v));
// ---- end oracle ----

const BASE = "/api/a/some-book";

describe("a book WITHOUT front matter is unchanged", () => {
  for (const n of [1, 2, 7, 12, 36, 113]) {
    const g = bookGeometry(n, false);
    it(`n=${n}: page, slot, spread, hash, audio, timings, thumbs and labels match the old math`, () => {
      expect(g.F).toBe(0);
      expect(g.N).toBe(n);
      expect(g.LAST_PAGE).toBe(lastPage(n));
      expect(g.SEEK_MAX).toBe(n + 1);
      for (let p = -1; p <= lastPage(n) + 2; p++) {
        const slot = g.slotForPage(p);
        expect(slot, `slot for page ${p}`).toBe(spreadForPage(p, n));
        expect(g.spreadForSlot(slot)).toBe(spreadForPage(p, n));
        expect(g.isFront(slot)).toBe(false);
      }
      for (let v = -1; v <= n + 3; v++) {
        expect(g.pageForSlot(v), `page for value ${v}`).toBe(pageForValue(v, n));
        expect(g.pageForSlot(g.slotForSpread(v))).toBe(pageForValue(v, n));
        expect(g.thumbForSlot(v, BASE)).toBe(thumbForValue(v, n, BASE));
        expect(g.labelForSlot(v)).toBe(labelForValue(v, n));
      }
      for (let s = 0; s <= n + 1; s++) {
        expect(g.audioForSlot(s, BASE)).toBe(audioForSpread(s, n, BASE));
        expect(g.timingsForSlot(s, BASE)).toBe(timingsForSpread(s, n, BASE));
        expect(g.hashForSlot(s)).toBe(oldHash(s, n));
        expect(g.mediaTitleForSlot(s)).toBe(oldMediaTitle(s, n));
        expect(g.gridLabelForSlot(s)).toBe(oldGridLabel(s, n));
        expect(g.narrationForSlot(s, BASE)).toEqual(narrationTargets(s, n, BASE));
        for (const listening of [true, false]) {
          for (const hasAudio of [true, false]) {
            const opts = { assetBase: BASE, hasAudio, listening };
            expect(g.prefetchTargetsForSlot(s, opts)).toEqual(
              prefetchTargetsFor({ spread: s, n, ...opts })
            );
            expect(g.idlePrefetchTargetsForSlot(s, opts)).toEqual(
              idlePrefetchTargetsFor({ spread: s, n, ...opts })
            );
          }
        }
      }
      for (const h of ["", "end", "note", "0", "1", String(n), String(n + 1), "x", "-3"]) {
        expect(g.pageForHash(h), `#${h}`).toBe(pageForHashOld(h, n));
      }
      expect(g.gridSlots(Array.from({ length: n }, (_, i) => i + 1))).toEqual([
        0,
        ...Array.from({ length: n }, (_, i) => i + 1),
        n + 1,
      ]);
    });
  }
});

describe("a book WITH front matter", () => {
  const n = 12;
  const g = bookGeometry(n, true);

  it("puts the note at slot 1, pages 1-2, and shifts every spread by one", () => {
    expect(g.F).toBe(1);
    expect(g.SEEK_MAX).toBe(n + 2);
    expect(g.LAST_PAGE).toBe(2 * (n + 1) + 1);
    expect(g.slotForPage(0)).toBe(0);
    expect(g.slotForPage(1)).toBe(1);
    expect(g.slotForPage(2)).toBe(1);
    expect(g.isFront(1)).toBe(true);
    expect(g.slotForPage(3)).toBe(2);
    expect(g.spreadForSlot(2)).toBe(1);
    expect(g.spreadForSlot(n + 1)).toBe(n);
    expect(g.slotForPage(g.LAST_PAGE)).toBe(n + 2);
    expect(g.spreadForSlot(n + 2)).toBe(n + 1);
    // the note is not a spread: nothing reports it as reading position
    expect(g.spreadForSlot(1)).toBe(0);
    expect(g.pageForSlot(1)).toBe(1);
    expect(g.pageForSlot(2)).toBe(3);
  });

  it("maps spread numbers (resume, startAtSpread, #N) onto the shifted slots", () => {
    expect(g.slotForSpread(0)).toBe(0);
    expect(g.slotForSpread(1)).toBe(2);
    expect(g.slotForSpread(n)).toBe(n + 1);
    expect(g.slotForSpread(n + 1)).toBe(n + 2);
    expect(g.pageForHash("1")).toBe(3); // #1 is still spread 1
    expect(g.pageForHash(String(n))).toBe(2 * (n + 1) - 1);
    expect(g.pageForHash("note")).toBe(1);
    expect(g.pageForHash("end")).toBe(g.LAST_PAGE);
    expect(g.pageForHash(String(n + 1))).toBe(0);
  });

  it("hashes the note as #note and spreads by their own number", () => {
    expect(g.hashForSlot(0)).toBe("");
    expect(g.hashForSlot(1)).toBe("#note");
    expect(g.hashForSlot(2)).toBe("#1");
    expect(g.hashForSlot(n + 1)).toBe(`#${n}`);
    expect(g.hashForSlot(n + 2)).toBe("#end");
  });

  it("narrates the note from audio/front-note.mp3, between cover and spread 1", () => {
    expect(g.audioForSlot(0, BASE)).toBe(`${BASE}/audio/cover.mp3`);
    expect(g.audioForSlot(1, BASE)).toBe(`${BASE}/audio/front-note.mp3`);
    expect(g.audioForSlot(2, BASE)).toBe(`${BASE}/audio/spread-01.mp3`);
    expect(g.audioForSlot(n + 2, BASE)).toBe(`${BASE}/audio/end.mp3`);
    const opts = { assetBase: BASE, hasAudio: true, listening: true };
    // listening on the cover warms the note; on the note, spread 1
    expect(g.prefetchTargetsForSlot(0, opts)?.audio).toBe(`${BASE}/audio/front-note.mp3`);
    expect(g.prefetchTargetsForSlot(1, opts)?.audio).toBe(`${BASE}/audio/spread-01.mp3`);
    expect(g.prefetchTargetsForSlot(n + 2, opts)).toBeNull();
    expect(
      g.idlePrefetchTargetsForSlot(1, { ...opts, listening: false })?.audio
    ).toBe(`${BASE}/audio/front-note.mp3`);
  });

  it("labels the note in the counter space, the grid and the seek preview", () => {
    expect(g.labelForSlot(1)).toBe("A note");
    expect(g.labelForSlot(2)).toBe("Page 1");
    expect(g.gridLabelForSlot(1)).toBe("Note");
    expect(g.gridLabelForSlot(2)).toBe("1");
    expect(g.gridLabelForSlot(n + 2)).toBe("End");
    expect(g.mediaTitleForSlot(1)).toBe("A note");
    expect(g.mediaTitleForSlot(2)).toBe(`Page 1 of ${n}`);
    // the note has no art of its own: its thumbnail is the cover
    expect(g.thumbForSlot(1, BASE)).toBe(`${BASE}/spreads/spread-00-cover.webp`);
    expect(g.thumbForSlot(2, BASE)).toBe(`${BASE}/spreads/spread-01.webp`);
    expect(g.thumbForSlot(n + 2, BASE)).toBe(`${BASE}/spreads/spread-${pad2(n + 1)}.webp`);
    expect(g.gridSlots(Array.from({ length: n }, (_, i) => i + 1))).toEqual([
      0,
      1,
      ...Array.from({ length: n }, (_, i) => i + 2),
      n + 2,
    ]);
  });
});

// The app's own test of one book's approved front note stays in that app.

describe("the flipbook keeps disableFlipByClick and forwards link taps only for a book with a link", () => {
  const src = readFileSync(
    join(__dirname, "../src/BookReader.tsx"),
    "utf8"
  );
  it("still disables flip-by-click", () => {
    expect(src).toMatch(/disableFlipByClick=\{true\}/);
  });
  it("forwards clicks on a/button targets only when the book's front note has a link", () => {
    expect(src).toMatch(/clickEventForward=\{!!book\.front\?\.link\}/);
  });
});

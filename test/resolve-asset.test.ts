import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assetsAt, type AssetResolver } from "../src/assets";
import { bookGeometry, coverSrc, spreadSrc } from "../src/geometry";
import {
  idlePrefetchTargetsFor,
  narrationTargets,
  prefetchTargetsFor,
} from "../src/narration-prefetch";

/**
 * resolveAsset(kind, name): where each art and audio file is fetched from.
 *
 * A host whose files are not plain paths under one base (the Continental Works
 * library adds an `?lk=` audio key to every request; another host may sign each
 * file) passes a resolver. String concatenation on `assetBase` could not say
 * that. `assetBase` stays the default, and with it every address is exactly
 * what it was.
 */

const KEY = "k3y";
// The library's shape: same folders, a key on every request.
const lk: AssetResolver = (kind, name) =>
  `https://library.example/books/primer/${kind === "art" ? "spreads" : "audio"}/${name}?lk=${KEY}`;

const want = (folder: string, name: string) =>
  `https://library.example/books/primer/${folder}/${name}?lk=${KEY}`;

describe("assetsAt(assetBase), the default resolver", () => {
  it("is the old concatenation, file for file", () => {
    const r = assetsAt("/b/x");
    expect(r("art", "spread-00-cover.webp")).toBe("/b/x/spreads/spread-00-cover.webp");
    expect(r("audio", "cover.mp3")).toBe("/b/x/audio/cover.mp3");
    expect(r("audio", "spread-03.timings.json")).toBe("/b/x/audio/spread-03.timings.json");
  });
});

describe("a query-string resolver gives the right address for every file the reader requests", () => {
  const N = 3;

  it("the cover, each spread and the closing plate", () => {
    expect(coverSrc(lk)).toBe(want("spreads", "spread-00-cover.webp"));
    expect(spreadSrc(lk, 1)).toBe(want("spreads", "spread-01.webp"));
    expect(spreadSrc(lk, N)).toBe(want("spreads", "spread-03.webp"));
    expect(spreadSrc(lk, N + 1)).toBe(want("spreads", "spread-04.webp"));
  });

  for (const hasFront of [false, true]) {
    it(`audio and timings for every slot, ${hasFront ? "with" : "without"} a front note`, () => {
      const g = bookGeometry(N, hasFront);
      expect(g.audioForSlot(0, lk)).toBe(want("audio", "cover.mp3"));
      expect(g.timingsForSlot(0, lk)).toBe(want("audio", "cover.timings.json"));
      if (hasFront) {
        expect(g.audioForSlot(1, lk)).toBe(want("audio", "front-note.mp3"));
        expect(g.timingsForSlot(1, lk)).toBe(want("audio", "front-note.timings.json"));
      }
      for (let s = 1; s <= N; s++) {
        const v = g.slotForSpread(s);
        const nn = String(s).padStart(2, "0");
        expect(g.audioForSlot(v, lk)).toBe(want("audio", `spread-${nn}.mp3`));
        expect(g.timingsForSlot(v, lk)).toBe(want("audio", `spread-${nn}.timings.json`));
        expect(g.narrationForSlot(v, lk)).toEqual({
          audio: want("audio", `spread-${nn}.mp3`),
          timings: want("audio", `spread-${nn}.timings.json`),
        });
        expect(g.thumbForSlot(v, lk)).toBe(want("spreads", `spread-${nn}.webp`));
      }
      expect(g.audioForSlot(g.SEEK_MAX, lk)).toBe(want("audio", "end.mp3"));
      expect(g.timingsForSlot(g.SEEK_MAX, lk)).toBe(want("audio", "end.timings.json"));
      expect(g.thumbForSlot(0, lk)).toBe(want("spreads", "spread-00-cover.webp"));
      // prefetch warms the same addresses the audio element will ask for
      expect(g.prefetchTargetsForSlot(0, { assetBase: lk, hasAudio: true, listening: true })).toEqual(
        g.narrationForSlot(1, lk)
      );
      expect(
        g.idlePrefetchTargetsForSlot(g.SEEK_MAX, { assetBase: lk, hasAudio: true, listening: false })
      ).toEqual({ audio: want("audio", "end.mp3"), timings: want("audio", "end.timings.json") });
    });
  }

  it("the pure narration helpers take a resolver too", () => {
    expect(narrationTargets(2, N, lk)).toEqual({
      audio: want("audio", "spread-02.mp3"),
      timings: want("audio", "spread-02.timings.json"),
    });
    expect(prefetchTargetsFor({ spread: 1, n: N, assetBase: lk, hasAudio: true, listening: true })).toEqual(
      narrationTargets(2, N, lk)
    );
    expect(idlePrefetchTargetsFor({ spread: 0, n: N, assetBase: lk, hasAudio: true, listening: false })).toEqual(
      narrationTargets(0, N, lk)
    );
  });
});

describe("the reader builds no asset address by hand", () => {
  // Every address goes through the resolver, so a host's key or signature can
  // never be skipped by one forgotten template string.
  for (const file of ["BookReader.tsx", "geometry.ts", "narration-prefetch.ts"]) {
    it(`${file} has no \`\${assetBase}/...\` concatenation`, () => {
      const src = readFileSync(join(__dirname, "../src", file), "utf8");
      expect(src).not.toMatch(/\$\{assetBase\}\//);
      expect(src).not.toMatch(/assetBase\s*\+\s*["'`]\//);
    });
  }
});

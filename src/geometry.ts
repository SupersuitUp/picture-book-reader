/**
 * Page geometry: which flipbook page shows what, and what every surface calls it.
 *
 * PURE and DOM-free, so it is tested without a browser (front-matter.test.ts).
 *
 * The reader speaks in SLOTS, one per opening of the book:
 *
 *   0            the cover (flipbook page 0, alone on the right)
 *   1..F         front matter: the optional text-only note (`book.front`)
 *   F+1..F+N     the story spreads, spread s at slot s + F
 *   F+N+1        the closing plate (SEEK_MAX)
 *
 * Flipbook page p shows slot ceil(p/2); slot v starts at page 2v-1. The counter,
 * the scrubber, the grid, the hash, the narration and the media session all go
 * through here, so they always agree with each other.
 *
 * A SPREAD NUMBER is still what the outside world speaks: `#12`, resume
 * positions, `startAtSpread`, `onSpreadChange`, karaoke lines and spread art all
 * mean spread 12, never slot 12. The front note is not a spread: `spreadForSlot`
 * gives it 0, like the cover, so it is never saved as a reading position and has
 * no spread art or caption timings.
 *
 * WITH F = 0 EVERY FUNCTION RETURNS WHAT THE OLD SPREAD MATH RETURNED. A book with
 * no `front` must not be able to tell this module exists; front-matter.test.ts
 * pins that against the pre-change helpers, copied verbatim, page by page.
 *
 * Ported from the legacy honestaibook.com reader's `geometry()` (2026-11-29),
 * which is where a front-note slot first worked.
 */

import {
  idlePrefetchTargetsFor,
  narrationTargets,
  prefetchTargetsFor,
  type NarrationTargets,
} from "./narration-prefetch";
import { toResolver, type AssetSource } from "./assets";

export const pad2 = (n: number) => String(n).padStart(2, "0");

/** The cover's art. `assets` is a base path (the old `assetBase`) or a resolver. */
export function coverSrc(assets: AssetSource) {
  return toResolver(assets)("art", "spread-00-cover.webp");
}
/** Spread `s`'s art; spread N+1 is the closing plate. */
export function spreadSrc(assets: AssetSource, s: number) {
  return toResolver(assets)("art", `spread-${pad2(s)}.webp`);
}

/** The front note's narration clip, audio `front-note.mp3`. */
export const FRONT_NOTE_CLIP = "front-note";

type PrefetchOpts = { assetBase: AssetSource; hasAudio: boolean; listening: boolean };

export type BookGeometry = ReturnType<typeof bookGeometry>;

export function bookGeometry(n: number, hasFront: boolean) {
  const F = hasFront ? 1 : 0;
  const N = n;
  const SEEK_MAX = F + N + 1;
  const LAST_PAGE = (F + N) * 2 + 1;

  const isFront = (v: number) => F > 0 && v >= 1 && v <= F;
  const slotForPage = (p: number) => {
    if (p <= 0) return 0;
    if (p >= LAST_PAGE) return SEEK_MAX;
    return Math.min(F + N, Math.ceil(p / 2));
  };
  const pageForSlot = (v: number) => {
    if (v <= 0) return 0;
    if (v >= SEEK_MAX) return LAST_PAGE;
    return v * 2 - 1;
  };
  /** 0 for the cover AND the front note, 1..N for a spread, N+1 for the plate */
  const spreadForSlot = (v: number) => {
    if (v <= 0 || isFront(v)) return 0;
    if (v >= SEEK_MAX) return N + 1;
    return v - F;
  };
  /** a spread number (0 cover, 1..N, N+1 plate) to its slot */
  const slotForSpread = (s: number) => {
    if (s <= 0) return 0;
    if (s > N) return SEEK_MAX;
    return s + F;
  };

  /** narration clip basename for a slot: cover, front-note, spread-NN, end */
  const clipFor = (v: number) => {
    if (v <= 0) return "cover";
    if (isFront(v)) return FRONT_NOTE_CLIP;
    if (v >= SEEK_MAX) return "end";
    return `spread-${pad2(v - F)}`;
  };
  const audioForSlot = (v: number, assets: AssetSource) =>
    toResolver(assets)("audio", `${clipFor(v)}.mp3`);
  const timingsForSlot = (v: number, assets: AssetSource) =>
    toResolver(assets)("audio", `${clipFor(v)}.timings.json`);
  const narrationForSlot = (v: number, assetBase: AssetSource): NarrationTargets =>
    F === 0
      ? narrationTargets(v, N, assetBase)
      : { audio: audioForSlot(v, assetBase), timings: timingsForSlot(v, assetBase) };

  /** what to warm while `v` PLAYS: the next slot's clip, none past the plate */
  const prefetchTargetsForSlot = (v: number, o: PrefetchOpts): NarrationTargets | null => {
    if (F === 0) return prefetchTargetsFor({ spread: v, n: N, ...o });
    if (!o.hasAudio || !o.listening || !o.assetBase) return null;
    if (!Number.isFinite(v)) return null;
    const next = Math.floor(v) + 1;
    return next <= SEEK_MAX ? narrationForSlot(next, o.assetBase) : null;
  };
  /** what to warm while the reader SITS on `v` and is not listening */
  const idlePrefetchTargetsForSlot = (v: number, o: PrefetchOpts): NarrationTargets | null => {
    if (F === 0) return idlePrefetchTargetsFor({ spread: v, n: N, ...o });
    if (!o.hasAudio || o.listening || !o.assetBase) return null;
    if (!Number.isFinite(v)) return null;
    const s = Math.floor(v);
    if (s < 0 || s > SEEK_MAX) return null;
    return narrationForSlot(s, o.assetBase);
  };

  /** the note has no art of its own, so its thumbnail is the cover */
  const thumbForSlot = (v: number, assetBase: AssetSource) => {
    if (v <= 0 || isFront(v)) return coverSrc(assetBase);
    return spreadSrc(assetBase, spreadForSlot(v));
  };
  /** seek preview + aria-valuetext */
  const labelForSlot = (v: number) => {
    if (v <= 0) return "Cover";
    if (isFront(v)) return "A note";
    if (v >= SEEK_MAX) return "The end";
    return `Page ${v - F}`;
  };
  const gridLabelForSlot = (v: number) => {
    if (v === 0) return "Cover";
    if (isFront(v)) return "Note";
    if (v === SEEK_MAX) return "End";
    return String(v - F);
  };
  const mediaTitleForSlot = (v: number) => {
    if (v <= 0) return "Cover";
    if (isFront(v)) return "A note";
    if (v >= SEEK_MAX) return "The End";
    return `Page ${v - F} of ${N}`;
  };
  /** the grid's tiles: cover, the note, each spread (by its own `n`), the plate */
  const gridSlots = (spreadNumbers: number[]) => [
    0,
    ...Array.from({ length: F }, (_, i) => i + 1),
    ...spreadNumbers.map((s) => s + F),
    SEEK_MAX,
  ];

  /** #12 -> spread 12; #note -> the front note; #end -> closing plate; "" cover */
  const hashForSlot = (v: number) => {
    if (v <= 0) return "";
    if (isFront(v)) return "#note";
    if (v >= SEEK_MAX) return "#end";
    return `#${v - F}`;
  };
  /** the flipbook page a hash (without its `#`) points at; 0 when it names nothing */
  const pageForHash = (h: string) => {
    if (h === "end") return LAST_PAGE;
    if (h === "note" && F) return 1;
    const v = parseInt(h, 10);
    if (!Number.isFinite(v) || v < 1 || v > N) return 0;
    return pageForSlot(v + F);
  };

  return {
    F,
    N,
    SEEK_MAX,
    LAST_PAGE,
    isFront,
    slotForPage,
    pageForSlot,
    spreadForSlot,
    slotForSpread,
    audioForSlot,
    timingsForSlot,
    narrationForSlot,
    prefetchTargetsForSlot,
    idlePrefetchTargetsForSlot,
    thumbForSlot,
    labelForSlot,
    gridLabelForSlot,
    mediaTitleForSlot,
    gridSlots,
    hashForSlot,
    pageForHash,
  };
}

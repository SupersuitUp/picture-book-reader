import { describe, expect, it } from "vitest";
import {
  ART_WINDOW_AHEAD,
  ART_WINDOW_BACK,
  spreadArtWindow,
} from "../src/art-window";

// The lag (Gary, 2026-08-20): "the playback feels very jagged. It takes many seconds
// after the page already flips for the audio to play."
//
// Measured on the live reader, Chrome, Slow 4G, cold cache: opening a book fired 59
// spread-image requests at once (the flipbook mounts every page and stacks them, so
// `loading="lazy"` counts them all as visible), and the plates average 400-560KB —
// 23-28MB of art requested before a page was turned. The first clip took 6942ms to
// start and then rebuffered six times. Holding the far art back, same code, same
// connection: 785ms and no stall at all.

describe("spreadArtWindow", () => {
  it("loads the spread the reader is on, plus a little either side", () => {
    expect(spreadArtWindow(10, 36)).toEqual([8, 9, 10, 11, 12, 13]);
  });

  it("does not ask for the whole book", () => {
    // The regression this file exists to prevent: 63 spreads is ~27MB, and narration
    // has to share the link with it.
    expect(spreadArtWindow(1, 63)).toHaveLength(ART_WINDOW_BACK + ART_WINDOW_AHEAD + 1 - 2);
    expect(spreadArtWindow(30, 63).length).toBeLessThan(10);
  });

  it("reaches far enough ahead to cover a flip already in progress", () => {
    // onFlip lands on the new page and the window moves then; the next turn must
    // already have its art, so ahead > 1.
    expect(ART_WINDOW_AHEAD).toBeGreaterThan(1);
    expect(spreadArtWindow(5, 36)).toContain(5 + ART_WINDOW_AHEAD);
  });

  it("keeps art behind the reader, because flipping back is one gesture", () => {
    expect(ART_WINDOW_BACK).toBeGreaterThan(0);
    expect(spreadArtWindow(20, 36)).toContain(20 - ART_WINDOW_BACK);
  });

  it("clamps to real spreads at both ends", () => {
    // 0 is the cover and n+1 the closing plate; both are single elements the reader
    // renders with a src of their own, and two images are not a flood.
    expect(spreadArtWindow(0, 4)).toEqual([1, 2, 3]);
    expect(spreadArtWindow(4, 4)).toEqual([2, 3, 4]);
    expect(spreadArtWindow(5, 4)).toEqual([3, 4]);
  });

  it("covers a short book entirely, so nothing regresses for one", () => {
    expect(spreadArtWindow(2, 3)).toEqual([1, 2, 3]);
  });

  it("refuses nonsense instead of building a garbage range", () => {
    expect(spreadArtWindow(NaN, 36)).toEqual([]);
    expect(spreadArtWindow(1, 0)).toEqual([]);
  });
});

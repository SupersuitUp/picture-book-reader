import { describe, it, expect } from "vitest";
import {
  buildKaraokeLines,
  activeLineIndex,
} from "../src/karaoke";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Karaoke must not flash the OUTGOING spread's first line when the reader
 * advances to the next spread.
 *
 * Gary caught this on The Power of Obeying: "before it flips to the next line of
 * karaoke text of the next spread, it re-shows the first karaoke text of the
 * current spread."
 *
 * The mechanism is pure staleness across a clip change. `kl` (WHICH WORDS) is
 * fetched over the network per spread, while `t` (WHERE IN THE AUDIO) comes from
 * the audio element and resets to ~0 the instant the new clip loads. For the few
 * frames between those two events, the hook holds the OLD spread's lines and the
 * NEW spread's time, and `activeLineIndex(oldLines, ~0)` correctly returns 0 —
 * lighting up line 1 of the spread the reader has just left.
 *
 * The fix is in useKaraoke: clear BOTH pieces of state synchronously when the
 * clip changes, before the fetch. These tests pin the two halves of that.
 */

const SRC = join(
  __dirname,
  "../src/useKaraoke.ts"
);

const words = (spec: [string, number, number][]) =>
  spec.map(([w, s, e]) => ({ w, s, e }));

describe("karaoke across a spread change", () => {
  it("reproduces the stale-lines flash that the fix prevents", () => {
    // The outgoing spread's lines, still in state while the new clip loads.
    const outgoing = buildKaraokeLines(
      ["First line of the spread we are leaving.", "Second line."],
      words([
        ["First", 0.1, 0.4],
        ["line", 0.4, 0.7],
        ["of", 0.7, 0.8],
        ["the", 0.8, 0.9],
        ["spread", 0.9, 1.2],
        ["we", 1.2, 1.3],
        ["are", 1.3, 1.5],
        ["leaving.", 1.5, 1.9],
        ["Second", 2.0, 2.4],
        ["line.", 2.4, 2.8],
      ])
    );
    // The new clip has started, so currentTime is near zero again.
    // With stale lines still held, line 0 of the OLD spread lights up.
    expect(activeLineIndex(outgoing, 0.15)).toBe(0);
    // ...and with the lines cleared, there is nothing to show. That is the fix.
    expect(activeLineIndex([], 0.15)).toBe(-1);
  });

  it("a leftover end-of-clip time would land mid-way into the new spread", () => {
    // Why clearing `t` matters as much as clearing `kl`: if the new spread's
    // lines arrived while `t` still held the old clip's final timestamp, the
    // first frame would jump straight to a later line instead of the opening.
    const incoming = buildKaraokeLines(
      ["Opening line of the new spread.", "A later line.", "The last line."],
      words([
        ["Opening", 0.1, 0.5],
        ["line", 0.5, 0.8],
        ["of", 0.8, 0.9],
        ["the", 0.9, 1.0],
        ["new", 1.0, 1.2],
        ["spread.", 1.2, 1.6],
        ["A", 5.0, 5.1],
        ["later", 5.1, 5.4],
        ["line.", 5.4, 5.8],
        ["The", 9.0, 9.2],
        ["last", 9.2, 9.5],
        ["line.", 9.5, 9.9],
      ])
    );
    expect(activeLineIndex(incoming, 9.4)).toBe(2); // stale time -> wrong line
    expect(activeLineIndex(incoming, 0.0)).toBe(-1); // reset time -> hold
    expect(activeLineIndex(incoming, 0.2)).toBe(0); // then the real opening
  });

  it("useKaraoke clears BOTH lines and time before fetching a new clip", () => {
    // A behavioural test would need a DOM, an audio element and a fetch mock.
    // The invariant that actually prevents the bug is narrower and worth
    // pinning directly: the reset happens BEFORE the early return, so it runs
    // on every clip change and not only when karaoke switches off.
    const src = readFileSync(SRC, "utf8");
    const effect = src.slice(src.indexOf("// fetch the timings for this spread"));
    const resetKl = effect.indexOf("setKl([])");
    const resetT = effect.indexOf("setT(0)");
    const earlyReturn = effect.indexOf("if (!enabled || !timingsUrl)");
    expect(resetKl).toBeGreaterThan(-1);
    expect(resetT).toBeGreaterThan(-1);
    expect(resetKl).toBeLessThan(earlyReturn);
    expect(resetT).toBeLessThan(earlyReturn);
  });
});

/**
 * The static caption must not flicker back in at every page flip.
 *
 * Gary, 2026-08-01: "the non-karaoke caption flickers into visibility every time
 * the page flips." The stage class `.pbr-stage.is-karaoke` is what hides
 * `.page-caption`, and it was driven by `active` — "a line is on screen right
 * now" — rather than by "karaoke mode is on". `active` is false at the head of
 * every clip (before the first word's timestamp) and again while the next
 * spread's timings are fetched, so the class dropped, the caption faded up over
 * its 180ms transition, and the incoming line hid it again.
 */
describe("static caption visibility across a page flip", () => {
  const hookSrc = readFileSync(SRC, "utf8");
  const readerSrc = readFileSync(
    join(__dirname, "../src/BookReader.tsx"),
    "utf8"
  );

  it("the hook exposes a sticky mode distinct from per-line active", () => {
    expect(hookSrc).toMatch(/mode:\s*enabled && everHadLines/);
    expect(hookSrc).toMatch(/active:\s*enabled && kl\.length > 0 && li >= 0/);
  });

  it("the stage class follows mode, never the per-line flag", () => {
    // This is the assertion that actually prevents the flicker returning.
    expect(readerSrc).toContain('karaoke.mode ? " is-karaoke" : ""');
    expect(readerSrc).not.toContain('karaoke.active ? " is-karaoke" : ""');
  });

  it("mode resets when listening stops, so the caption comes back", () => {
    expect(hookSrc).toMatch(/if \(!enabled\) setEverHadLines\(false\)/);
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  engagesOn,
  initiallyEngaged,
  type EngagementSignal,
} from "../src/engagement";

// A book nobody has started shows clean art: no control strip, no arrows
// (Gary, 2026-08-07). Chrome mounts on the first engagement with THAT book,
// so a page hosting several embeds never shows chrome on untouched books.
// These pin the arrival cases where the reader is ALREADY engaged and the
// strip must be there from the first frame.
describe("initiallyEngaged", () => {
  it("cold open at the cover arrives unengaged (clean art)", () => {
    expect(initiallyEngaged({})).toBe(false);
  });

  it("a continuous-session swap arrives narrating, so engaged", () => {
    expect(initiallyEngaged({ startListening: true })).toBe(true);
  });

  it("resuming a partly read book arrives engaged", () => {
    expect(initiallyEngaged({ startAtSpread: 4 })).toBe(true);
  });

  it("startAtSpread 0 means the cover, which is not engagement", () => {
    expect(initiallyEngaged({ startAtSpread: 0, startListening: false })).toBe(
      false
    );
  });
});


// The share button lives in the control strip, so whatever gates the strip gates
// SHARING. Before 2026-09-02 the only cover-level control was play, which made
// starting the narration the way to reach share. Gary: "it's weird that in order
// to see the share buttons on bottom of a book I have to start listening."
describe("engagesOn", () => {
  const ENGAGING: EngagementSignal[] = [
    "play",
    "flip",
    "deep-link",
    "hash-edit",
    "resume",
    "tap",
  ];

  it.each(ENGAGING)("%s engages", (signal) => {
    expect(engagesOn(signal)).toBe(true);
  });

  // The one that must stay false. A pointer crossing a page of embedded books
  // would otherwise light up the chrome on every book it passed over, which is
  // the exact noise the clean-art rule exists to prevent — and it would make
  // desktop behave differently from touch for no visible reason.
  it("hover does NOT engage", () => {
    expect(engagesOn("hover")).toBe(false);
  });

  it("a tap engages without being a play or a page turn", () => {
    // The point of the fix: reaching the controls must not require starting
    // audio or leaving the cover.
    expect(engagesOn("tap")).toBe(true);
  });
});

// The rule above is only worth anything if the component actually calls it on a
// tap. This pins the wiring, since there is no DOM test environment here.
describe("BookReader wires tap-to-engage", () => {
  const SRC = readFileSync(
    path.resolve(
      __dirname,
      "../src/BookReader.tsx"
    ),
    "utf8"
  );

  it("the book surface engages on pointerdown", () => {
    expect(SRC).toContain('onPointerDown={() => { if (engagesOn("tap")) engage(); }}');
  });

  it("does NOT engage on pointerenter, which would defeat the clean-art rule", () => {
    expect(SRC).not.toMatch(/onPointerEnter=\{\(\) => \{? ?if \(engagesOn/);
  });
});

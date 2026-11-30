import { describe, expect, it } from "vitest";
import {
  buildKaraokeLines,
  activeLineIndex,
  activeWordIndex,
  toOneLiners,
  type WordSpan,
} from "../src/karaoke";

/** Build spans for a sentence at a steady 1 word/sec, starting at `from`. */
const spans = (text: string, from = 0): WordSpan[] =>
  text.split(/\s+/).map((w, i) => ({ w, s: from + i, e: from + i + 0.8 }));

// The real shape: spread 4 of Our God of Miracles Lives has three caption lines.
const LINES = [
  "We are going to walk the whole book.",
  "Not the lessons. Not the symbols.",
  "God really did that.",
];
const WORDS = spans(LINES.join(" "));

describe("buildKaraokeLines", () => {
  it("claims each line's words in order", () => {
    const kl = buildKaraokeLines(LINES, WORDS);
    // "Not the lessons. Not the symbols." is TWO units: read-along splits sentences
    expect(kl.map((l) => l.words.length)).toEqual([8, 3, 3, 4]);
    expect(kl[3].words.map((w) => w.w)).toEqual(["God", "really", "did", "that."]);
  });

  it("gives each line a start and end from its own words", () => {
    const kl = buildKaraokeLines(LINES, WORDS);
    expect(kl[0].start).toBe(0);
    expect(kl[1].start).toBe(8);
    expect(kl[3].end).toBeCloseTo(17.8, 3);
  });

  it("returns nothing when there are no timings, which is the off switch", () => {
    expect(buildKaraokeLines(LINES, [])).toEqual([]);
    expect(buildKaraokeLines([], WORDS)).toEqual([]);
  });

  it("degrades instead of throwing when captions drift from the audio", () => {
    // caption edited to add a fourth line without re-narrating
    const kl = buildKaraokeLines([...LINES, "An extra line nobody recorded."], WORDS);
    expect(kl.length).toBe(4); // the unrecorded line is simply absent
    expect(() => buildKaraokeLines(LINES, WORDS.slice(0, 3))).not.toThrow();
  });
});

describe("activeLineIndex", () => {
  const kl = buildKaraokeLines(LINES, WORDS);

  it("is -1 before the first word so the opening frame holds", () => {
    expect(activeLineIndex(kl, -1)).toBe(-1);
  });

  it("tracks the spoken line", () => {
    expect(activeLineIndex(kl, 0)).toBe(0);
    expect(activeLineIndex(kl, 7.9)).toBe(0);
    expect(activeLineIndex(kl, 8)).toBe(1);   // "Not the lessons."
    expect(activeLineIndex(kl, 11)).toBe(2);  // "Not the symbols."
    expect(activeLineIndex(kl, 14)).toBe(3);  // "God really did that."
  });

  it("holds the last line through the gap rather than flashing empty", () => {
    // 7.8 is after line 0's last word ends and before line 1 begins
    expect(activeLineIndex(kl, 7.85)).toBe(0);
  });

  it("holds the final line past the end of the clip", () => {
    expect(activeLineIndex(kl, 999)).toBe(3);
  });
});

describe("activeWordIndex", () => {
  const kl = buildKaraokeLines(LINES, WORDS);

  it("advances word by word", () => {
    expect(activeWordIndex(kl[0], 0)).toBe(0);
    expect(activeWordIndex(kl[0], 2.5)).toBe(2);
    expect(activeWordIndex(kl[0], 7)).toBe(7);
  });

  it("keeps a word lit through the gap before the next", () => {
    expect(activeWordIndex(kl[0], 0.9)).toBe(0); // after 'We' ends, before 'are'
  });

  it("is -1 before the line starts, and safe on an undefined line", () => {
    expect(activeWordIndex(kl[1], 0)).toBe(-1);
    expect(activeWordIndex(undefined, 5)).toBe(-1);
  });
});

/**
 * Read-along units are SENTENCES, not caption paragraphs. A paragraph that wraps
 * to three lines and then to one visibly shoves the artwork up and down the page,
 * so the units are kept short and the slot is a fixed height.
 */
describe("units are sentences", () => {
  it("splits a multi-sentence caption line into separate units", () => {
    const line = "You already know the move. Somebody says God held up a sea.";
    const kl = buildKaraokeLines([line], spans(line));
    expect(kl.length).toBe(2);
    expect(kl[0].words.map((w) => w.w).join(" ")).toBe("You already know the move.");
    expect(kl[1].words.map((w) => w.w).join(" ")).toBe("Somebody says God held up a sea.");
  });

  it("breaks long sentences so EVERY unit fits one line", () => {
    const long =
      "That reflex is a habit. Somebody taught it to you, and you have run it ever since without being asked to.";
    const kl = buildKaraokeLines([long], spans(long));
    // the second sentence is too long for one line, so it splits further
    expect(kl.length).toBeGreaterThan(2);
    for (const u of kl) {
      const text = u.words.map((w) => w.w).join(" ");
      expect(text.length, text).toBeLessThanOrEqual(46);
    }
  });

  it("never returns a chunk longer than the cap, for any caption in the book", () => {
    const captions = [
      "Somebody says God held up a sea, and something in you goes looking for the exit.",
      "He made light out of nothing and a man out of dirt.",
      "And the iron floated.",
      "They put Daniel in the pit and sealed it, and the king could not eat or sleep all night.",
    ];
    for (const c of captions) {
      for (const chunk of toOneLiners(c)) {
        expect(chunk.length, chunk).toBeLessThanOrEqual(46);
      }
    }
  });

  it("prefers to break at a clause boundary", () => {
    const out = toOneLiners("Somebody taught it to you, and you have run it ever since.");
    expect(out[0].endsWith(",")).toBe(true);
  });

  it("handles question and exclamation marks", () => {
    const line = "Is anything too hard for the LORD? She had the baby!";
    const kl = buildKaraokeLines([line], spans(line));
    expect(kl.length).toBe(2);
  });

  it("still assigns words in order across the whole caption", () => {
    const l = ["One two. Three four.", "Five six."];
    const kl = buildKaraokeLines(l, spans(l.join(" ")));
    expect(kl.flatMap((u) => u.words.map((w) => w.w))).toEqual(
      ["One", "two.", "Three", "four.", "Five", "six."]
    );
  });
});

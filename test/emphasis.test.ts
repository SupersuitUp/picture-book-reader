import { describe, expect, it } from "vitest";
import {
  stripEmphasis,
  parseEmphasis,
  emphasisTokens,
  emphasisForWords,
} from "../src/emphasis";

/**
 * The real regression: What Godly Humility Looks Like (2026-08-06) shipped four
 * spreads whose interior-thought lines are italicised in the manuscript, and the
 * reader drew the asterisks as literal characters in the karaoke line.
 */
const SPREAD_4 =
  "She had nothing good to wear and she knew it. *Do I sound good. Does my hair look right.* She opened her mouth.";

describe("stripEmphasis", () => {
  it("removes markers and leaves the words", () => {
    expect(stripEmphasis("*Wait until they see me.*")).toBe(
      "Wait until they see me."
    );
  });

  it("PRESERVES TOKEN COUNT, which is what karaoke counts on", () => {
    const before = SPREAD_4.split(/\s+/).length;
    const after = stripEmphasis(SPREAD_4).split(/\s+/).length;
    expect(after).toBe(before);
  });

  it("is a no-op on plain text", () => {
    expect(stripEmphasis("nothing to see")).toBe("nothing to see");
  });
});

describe("parseEmphasis", () => {
  it("splits a mid-line emphasis into three runs", () => {
    expect(parseEmphasis("plain *loud* plain")).toEqual([
      { text: "plain ", em: false },
      { text: "loud", em: true },
      { text: " plain", em: false },
    ]);
  });

  it("handles a line that is entirely emphasised", () => {
    expect(parseEmphasis("*Where am I looking?*")).toEqual([
      { text: "Where am I looking?", em: true },
    ]);
  });

  it("treats an UNCLOSED marker as plain text rather than italicising the tail", () => {
    // Running italics off the end of the page is a much louder failure than one
    // stray asterisk, so an unmatched marker must not open emphasis.
    const segs = parseEmphasis("a lone * marker here");
    expect(segs.every((s) => !s.em)).toBe(true);
    expect(segs.map((s) => s.text).join("")).toBe("a lone * marker here");
  });

  it("returns plain text unchanged", () => {
    expect(parseEmphasis("just words")).toEqual([
      { text: "just words", em: false },
    ]);
  });
});

describe("emphasisTokens", () => {
  it("flags exactly the emphasised words", () => {
    const toks = emphasisTokens("She said *do I sound good* out loud");
    expect(toks.map((t) => t.text)).toEqual([
      "She", "said", "do", "I", "sound", "good", "out", "loud",
    ]);
    expect(toks.map((t) => t.em)).toEqual([
      false, false, true, true, true, true, false, false,
    ]);
  });

  it("emits one token per word of the stripped text", () => {
    expect(emphasisTokens(SPREAD_4).length).toBe(
      stripEmphasis(SPREAD_4).split(/\s+/).length
    );
  });

  it("strips the markers off the words it flags", () => {
    const toks = emphasisTokens("*Wait until they see me.*");
    expect(toks[0].text).toBe("Wait");
    expect(toks[toks.length - 1].text).toBe("me.");
    expect(toks.every((t) => !t.text.includes("*"))).toBe(true);
  });
});

describe("emphasisForWords", () => {
  it("aligns flags to the timed-word count", () => {
    const flags = emphasisForWords("a *b c* d", 4);
    expect(flags).toEqual([false, true, true, false]);
  });

  it("pads with false when narration has MORE words than the caption", () => {
    // A caption edited without re-narrating must degrade to a missing italic,
    // never to a crash.
    expect(emphasisForWords("*a b*", 5)).toEqual([true, true, false, false, false]);
  });

  it("truncates when narration has fewer words than the caption", () => {
    expect(emphasisForWords("*a b c d*", 2)).toEqual([true, true]);
  });
});

/**
 * REGRESSION: emphasis that straddles the sentence split.
 *
 * A manifest joins the manuscript's paragraphs, so an emphasised span usually
 * sits mid-line. `buildKaraokeLines` then splits that line into sentences,
 * which cuts `*...*` in half and leaves each chunk holding one unmatched
 * marker. Parsing per chunk therefore loses the italics on exactly the lines
 * that have them. Caught in a real browser on 2026-08-06, not by the unit
 * tests above, which is why this one asserts through buildKaraokeLines.
 */
describe("emphasis across the karaoke sentence split", () => {
  it("keeps italics on a span that straddles two sentences", async () => {
    const { buildKaraokeLines } = await import(
      "../src/karaoke"
    );
    // Exactly the shape of spread 5's caption: emphasis in the middle.
    const line =
      "She was thinking about herself. *Wait until they see me.* She opened her mouth.";
    const words = stripEmphasis(line)
      .split(/\s+/)
      .map((w, i) => ({ w, s: i, e: i + 0.8 }));

    const kl = buildKaraokeLines([line], words);
    const flags = kl.flatMap((k) => k.em);
    const toks = kl.flatMap((k) => k.words.map((w) => w.w));

    // "Wait until they see me." is emphasised; nothing around it is.
    const emWords = toks.filter((_, i) => flags[i]);
    expect(emWords).toEqual(["Wait", "until", "they", "see", "me."]);
    expect(flags.filter(Boolean).length).toBe(5);
  });

  it("gives every chunk an em array the same length as its words", async () => {
    const { buildKaraokeLines } = await import(
      "../src/karaoke"
    );
    const line = "Plain start. *A long emphasised middle that will wrap.* Plain end.";
    const words = stripEmphasis(line)
      .split(/\s+/)
      .map((w, i) => ({ w, s: i, e: i + 0.8 }));
    for (const k of buildKaraokeLines([line], words)) {
      expect(k.em.length).toBe(k.words.length);
    }
  });
});

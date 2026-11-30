/**
 * Karaoke / read-along: map a clip's flat word timings onto the caption's lines.
 *
 * Narration is generated per SPREAD, so `<spread>.timings.json` holds one flat
 * list of words for the whole caption. The reader shows ONE LINE at a time in
 * large type, so it needs to know which words belong to which line and when each
 * line starts and ends. That mapping is pure, so it lives here and is tested,
 * rather than being improvised inside a component.
 *
 * Absence of data is the off switch: a book with no timings yields no lines, the
 * caller renders nothing, and nothing changes for books that never re-narrated.
 */

import { emphasisForWords } from "./emphasis";

export type WordSpan = { w: string; s: number; e: number };

export type KaraokeLine = {
  /** index into the spread's `lines` array */
  line: number;
  /** the words of this line, with their timings */
  words: WordSpan[];
  /**
   * Per-word emphasis, one flag per entry of `words`.
   *
   * RESOLVED ON THE WHOLE LINE, NOT PER CHUNK, and that distinction is the
   * whole reason this field exists rather than the source text. A manifest
   * joins a manuscript's paragraphs, so an emphasised span frequently sits in
   * the MIDDLE of a caption line, and this file then splits that line into
   * sentences. Splitting cuts `*...*` in half, leaving each chunk holding one
   * unmatched marker, which any correct parser reads as plain text. The
   * italics silently vanished on exactly the spreads that needed them
   * (What Godly Humility Looks Like spreads 5 and 15, caught in the browser
   * 2026-08-06). Flags are computed once against the full line and sliced.
   */
  em: boolean[];
  start: number;
  end: number;
};

/** How many whitespace-separated tokens a string contains. */
const tokenCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/**
 * Split a caption paragraph into SENTENCES.
 *
 * A read-along unit should be short enough to read at a glance and, more
 * practically, short enough that the block does not change height as it
 * advances: a paragraph that wraps to three lines and then to one visibly
 * shoves the artwork up and down the page. Sentences keep every unit within a
 * line or two.
 */
function toSentences(line: string): string[] {
  const parts = line.match(/[^.!?]+[.!?]*\s*/g);
  return (parts ?? [line]).map((p) => p.trim()).filter(Boolean);
}

/**
 * The unit must fit ONE line, never wrap.
 *
 * A wrapped read-along block is the thing that made landscape unusable: three
 * wrapped lines pushed the artwork off the bottom of the screen. So a sentence
 * longer than `max` characters is broken further, preferring a clause boundary
 * (comma, semicolon, colon, dash) near the middle and falling back to the last
 * word boundary that fits. Every returned chunk is <= max characters, so the
 * renderer can set `white-space: nowrap` and trust it.
 */
export function toOneLiners(sentence: string, max = 46): string[] {
  const words = sentence.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: string[] = [];
  let cur: string[] = [];
  const len = (a: string[]) => a.join(" ").length;

  for (const w of words) {
    if (cur.length && len([...cur, w]) > max) {
      // Prefer to end the chunk on a clause boundary, searching the whole chunk
      // rather than only its tail, but refuse a break that would leave a stub:
      // the boundary must still fill at least half the line, or a comma near the
      // start would produce a three-word unit followed by a full one.
      let cut = cur.length;
      for (let i = cur.length; i >= 1; i--) {
        if (/[,;:\u2014-]$/.test(cur[i - 1]) && len(cur.slice(0, i)) >= max * 0.5) {
          cut = i;
          break;
        }
      }
      out.push(cur.slice(0, cut).join(" "));
      cur = cur.slice(cut);
    }
    cur.push(w);
  }
  if (cur.length) out.push(cur.join(" "));
  return out;
}

/**
 * Walk the caption's lines and claim that many timed words for each.
 *
 * The word list comes from the SAME text the lines were joined from, so the
 * counts line up. If they ever drift (a caption edited without re-narrating),
 * this degrades to short/empty trailing lines rather than throwing, because a
 * silently wrong highlight is better than a crashed reader.
 */
export function buildKaraokeLines(lines: string[], words: WordSpan[]): KaraokeLine[] {
  if (!lines?.length || !words?.length) return [];
  const out: KaraokeLine[] = [];
  let i = 0;
  for (let l = 0; l < lines.length; l++) {
    // Emphasis for the ENTIRE line, before any splitting, then sliced per
    // chunk by the running token cursor.
    const lineEm = emphasisForWords(lines[l], tokenCount(lines[l]));
    let seen = 0;
    for (const sentence of toSentences(lines[l])) {
     for (const chunk of toOneLiners(sentence)) {
      const n = tokenCount(chunk);
      const slice = words.slice(i, i + n);
      const em = lineEm.slice(seen, seen + n);
      i += n;
      seen += n;
      if (!slice.length) continue;
      out.push({
        line: l,
        words: slice,
        em: em.length === slice.length ? em : slice.map((_, k) => em[k] ?? false),
        start: slice[0].s,
        end: slice[slice.length - 1].e,
      });
     }
    }
  }
  return out;
}

/**
 * Which line is being spoken at time `t`.
 *
 * Returns the last line whose start has passed, so the gap BETWEEN two lines
 * holds the previous line on screen instead of flashing to nothing. Before the
 * first word, returns -1 so the caller can hold the opening frame.
 */
export function activeLineIndex(kl: KaraokeLine[], t: number): number {
  if (!kl.length || t < kl[0].start) return -1;
  let lo = 0, hi = kl.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (kl[mid].start <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/**
 * Which word within a line is being spoken at time `t`, or -1.
 *
 * A word stays lit through the gap until the next one starts, so the highlight
 * moves continuously instead of blinking off between words.
 */
export function activeWordIndex(line: KaraokeLine | undefined, t: number): number {
  if (!line?.words.length || t < line.words[0].s) return -1;
  let lo = 0, hi = line.words.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (line.words[mid].s <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

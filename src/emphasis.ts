/**
 * Markdown emphasis in caption text: `*like this*` renders ITALIC.
 *
 * Captions are manuscript-verbatim by design (book-doctor enforces it), so a
 * manuscript that italicises a line of interior thought ships those asterisks
 * straight through to the reader. Before this module the reader had no notion
 * of markup, so the asterisks rendered as literal punctuation in the karaoke
 * line, on four spreads of What Godly Humility Looks Like (2026-08-06).
 *
 * The first fix attempt was to delete the emphasis from the MANUSCRIPT. That is
 * backwards: it edits the author's intent to suit a renderer that cannot draw
 * it, and it would have to be done again in every future book. Gary's call, and
 * the house rule: fix the generator, never the artifact. So emphasis stays in
 * the manuscript, the reader learns to render it, and every book on the
 * platform gets italics for free.
 *
 * TOKEN COUNT IS PRESERVED ON PURPOSE. Karaoke maps a flat list of timed words
 * onto caption text by counting whitespace-separated tokens, so anything that
 * changed the token count would silently desynchronise every highlight after
 * it. Markers are always attached to a word (`*Do` ... `shoes.*`), never
 * standalone, so stripping them leaves the token count identical.
 */

export type EmphasisSegment = { text: string; em: boolean };

/** The emphasis marker: a single `*` that is not part of a `**bold**` run. */
const MARKER = /\*/g;

/**
 * Remove emphasis markers, leaving the words.
 *
 * Used for anything that must not see markup: text-to-speech, the staleness
 * hash narration stores per clip, and the token matching karaoke does.
 */
export function stripEmphasis(text: string): string {
  return text.replace(MARKER, "");
}

/**
 * Split text into runs, flagging which are emphasised.
 *
 * An UNCLOSED marker emphasises nothing: a lone `*` is far more likely to be a
 * typo or a literal asterisk than an intent to italicise the rest of the
 * caption, and running italics off the end of a page is a much louder failure
 * than showing one stray character.
 */
export function parseEmphasis(text: string): EmphasisSegment[] {
  const out: EmphasisSegment[] = [];
  let rest = text;
  while (rest.length) {
    const open = rest.indexOf("*");
    if (open === -1) break;
    const close = rest.indexOf("*", open + 1);
    if (close === -1) break; // unclosed: the tail is plain text
    if (open > 0) out.push({ text: rest.slice(0, open), em: false });
    const inner = rest.slice(open + 1, close);
    if (inner) out.push({ text: inner, em: true });
    rest = rest.slice(close + 1);
  }
  if (rest.length) out.push({ text: rest, em: false });
  return out.filter((s) => s.text.length > 0);
}

/**
 * Per-token emphasis for a caption line, so karaoke can italicise individual
 * words while still highlighting them one at a time.
 *
 * Returns one entry per whitespace-separated token of the ORIGINAL text, each
 * carrying the token with its markers removed. The count matches
 * `stripEmphasis(text).split(/\s+/)`, which is what the timings were cut from.
 */
export function emphasisTokens(text: string): EmphasisSegment[] {
  const out: EmphasisSegment[] = [];
  for (const seg of parseEmphasis(text)) {
    for (const tok of seg.text.split(/\s+/)) {
      if (tok) out.push({ text: tok, em: seg.em });
    }
  }
  return out;
}

/**
 * Emphasis flags aligned to an already-tokenised word list (the timed words).
 *
 * Karaoke's words come from the narration alignment, not from the caption, so
 * they may drift from the caption if a caption was edited without re-narrating.
 * This aligns by POSITION and falls back to not-emphasised, because a missing
 * italic is invisible and a crash is not.
 */
export function emphasisForWords(lineText: string, wordCount: number): boolean[] {
  const toks = emphasisTokens(lineText);
  return Array.from({ length: wordCount }, (_, i) => toks[i]?.em ?? false);
}

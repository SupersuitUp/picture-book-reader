/**
 * Which spreads' art may be DOWNLOADING at any moment.
 *
 * THE BUG THIS EXISTS FOR (measured 2026-08-21, live reader, Chrome, Slow 4G).
 * Every page of the flipbook is mounted at once, stacked at the same place on screen,
 * so `loading="lazy"` on the spread <img> tags decides they are all in the viewport and
 * loads all of them. Opening The Introducer fired 59 image requests in one breath;
 * the plates average 400-560KB, so a book asks for 23-28MB before the reader has
 * turned a single page. Narration then has to squeeze past it:
 *
 *                                   first clip     page turn     during playback
 *   art loading (was)               6942ms         6144ms        rebuffered 6x
 *   art held back (this window)     2126ms          785ms        no stall at all
 *
 * That is the whole of "it takes many seconds after the page already flips for the
 * audio to play", and the whole of "jagged": the clip did not just start late, it kept
 * running dry mid-sentence because the link was still full of art for spreads the
 * reader would not reach for twenty minutes.
 *
 * So art is loaded in a window around where the reader IS. Behind as well as ahead,
 * because flipping back is one gesture and the bytes are usually already cached.
 * Nothing here removes a src once given: art that has been paid for stays.
 *
 * Pure and DOM-free so it can be tested without a browser, which is the convention this
 * package follows for karaoke, engagement, exclusive playback and narration prefetch.
 * The DOM half deliberately lives in BookReader as an IMPERATIVE effect: `pages` is
 * memoized away from `page` on purpose ("re-rendering it mid-flip triggers phantom
 * auto-flips"), so the window may never become a render dependency.
 */

/** How far back art stays mounted. A flip back is one gesture. */
export const ART_WINDOW_BACK = 2;
/** How far ahead art is fetched. Must cover a flip in progress plus the next one. */
export const ART_WINDOW_AHEAD = 3;

/**
 * The spread numbers whose art should have a src while `spread` is showing.
 *
 * The cover and the closing plate are not in here: they are single elements the reader
 * renders with a src of their own, and two images are not a flood.
 */
export function spreadArtWindow(
  spread: number,
  n: number,
  back: number = ART_WINDOW_BACK,
  ahead: number = ART_WINDOW_AHEAD
): number[] {
  if (!Number.isFinite(spread) || !Number.isFinite(n) || n < 1) return [];
  const s = Math.floor(spread);
  const lo = Math.max(1, s - Math.max(0, back));
  const hi = Math.min(n, s + Math.max(0, ahead));
  const out: number[] = [];
  for (let k = lo; k <= hi; k++) out.push(k);
  return out;
}

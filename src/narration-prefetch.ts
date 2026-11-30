/**
 * Narration prefetch: warm the NEXT spread's clip while the current one plays.
 *
 * THE LAG THIS REMOVES. Every page turn sets `audio.src` to a clip the browser has
 * never seen and calls `play()`. Nothing about that request is cheap:
 *
 *   1. GET /api/a/<slug>/audio/spread-NN.mp3 invokes a Vercel function, which
 *      verifies a ticket, reads the book registry, and MINTS A SIGNED URL against
 *      Cloud Storage.
 *   2. That returns a 302 to storage.googleapis.com.
 *   3. The browser opens a connection to a DIFFERENT origin and downloads enough
 *      bytes to begin decoding.
 *
 * All of it happens AFTER the reader has already turned the page, so the silence is
 * the whole chain end to end. The route's `private, max-age=600` only helps on a
 * REVISIT of a clip already played; the first play of each spread, which is exactly
 * what a page turn is, always paid full price.
 *
 * WHY A PLAIN fetch() AND NOT A SECOND <audio preload="auto">. The reader
 * deliberately drives ONE audio element (and accepts an external one for continuous
 * sessions) because on iOS only an element unlocked by a user gesture may play. A
 * second element created later cannot autoplay, so double-buffering would trade a
 * desktop win for a mobile regression. A fetch touches no playback state at all.
 *
 * WHY WARMING THE CACHE IS ENOUGH, given the signed URL is minted per request. The
 * 302 itself is cached for ten minutes, so the audio element's later request for the
 * same asset path replays the CACHED redirect and therefore lands on the SAME signed
 * URL the prefetch already downloaded. Both hops hit cache. If that route ever stops
 * caching its redirect, this prefetch silently degrades to warming only the function,
 * and the fix belongs there rather than here.
 *
 * WHY THE WARM IS `mode: "no-cors"`. That paragraph above was half true and the half
 * that was false was the whole benefit. The 302 IS cached (measured 2026-08-21: the
 * audio element's request replayed a redirect with a byte-identical X-Goog-Signature
 * and X-Goog-Date, so it never re-entered the function). But a DEFAULT fetch is
 * `mode: "cors"`, and following a redirect to storage.googleapis.com then requires an
 * Access-Control-Allow-Origin the bucket does not send — the same CORS wall that made
 * the asset route proxy `.timings.json` instead of redirecting it. So every clip warm
 * died at the redirect with `net::ERR_FAILED`, the bytes were discarded, and the page
 * turn still downloaded the whole 140-450KB clip. An <audio> tag has never cared about
 * CORS, and `no-cors` asks for exactly that: an opaque response nobody reads, stored in
 * the HTTP cache under the same URL the element will ask for. Measured on the live
 * reader, first play of a spread, src to `playing`:
 *
 *              cold      cors warm (was)   no-cors warm (is)
 *   Slow 4G    1332ms    975ms             2ms
 *   Slow 3G    4737ms    2699ms            6ms
 *
 * The one thing `no-cors` costs is the status code: an opaque response is status 0, so
 * a warm can no longer tell a hit from a 404. Nothing here ever read it — see the
 * class comment on why every failure is swallowed anyway.
 *
 * The policy below is pure and DOM-free so it can be tested without a browser, which
 * is the convention this package already follows for karaoke, engagement and
 * exclusive playback.
 */

import { toResolver, type AssetSource } from "./assets";

/** What a spread's narration needs, as URLs. */
export type NarrationTargets = {
  /** the clip itself: the expensive one */
  audio: string;
  /** word timings, a second round trip that otherwise delays read-along */
  timings: string;
};

/**
 * The spread AFTER `spread`, or null when there is nothing left to warm.
 *
 * The reader's own page space runs cover (0) -> spreads 1..n -> closing plate (n+1),
 * and `audioForSpread` maps those to cover.mp3, spread-NN.mp3 and end.mp3. So the
 * last thing worth prefetching is `n + 1` (the end clip); past that there is no
 * next clip, and in a continuous session the NEXT BOOK is the host's business, not
 * this reader's.
 */
export function nextNarrationSpread(spread: number, n: number): number | null {
  if (!Number.isFinite(spread) || !Number.isFinite(n) || n < 1) return null;
  const next = Math.floor(spread) + 1;
  return next <= n + 1 ? next : null;
}

/** Build the URL pair for one spread, matching BookReader's own path scheme. */
export function narrationTargets(
  spread: number,
  n: number,
  assetBase: AssetSource
): NarrationTargets {
  const resolve = toResolver(assetBase);
  const name =
    spread <= 0 ? "cover" : spread > n ? "end" : `spread-${String(spread).padStart(2, "0")}`;
  return {
    audio: resolve("audio", `${name}.mp3`),
    timings: resolve("audio", `${name}.timings.json`),
  };
}

/**
 * The targets to warm while `spread` is playing, or null when there is nothing to do.
 * `hasAudio: false` books have no clips at all and must never be probed.
 */
export function prefetchTargetsFor(opts: {
  spread: number;
  n: number;
  assetBase: AssetSource;
  hasAudio: boolean;
  listening: boolean;
}): NarrationTargets | null {
  const { spread, n, assetBase, hasAudio, listening } = opts;
  if (!hasAudio || !listening || !assetBase) return null;
  const next = nextNarrationSpread(spread, n);
  return next == null ? null : narrationTargets(next, n, assetBase);
}

/**
 * The targets to warm while the reader is SITTING ON A PAGE AND NOT LISTENING.
 *
 * THE LAG THIS REMOVES, which the next-spread warm above never could. That one only
 * runs while narration is already playing, so it makes page N+1 fast and leaves two
 * cases paying full price, and they are the two a person actually notices:
 *
 *   1. THE FIRST TAP ON LISTEN, on any page, is always cold. Nothing has been warmed
 *      because nothing was playing. This is the moment a reader forms their opinion
 *      of whether the audio works, and it was the slowest moment in the product.
 *   2. A DEEP LINK OR A JUMP (`#21`, the grid, a drag across several pages) lands on a
 *      spread nobody predicted. The next-spread warm had queued N+1 from wherever the
 *      reader used to be, which is not where they now are.
 *
 * Warming the CURRENT clip while idle fixes both, because by the time a thumb reaches
 * the button the bytes are already in the HTTP cache.
 *
 * WHY THIS IS NOT A BANDWIDTH LEAK. It warms ONE clip: the one for the page in front
 * of the reader, and `NarrationPrefetcher.warm` aborts the previous request, so a
 * reader flipping quickly never accumulates downloads. The caller adds a dwell delay
 * so a page merely passed through is never warmed at all, and skips the warm entirely
 * under Save-Data. A reader who sits and reads one page has downloaded one clip they
 * had a good chance of playing; a reader who flips past has downloaded nothing.
 */
export function idlePrefetchTargetsFor(opts: {
  spread: number;
  n: number;
  assetBase: AssetSource;
  hasAudio: boolean;
  listening: boolean;
}): NarrationTargets | null {
  const { spread, n, assetBase, hasAudio, listening } = opts;
  // While listening the audio element is already requesting this clip itself, so
  // warming it would be a duplicate request racing the one that matters.
  if (!hasAudio || listening || !assetBase) return null;
  if (!Number.isFinite(spread) || !Number.isFinite(n) || n < 1) return null;
  const s = Math.floor(spread);
  if (s < 0 || s > n + 1) return null;
  return narrationTargets(s, n, assetBase);
}

/** The init a warm sends. `mode` and `credentials` are load-bearing, not decoration:
 *  see the header. Typed structurally so this module stays free of lib.dom. */
export type WarmInit = {
  signal?: AbortSignal;
  mode: "no-cors";
  credentials: "same-origin";
};

type FetchLike = (input: string, init: WarmInit) => Promise<unknown>;

/**
 * Warms clips, at most one spread ahead, and never the same URL twice.
 *
 * Deliberately forgiving: a prefetch is an optimisation, so every failure is
 * swallowed. A 404 on a timings file is the NORMAL case for a book that predates
 * read-along, and a failed warm just means the old cold path runs, which is what
 * happened on every page before this existed.
 */
export class NarrationPrefetcher {
  private done = new Set<string>();
  private inflight: AbortController | null = null;
  private fetchImpl: FetchLike;

  constructor(fetchImpl?: FetchLike) {
    this.fetchImpl =
      fetchImpl ??
      ((input, init) =>
        typeof fetch === "function"
          ? fetch(input, init)
          : Promise.reject(new Error("no fetch")));
  }

  /** Warm `targets`. Returns the URLs this call actually requested. */
  warm(targets: NarrationTargets | null): string[] {
    if (!targets) return [];
    const urls = [targets.audio, targets.timings].filter((u) => !this.done.has(u));
    if (!urls.length) return [];
    // One spread ahead is the whole budget. Abandoning an older warm matters on a
    // fast reader who flips several pages: without this, every skipped spread would
    // still be downloading in the background and competing with the clip that is
    // actually playing.
    this.inflight?.abort();
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    this.inflight = ctl;
    for (const u of urls) {
      // Claimed up front so the two URLs of one spread can't be requested twice by a
      // re-render, but RELEASED if the request never happened: an aborted warm (the
      // reader flipped ahead mid-download) warmed nothing, and leaving it claimed
      // means that clip is never warmed again for the life of the session.
      this.done.add(u);
      const init: WarmInit = {
        ...(ctl ? { signal: ctl.signal } : {}),
        mode: "no-cors",
        credentials: "same-origin",
      };
      Promise.resolve(this.fetchImpl(u, init)).catch(() => {
        this.done.delete(u);
      });
    }
    return urls;
  }

  /** Drop the in-flight warm. Called when narration stops or the reader unmounts. */
  cancel(): void {
    this.inflight?.abort();
    this.inflight = null;
  }

  /** Forget what has been warmed. For a book swap in a continuous session. */
  reset(): void {
    this.cancel();
    this.done.clear();
  }
}

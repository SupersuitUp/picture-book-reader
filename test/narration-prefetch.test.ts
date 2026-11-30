import { describe, expect, it, vi } from "vitest";
import {
  NarrationPrefetcher,
  narrationTargets,
  nextNarrationSpread,
  prefetchTargetsFor, idlePrefetchTargetsFor } from "../src/narration-prefetch";

// The lag (Gary, 2026-08-09): "the book reader lags to start narration for a new page".
// Every page turn set audio.src to a clip the browser had never seen, and that request
// invokes a function, mints a signed URL, 302s to storage and opens a connection to a
// different origin before a single byte can decode. The route's 10-minute cache only
// helps on a REVISIT, and a page turn is by definition a first play.

describe("nextNarrationSpread", () => {
  it("warms the following spread", () => {
    expect(nextNarrationSpread(1, 36)).toBe(2);
    expect(nextNarrationSpread(0, 36)).toBe(1); // cover -> spread 1
  });

  it("warms the closing plate's clip after the last spread", () => {
    // page space is cover(0) -> 1..n -> closing plate(n+1), and n+1 maps to end.mp3
    expect(nextNarrationSpread(36, 36)).toBe(37);
  });

  it("stops at the end rather than probing a clip that does not exist", () => {
    // In a continuous session the NEXT BOOK is the host's business, not the reader's.
    expect(nextNarrationSpread(37, 36)).toBeNull();
    expect(nextNarrationSpread(99, 36)).toBeNull();
  });

  it("refuses nonsense instead of building a garbage URL", () => {
    expect(nextNarrationSpread(NaN, 36)).toBeNull();
    expect(nextNarrationSpread(1, 0)).toBeNull();
  });
});

describe("narrationTargets", () => {
  it("matches BookReader's own path scheme, zero-padded", () => {
    expect(narrationTargets(7, 36, "/api/a/x")).toEqual({
      audio: "/api/a/x/audio/spread-07.mp3",
      timings: "/api/a/x/audio/spread-07.timings.json",
    });
  });

  it("maps the endcaps to cover and end", () => {
    expect(narrationTargets(0, 36, "/b").audio).toBe("/b/audio/cover.mp3");
    expect(narrationTargets(37, 36, "/b").audio).toBe("/b/audio/end.mp3");
  });
});

describe("prefetchTargetsFor", () => {
  const base = { spread: 1, n: 36, assetBase: "/api/a/x", hasAudio: true, listening: true };

  it("warms the next clip while one is playing", () => {
    expect(prefetchTargetsFor(base)?.audio).toBe("/api/a/x/audio/spread-02.mp3");
  });

  it("does nothing when the reader is not listening", () => {
    expect(prefetchTargetsFor({ ...base, listening: false })).toBeNull();
  });

  it("never probes a book that has no narration at all", () => {
    // hasAudio:false books have no clips in the bucket; probing would be 404 noise
    // charged to a function invocation on every page turn.
    expect(prefetchTargetsFor({ ...base, hasAudio: false })).toBeNull();
  });
});

describe("NarrationPrefetcher", () => {
  const t = (u: string) => ({ audio: `${u}.mp3`, timings: `${u}.timings.json` });

  it("requests both the clip and its timings", () => {
    const spy = vi.fn(() => Promise.resolve());
    expect(new NarrationPrefetcher(spy).warm(t("/a/1"))).toEqual([
      "/a/1.mp3",
      "/a/1.timings.json",
    ]);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("warms cross-origin-safely, or it warms nothing at all", async () => {
    // THE BUG (Gary, 2026-08-20): "many seconds after the page already flips for the
    // audio to play", with this prefetcher shipped and running. A default fetch is
    // mode:"cors", the asset route 302s to storage.googleapis.com, and the bucket
    // sends no Access-Control-Allow-Origin — the same wall that made the route proxy
    // .timings.json rather than redirect it. So every clip warm died at the redirect
    // with net::ERR_FAILED and cached no bytes, while the <audio> element, which has
    // never cared about CORS, still downloaded the whole clip at page-turn time.
    // Measured on the live reader: 4737ms cold vs 6ms warmed, on Slow 3G.
    const seen: { url: string; init: Record<string, unknown> }[] = [];
    const p = new NarrationPrefetcher((url, init) => {
      seen.push({ url, init: init as unknown as Record<string, unknown> });
      return Promise.resolve();
    });
    p.warm(t("/a/1"));
    expect(seen).toHaveLength(2);
    for (const { init } of seen) {
      expect(init.mode).toBe("no-cors");
      // the asset gate reads the nof_asset cookie on the same-origin hop
      expect(init.credentials).toBe("same-origin");
    }
  });

  it("re-warms a clip whose warm was abandoned, instead of writing it off", async () => {
    // A fast reader flips while spread N is still downloading; warm() aborts it, which
    // means nothing was cached. If the URL stayed marked done, that clip would play
    // cold for the rest of the session, which is the exact silence being fixed.
    let fail = true;
    const spy = vi.fn(() => (fail ? Promise.reject(new Error("aborted")) : Promise.resolve()));
    const p = new NarrationPrefetcher(spy);
    p.warm(t("/a/1"));
    await Promise.resolve();
    fail = false;
    expect(p.warm(t("/a/1"))).toEqual(["/a/1.mp3", "/a/1.timings.json"]);
    await Promise.resolve();
    // and a warm that DID happen is still only done once
    expect(p.warm(t("/a/1"))).toEqual([]);
  });

  it("never fetches the same URL twice", () => {
    const spy = vi.fn(() => Promise.resolve());
    const p = new NarrationPrefetcher(spy);
    p.warm(t("/a/1"));
    expect(p.warm(t("/a/1"))).toEqual([]);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("abandons an older warm when the reader flips ahead", () => {
    // A fast reader would otherwise leave every skipped spread downloading in the
    // background, competing with the clip that is actually playing.
    const seen: (AbortSignal | undefined)[] = [];
    const p = new NarrationPrefetcher((_u, init) => {
      seen.push(init?.signal);
      return Promise.resolve();
    });
    p.warm(t("/a/1"));
    p.warm(t("/a/2"));
    expect(seen[0]?.aborted).toBe(true);
    expect(seen[2]?.aborted).toBe(false);
  });

  it("swallows a failure, because a prefetch is an optimisation", async () => {
    // A 404 on timings is the NORMAL case for a book that predates read-along.
    const p = new NarrationPrefetcher(() => Promise.reject(new Error("404")));
    expect(() => p.warm(t("/a/1"))).not.toThrow();
    await Promise.resolve();
  });

  it("does nothing at all when handed no targets", () => {
    const spy = vi.fn(() => Promise.resolve());
    expect(new NarrationPrefetcher(spy).warm(null)).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it("reset forgets what it warmed, for a book swap in a continuous session", () => {
    const spy = vi.fn(() => Promise.resolve());
    const p = new NarrationPrefetcher(spy);
    p.warm(t("/a/1"));
    p.reset();
    expect(p.warm(t("/a/1"))).toEqual(["/a/1.mp3", "/a/1.timings.json"]);
  });
});

// ---------------------------------------------------------------------------
// IDLE WARM. The next-spread warm only runs while narration is already playing,
// so the first tap on Listen and every deep link landed cold. These pin the
// policy that fixes that, including the one case it must NOT fire: while
// listening, the audio element is already fetching this very clip.
// ---------------------------------------------------------------------------
describe("idlePrefetchTargetsFor", () => {
  const base = { n: 26, assetBase: "/api/a/b", hasAudio: true, listening: false };

  it("warms the CURRENT spread when idle, not the next one", () => {
    expect(idlePrefetchTargetsFor({ ...base, spread: 21 })).toEqual({
      audio: "/api/a/b/audio/spread-21.mp3",
      timings: "/api/a/b/audio/spread-21.timings.json",
    });
  });

  it("does nothing while listening, because the element is already fetching it", () => {
    expect(
      idlePrefetchTargetsFor({ ...base, spread: 21, listening: true })
    ).toBeNull();
  });

  it("never probes a book with no audio", () => {
    expect(
      idlePrefetchTargetsFor({ ...base, spread: 21, hasAudio: false })
    ).toBeNull();
  });

  it("covers the cover and the closing plate, the two ends a deep link can hit", () => {
    expect(idlePrefetchTargetsFor({ ...base, spread: 0 })?.audio).toBe(
      "/api/a/b/audio/cover.mp3"
    );
    expect(idlePrefetchTargetsFor({ ...base, spread: 27 })?.audio).toBe(
      "/api/a/b/audio/end.mp3"
    );
  });

  it("refuses a spread outside the book rather than warming a 404", () => {
    expect(idlePrefetchTargetsFor({ ...base, spread: 28 })).toBeNull();
    expect(idlePrefetchTargetsFor({ ...base, spread: -1 })).toBeNull();
  });

  it("returns null with no assetBase", () => {
    expect(idlePrefetchTargetsFor({ ...base, spread: 3, assetBase: "" })).toBeNull();
  });
});

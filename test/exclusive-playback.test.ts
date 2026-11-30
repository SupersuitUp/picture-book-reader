import { describe, expect, it } from "vitest";
import { claimPlayback } from "../src/exclusive-playback";

// Only one book plays at a time (Gary, 2026-08-07): the reader that just
// started wins, the reader that was playing pauses and keeps its position.
// These pin the module-level holder, the transport between instances that
// share one document. Node has no window, so the BroadcastChannel leg stays
// dormant here by design.
describe("claimPlayback", () => {
  it("starting B pauses A; starting A back pauses B", () => {
    let aPaused = 0;
    let bPaused = 0;
    const pauseA = () => { aPaused += 1; };
    const pauseB = () => { bPaused += 1; };

    claimPlayback(pauseA);
    expect(aPaused).toBe(0);

    const releaseB = claimPlayback(pauseB);
    expect(aPaused).toBe(1);
    expect(bPaused).toBe(0);

    claimPlayback(pauseA);
    expect(bPaused).toBe(1);
    expect(aPaused).toBe(1);

    // clean up module state for the tests below
    releaseB();
    claimPlayback(pauseA)();
  });

  it("re-claiming with the same pause fn does not pause itself", () => {
    let paused = 0;
    const pause = () => { paused += 1; };
    claimPlayback(pause);
    const release = claimPlayback(pause);
    expect(paused).toBe(0);
    release();
  });

  it("a released claim is never paused by the next claimant", () => {
    let stale = 0;
    const pauseStale = () => { stale += 1; };
    const release = claimPlayback(pauseStale);
    release();

    let fresh = 0;
    const pauseFresh = () => { fresh += 1; };
    const releaseFresh = claimPlayback(pauseFresh);
    expect(stale).toBe(0);
    expect(fresh).toBe(0);
    releaseFresh();
  });
});

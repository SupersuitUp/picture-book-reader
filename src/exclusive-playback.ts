// Only one book narrates at a time (Gary, 2026-08-07). When a reader starts
// playback while another reader on the page is already playing, the one
// already playing pauses itself; the book just turned on wins. Pause, never
// reset: the losing reader keeps its page and can resume where it stood.
//
// Two zero-dep transports, both inside this module so every host page gets
// the behavior for free:
//   - a module-level holder covers reader instances that share one document
//     (a shelf page, a test page with two readers side by side)
//   - a BroadcastChannel covers instances in OTHER JS contexts on the same
//     origin, because each embedded book is its own iframe, so a host page
//     holding several embeds is several contexts. Same-origin tabs share
//     the channel too, which is consistent with "only one book plays".
//
// One channel per JS context, shared by every instance in it. That matters:
// in a browser a BroadcastChannel does not receive its own posts, so a
// single shared channel never pauses the claimant that just posted, while
// per-instance channels would deliver same-document posts and fight the
// holder logic.

let holder: (() => void) | null = null;
let channel: BroadcastChannel | null | undefined;

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  // browser only: Node also has BroadcastChannel, but creating one there
  // (SSR, tests) would hold the event loop open for zero benefit
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    channel = null;
    return channel;
  }
  try {
    channel = new BroadcastChannel("pbr:playback");
    channel.onmessage = () => {
      // some other context started a book: pause ours if one is playing
      holder?.();
    };
  } catch {
    channel = null;
  }
  return channel;
}

/**
 * Claim playback for one reader instance. Pauses the current holder (same
 * document) and tells every other context on this origin to pause. Returns
 * the release, which the claimant calls when it stops or unmounts.
 */
export function claimPlayback(pause: () => void): () => void {
  if (holder && holder !== pause) holder();
  holder = pause;
  getChannel()?.postMessage("claim");
  return () => {
    if (holder === pause) holder = null;
  };
}

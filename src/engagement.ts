// Engagement gating for the reader's control chrome.
//
// A book nobody has started shows clean art: no control strip, no arrows
// (Gary, 2026-08-07: a page can host several embedded books, and chrome on
// books the reader never touched is noise). The controls mount on the first
// expression of intent toward THIS book: pressing play, turning a page,
// following a deep link, or resuming.
//
// This module is the pure "does the reader arrive already engaged" decision,
// kept out of the component so the web app's tests can pin it without a DOM.
// In-session engagement (taps, key presses, hash edits) is wired in
// BookReader.tsx; arrival is decided here.
export function initiallyEngaged(opts: {
  /** the reader mounts already narrating (continuous-session swap-in) */
  startListening?: boolean;
  /** the host resumes a partly read book at spread 1..N+1; 0 is the cover */
  startAtSpread?: number;
}): boolean {
  return !!opts.startListening || (opts.startAtSpread ?? 0) > 0;
}

// What counts as "this reader engaged with THIS book", in one place.
//
// The rule above keeps chrome off books nobody touched, which matters because a
// page can host several embedded books. But it originally left SHARING behind
// audio: on the cover, with no page turned, the only control that existed was
// play, so the way to reach the share button was to start the narration. Gary,
// 2026-09-02: "it's weird that in order to see the share buttons on bottom of a
// book I have to start listening."
//
// A TAP on the book is engagement. It is the plainest expression of intent
// toward this book, it changes nothing about playback or position, and it still
// leaves untouched books clean.
//
// HOVER IS NOT ENGAGEMENT, and that is the whole reason this is a function
// rather than an inlined `true`. A pointer crossing a page of embedded books
// would light up the chrome on every one it passed over, which is exactly the
// noise the clean-art rule exists to prevent. Touch devices have no hover, so a
// hover-engages reader would also behave differently on desktop and phone for
// no reason the reader could see.
export type EngagementSignal =
  | "play" // pressed play / listen along
  | "flip" // turned a page by any means
  | "deep-link" // arrived mid-book via a URL hash
  | "hash-edit" // edited the hash in-session (e.g. the resume pill)
  | "resume" // the host resumed a partly read book
  | "tap" // touched the book surface, starting nothing
  | "hover"; // the pointer merely passed over

export function engagesOn(signal: EngagementSignal): boolean {
  return signal !== "hover";
}

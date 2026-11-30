// Reading events: what a reader did with a book, as data (design: shared
// picture book reader, 2026-11-30).
//
// PURE. The reader feeds this tracker what happened and a clock; the tracker
// hands events to ONE host callback. There is no network code here, and there
// must never be: where events go (a site's own store, a PostHog project) is the
// host's choice, and each site keeps its own records.
//
// NO NAME, EVER. An event carries the book's slug, a random session id made at
// page load, times, spread numbers and counts. Nothing typed by a person and
// nothing a person is called. The host adds the LINK ID on its server, from the
// link it verified, never from the browser.
//
// How a page was taken in (listened, read, flipped) is NOT decided here. It is
// computed when a founder view reads the records, so the rule can improve
// without new events. This module only reports the raw seconds.

/** A page: a spread number (0 cover, N+1 closing plate) or the front note. */
export type PageKey = number | "note";

/** How the reader arrived on, or moved off, a page. */
export type Via =
  | "tap" // a short touch or click on the book surface
  | "swipe" // a drag across the book surface
  | "key" // arrow keys
  | "arrow" // the on-screen nav arrows
  | "audio-advance" // narration ended and turned the page
  | "deep-link" // a #N hash, the resume pill, the page grid or the seek bar
  | "seek";

export type Entry = "cover" | "deep-link" | "resume";

type Envelope = {
  v: 1;
  book: string;
  edition?: string;
  session: string;
  /** client clock, ms since epoch; the host stores its own time beside it */
  at: number;
  spread: PageKey;
};

/** The facts of one page while the reader was on it. */
export type PageFacts = {
  spread: PageKey;
  /** visible time, each idle stretch capped at IDLE_CAP_MS */
  dwell_ms: number;
  /** seconds of narration that really played on this page */
  heard_s: number;
  /** the length of this page's narration clip, when known */
  clip_s?: number;
};

export type ReadingEvent = Envelope &
  (
    | { type: "opened"; entry: Entry }
    | {
        type: "page_left";
        dwell_ms: number;
        heard_s: number;
        clip_s?: number;
        via: Via;
        rate: number;
      }
    | { type: "audio_started"; rate: number; autoplay: boolean; trigger: string }
    | { type: "audio_paused"; rate: number; trigger: string }
    | { type: "speed_changed"; rate: number }
    | { type: "deep_link"; target: string }
    | { type: "finished"; furthest: number }
    | { type: "printed" }
    | { type: "closed"; furthest: number; visible_s: number; page: PageFacts }
  );

/** The library's existing rule: an idle stretch counts two minutes at most. */
export const IDLE_CAP_MS = 120_000;

/** A jump in the clip's clock bigger than this is a seek, not listening. */
const MAX_AUDIO_STEP_S = 2;

export type ReadingTracker = ReturnType<typeof createReadingTracker>;

export function createReadingTracker(opts: {
  book: string;
  edition?: string;
  session: string;
  now: () => number;
  emit: (event: ReadingEvent) => void;
  idleCapMs?: number;
}) {
  const cap = opts.idleCapMs ?? IDLE_CAP_MS;
  let page: PageKey = 0;
  let dwell = 0;
  let heard = 0;
  let clipS: number | undefined;
  let lastAudio: number | null = null;
  let mark = opts.now();
  let visible = true;
  let visibleMs = 0;
  let furthest = 0;
  let rate = 1;
  let finishedSent = false;
  // nothing is a visit until the book was in view: a reader mounted and torn
  // down unseen (a remount, a tab opened in the background) reports nothing
  let opened = false;

  const send = (type: ReadingEvent["type"], extra: Record<string, unknown>) => {
    const e = {
      v: 1,
      type,
      book: opts.book,
      ...(opts.edition ? { edition: opts.edition } : {}),
      session: opts.session,
      at: opts.now(),
      spread: page,
      ...extra,
    } as ReadingEvent;
    opts.emit(e);
  };

  /** Bank the time since the last mark, the idle stretch capped. */
  const tick = () => {
    const t = opts.now();
    if (visible) {
      const step = Math.min(Math.max(0, t - mark), cap);
      dwell += step;
      visibleMs += step;
    }
    mark = t;
  };

  const resetPage = (next: PageKey) => {
    page = next;
    dwell = 0;
    heard = 0;
    clipS = undefined;
    lastAudio = null;
    if (typeof next === "number") furthest = Math.max(furthest, next);
  };

  const facts = (): PageFacts => ({
    spread: page,
    dwell_ms: dwell,
    heard_s: heard,
    ...(clipS !== undefined ? { clip_s: clipS } : {}),
  });

  return {
    open(entry: Entry, at: PageKey) {
      opened = true;
      tick();
      resetPage(at);
      send("opened", { entry });
    },
    /** The reader arrived on a new page; the old one is reported as left. */
    enter(next: PageKey, via: Via) {
      tick();
      if (next === page) return;
      const f = facts();
      send("page_left", {
        dwell_ms: f.dwell_ms,
        heard_s: f.heard_s,
        ...(f.clip_s !== undefined ? { clip_s: f.clip_s } : {}),
        via,
        rate,
      });
      resetPage(next);
    },
    /** A touch, key or scroll: the reader is here, so the stretch is not idle. */
    activity() {
      tick();
    },
    /** The narration clock moved (an audio `timeupdate`). */
    audioProgress(currentTime: number) {
      tick();
      if (lastAudio !== null) {
        const step = currentTime - lastAudio;
        if (step > 0 && step <= MAX_AUDIO_STEP_S) heard += step;
      }
      lastAudio = currentTime;
    },
    /** This page's clip length, from the audio's metadata. */
    clip(durationS: number) {
      if (Number.isFinite(durationS) && durationS > 0) clipS = durationS;
    },
    audioStarted(o: { rate: number; autoplay: boolean; trigger: string }) {
      tick();
      rate = o.rate;
      lastAudio = null;
      send("audio_started", o);
    },
    audioPaused(o: { rate: number; trigger: string }) {
      tick();
      lastAudio = null;
      send("audio_paused", o);
    },
    speed(next: number) {
      tick();
      rate = next;
      send("speed_changed", { rate: next });
    },
    deepLink(target: string) {
      send("deep_link", { target });
    },
    finished() {
      if (finishedSent) return;
      finishedSent = true;
      send("finished", { furthest });
    },
    printed() {
      send("printed", {});
    },
    /** The tab was hidden or the page is going away. Sends the open page's
     *  facts so far and starts that page's count again from zero, so a reader
     *  who comes back adds to it rather than resending it. */
    hide() {
      if (!visible || !opened) return;
      tick();
      visible = false;
      send("closed", {
        furthest,
        visible_s: Math.round(visibleMs / 1000),
        page: facts(),
      });
      dwell = 0;
      heard = 0;
      lastAudio = null;
    },
    show() {
      if (visible) return;
      visible = true;
      mark = opts.now();
    },
  };
}

// The reader's reading events (design: shared picture book reader, 2026-11-30).
//
// The tracker is pure: the reader feeds it what happened and a clock, and it
// hands back events. It has no network code, so every rule a founder view will
// lean on (the idle cap, heard seconds, no name anywhere) is pinned here
// without a browser.
import { describe, expect, it } from "vitest";
import {
  createReadingTracker,
  type ReadingEvent,
} from "../src/reading-events";

function rig(opts: { edition?: string } = {}) {
  let t = 1_000_000;
  const events: ReadingEvent[] = [];
  const tracker = createReadingTracker({
    book: "honest-primer-on-ai",
    edition: opts.edition,
    session: "sess-1",
    now: () => t,
    emit: (e) => events.push(e),
  });
  return {
    tracker,
    events,
    advance: (ms: number) => {
      t += ms;
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    of: (type: string): any[] => events.filter((e) => e.type === type),
  };
}

describe("reading events: the envelope", () => {
  it("stamps every event with version, book, session, time and spread", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    const [e] = r.events;
    expect(e).toMatchObject({
      v: 1,
      type: "opened",
      book: "honest-primer-on-ai",
      session: "sess-1",
      at: 1_000_000,
      spread: 0,
      entry: "cover",
    });
  });

  it("carries the edition only when the book has one", () => {
    const plain = rig();
    plain.tracker.open("cover", 0);
    expect("edition" in plain.events[0]).toBe(false);
    const sister = rig({ edition: "for business leaders" });
    sister.tracker.open("cover", 0);
    expect(sister.events[0].edition).toBe("for business leaders");
  });
});

describe("reading events: time on a page", () => {
  it("counts an idle stretch as 120 seconds at most", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.enter(1, "tap");
    r.advance(10 * 60 * 1000); // ten idle minutes
    r.tracker.enter(2, "swipe");
    const left = r.of("page_left").find((e) => e.spread === 1)!;
    expect(left.dwell_ms).toBe(120_000);
  });

  it("counts every active second when the reader keeps touching the page", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.enter(1, "tap");
    for (let i = 0; i < 6; i++) {
      r.advance(30_000);
      r.tracker.activity();
    }
    r.tracker.enter(2, "arrow");
    const left = r.of("page_left").find((e) => e.spread === 1)!;
    expect(left.dwell_ms).toBe(180_000);
  });

  it("names how the reader left a page and at what speed", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.enter(1, "tap");
    r.tracker.speed(1.3);
    r.advance(5_000);
    r.tracker.enter(2, "audio-advance");
    const left = r.of("page_left").find((e) => e.spread === 1)!;
    expect(left.via).toBe("audio-advance");
    expect(left.rate).toBe(1.3);
  });
});

describe("reading events: what was heard", () => {
  it("adds the seconds the narration really played, and not a seek", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.enter(3, "tap");
    r.tracker.clip(12);
    for (let s = 0; s <= 10; s += 0.25) r.tracker.audioProgress(s);
    r.tracker.audioProgress(11); // ends naturally, a 1 s step
    r.tracker.audioProgress(40); // a jump is a seek, never listening
    r.tracker.enter(4, "audio-advance");
    const left = r.of("page_left").find((e) => e.spread === 3)!;
    expect(left.heard_s).toBeCloseTo(11, 5);
    expect(left.clip_s).toBe(12);
  });

  it("starts each page's heard seconds from zero", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.enter(1, "tap");
    for (let s = 0; s <= 4; s += 0.5) r.tracker.audioProgress(s);
    r.tracker.enter(2, "audio-advance");
    r.tracker.audioProgress(0);
    r.tracker.audioProgress(0.5);
    r.tracker.enter(3, "tap");
    const two = r.of("page_left").find((e) => e.spread === 2)!;
    expect(two.heard_s).toBeCloseTo(0.5, 5);
  });
});

describe("reading events: leaving and coming back", () => {
  it("sends the open page's facts on close, and does not count hidden time", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.enter(1, "tap");
    r.tracker.enter(2, "tap");
    r.advance(20_000);
    r.tracker.hide();
    const closed = r.of("closed")[0];
    expect(closed.furthest).toBe(2);
    expect(closed.page).toMatchObject({ spread: 2, dwell_ms: 20_000 });
    r.advance(60 * 60 * 1000); // an hour away
    r.tracker.show();
    r.advance(5_000);
    r.tracker.enter(3, "tap");
    const two = r.of("page_left").find((e) => e.spread === 2)!;
    // only the time after coming back: the 20 s already went out on close
    expect(two.dwell_ms).toBe(5_000);
  });

  it("sends nothing on close when the book was never opened", () => {
    const r = rig();
    r.tracker.hide();
    expect(r.events).toEqual([]);
  });

  it("sends nothing twice when the page is hidden twice in a row", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.hide();
    r.tracker.hide();
    expect(r.of("closed")).toHaveLength(1);
  });
});

describe("reading events: the one-off moments", () => {
  it("reports the finish once, with the furthest spread", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.enter(1, "tap");
    r.tracker.enter(38, "tap");
    r.tracker.finished();
    r.tracker.finished();
    expect(r.of("finished")).toEqual([
      expect.objectContaining({ spread: 38, furthest: 38 }),
    ]);
  });

  it("counts the front note as the cover for how far a reader got", () => {
    const r = rig();
    r.tracker.open("cover", 0);
    r.tracker.enter("note", "tap");
    r.tracker.hide();
    expect(r.of("closed")[0].furthest).toBe(0);
    expect(r.of("closed")[0].page).toMatchObject({ spread: "note" });
  });
});

// A full read through every kind of event. Nothing a person typed or is called
// may appear: a founder view reads ids and numbers, and the host adds the link
// id on the server from the verified link.
describe("reading events: no name ever leaves the reader", () => {
  it("emits only known keys, and no value looks like a name or an email", () => {
    const r = rig({ edition: "for business leaders" });
    const t = r.tracker;
    t.open("deep-link", 4);
    t.deepLink("4");
    t.enter(4, "deep-link");
    t.audioStarted({ rate: 1, autoplay: true, trigger: "button" });
    t.clip(9);
    for (let s = 0; s <= 9; s += 0.25) t.audioProgress(s);
    t.speed(1.7);
    t.enter(5, "audio-advance");
    t.audioPaused({ rate: 1.7, trigger: "button" });
    t.printed();
    t.enter(38, "key");
    t.finished();
    t.hide();
    const allowed = new Set([
      "v", "type", "book", "edition", "session", "at", "spread", "entry",
      "dwell_ms", "heard_s", "clip_s", "via", "rate", "autoplay", "trigger",
      "target", "furthest", "visible_s", "page",
    ]);
    const types = new Set(r.events.map((e) => e.type));
    expect(types).toEqual(
      new Set([
        "opened", "deep_link", "page_left", "audio_started", "speed_changed",
        "audio_paused", "printed", "finished", "closed",
      ])
    );
    for (const e of r.events) {
      for (const [k, v] of Object.entries(e)) {
        expect(allowed.has(k), `unexpected key ${k} on ${e.type}`).toBe(true);
        if (typeof v === "string") expect(v).not.toMatch(/@|\s{2,}/);
      }
    }
  });
});

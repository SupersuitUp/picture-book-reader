// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closingOf } from "../src/types";
import type { ReadingEvent } from "../src/reading-events";
import { sampleBook } from "./support/sample-book";
import { renderReader } from "./support/render";

/**
 * `Book.closing: { quote?, quoteRef?, note[] }` replaces the three closing
 * fields, which stay as an alias. A book can now close with no verse: the
 * secular edition of a book closes on a note alone, and must not show an empty
 * verse line or a dangling reference.
 *
 * `Book.edition: { of, label }` marks a sister edition, and every reading
 * event carries the edition's label.
 */

describe("closingOf(book)", () => {
  it("reads `closing` when the book has it", () => {
    expect(
      closingOf(sampleBook({ closing: { quote: "Q", quoteRef: "R", note: ["n"] } }))
    ).toEqual({ quote: "Q", quoteRef: "R", note: ["n"] });
  });

  it("reads the old fields as an alias", () => {
    expect(closingOf(sampleBook())).toEqual({
      quote: "A line to close on.",
      quoteRef: "Someone, 1",
      note: ["Thanks for reading."],
    });
  });

  it("`closing` wins over the old fields", () => {
    expect(closingOf(sampleBook({ closing: { note: ["only a note"] } }))).toEqual({
      note: ["only a note"],
    });
  });

  it("an empty verse is no verse", () => {
    expect(
      closingOf(
        sampleBook({ closingVerse: "", closingVerseRef: "", closingNote: ["n"] })
      )
    ).toEqual({ note: ["n"] });
  });

  it("a book with nothing to close on has an empty note", () => {
    const b = sampleBook();
    delete (b as Partial<typeof b>).closingVerse;
    delete (b as Partial<typeof b>).closingVerseRef;
    delete (b as Partial<typeof b>).closingNote;
    expect(closingOf(b)).toEqual({ note: [] });
  });
});

describe("the closing plate", () => {
  let unmount: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await unmount?.();
    unmount = undefined;
  });

  it("a book with no verse renders no verse and no reference", async () => {
    const book = sampleBook({ closing: { note: ["Thank you for reading.", "Pass it on."] } });
    const r = await renderReader({ book, assetBase: "/b" });
    unmount = r.unmount;
    const plate = r.el.querySelector(".page--closing")!;
    expect(plate).not.toBeNull();
    expect(plate.querySelector(".closing-verse")).toBeNull();
    expect(plate.querySelector(".closing-ref")).toBeNull();
    expect([...plate.querySelectorAll(".closing-note p")].map((p) => p.textContent)).toEqual([
      "Thank you for reading.",
      "Pass it on.",
    ]);
  });

  it("a quote with no reference renders the quote alone", async () => {
    const book = sampleBook({ closing: { quote: "Go well.", note: [] } });
    const r = await renderReader({ book, assetBase: "/b" });
    unmount = r.unmount;
    const plate = r.el.querySelector(".page--closing")!;
    expect(plate.querySelector(".closing-verse")?.textContent).toBe("Go well.");
    expect(plate.querySelector(".closing-ref")).toBeNull();
  });

  it("a book on the old fields renders exactly as before", async () => {
    const r = await renderReader({ book: sampleBook(), assetBase: "/b" });
    unmount = r.unmount;
    const plate = r.el.querySelector(".page--closing")!;
    expect(plate.querySelector(".closing-verse")?.textContent).toBe("A line to close on.");
    expect(plate.querySelector(".closing-ref")?.textContent).toBe("Someone, 1");
    expect(plate.querySelector(".closing-note p")?.textContent).toBe("Thanks for reading.");
  });
});

describe("reading events carry the edition", () => {
  // The reader sends `opened` when the book first comes into view. happy-dom's
  // IntersectionObserver never reports, so take it away and the reader opens
  // on mount, as it does in a browser without one.
  let saved: unknown;
  let unmount: (() => Promise<void>) | undefined;
  beforeEach(() => {
    const g = globalThis as { IntersectionObserver?: unknown };
    saved = g.IntersectionObserver;
    delete g.IntersectionObserver;
  });
  afterEach(async () => {
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = saved;
    await unmount?.();
    unmount = undefined;
  });

  it("from Book.edition, its label", async () => {
    const events: ReadingEvent[] = [];
    const book = sampleBook({
      slug: "sample-for-leaders",
      edition: { of: "sample-book", label: "for business leaders" },
    });
    const r = await renderReader({ book, assetBase: "/b", onEvent: (e) => events.push(e) });
    unmount = r.unmount;
    expect(events.length).toBeGreaterThan(0);
    expect(events[0]).toMatchObject({ type: "opened", book: "sample-for-leaders" });
    for (const e of events) expect(e.edition).toBe("for business leaders");
  });

  it("and no edition key when the book has none", async () => {
    const events: ReadingEvent[] = [];
    const r = await renderReader({ book: sampleBook(), assetBase: "/b", onEvent: (e) => events.push(e) });
    unmount = r.unmount;
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect("edition" in e).toBe(false);
  });
});

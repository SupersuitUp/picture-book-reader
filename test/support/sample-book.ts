import type { Book } from "../../src/types";

/** A synthetic three-spread book. No real book's words or art. */
export function sampleBook(over: Partial<Book> = {}): Book {
  return {
    slug: "sample-book",
    title: "A Sample Book",
    subtitle: "Three pages to test the reader",
    author: "Test Author",
    shareHint: "Share the sample",
    layout: "full-spread",
    spreads: [
      { n: 1, lines: ["The first page says one thing."] },
      { n: 2, lines: ["The second page says another."] },
      { n: 3, lines: ["The third page ends it."] },
    ],
    closingVerse: "A line to close on.",
    closingVerseRef: "Someone, 1",
    closingNote: ["Thanks for reading."],
    hasAudio: true,
    ...over,
  } as Book;
}

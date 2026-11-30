// The book manifest. This is what makes a book a book: identity + spread text +
// closing + theme. It carries NO player code. One manifest per book lives in the
// platform's content/ dir; the assets (webp art + mp3 narration) live under
// `${assetBase}/spreads/*` and `${assetBase}/audio/*`.

export type SpreadPos =
  | "bottom" | "top" | "center"
  | "bottom-right" | "bottom-left" | "top-right" | "top-left";

export type Spread = {
  n: number;
  lines: string[];
  /** where the overlaid caption sits on the art, to keep words off key detail */
  pos?: SpreadPos;
};

/** Per-book paint register. Every field is optional; unset falls back to the
 *  warm-desk defaults declared on `.pbr-stage` in reader.css. */
export type BookTheme = Partial<{
  desk: string;
  deskGlow: string;
  paper: string;
  ink: string;
  gold: string;
  goldDeep: string;
  wisp: string;
}>;

/** A text-only front-matter page between the cover and spread 1 (e.g. "A note
 *  before you begin"). The left page is a title plate (`eyebrow`, then the
 *  book's title and subtitle); the right page is the note. It has its own
 *  hash (`#note`) and, when the book `hasAudio`, its own narration clip at
 *  `${assetBase}/audio/front-note.mp3`, which must exist in the bucket or
 *  listen-along stops on the note. It is not a spread: the counter, spread
 *  numbers, `#N` hashes and print are unchanged by it. */
export type BookFront = {
  /** small caps line above the note, e.g. "A note before you begin" */
  kicker: string;
  /** the note's paragraphs, verbatim */
  lines: string[];
  /** signs the note, e.g. "Gary" */
  signature?: string;
  /** small caps line above the title on the left plate, e.g. "Second Edition" */
  eyebrow?: string;
  /** turns `phrase` (wherever it appears in `lines`) into a link that opens in
   *  a new tab. The flipbook forwards taps on it instead of turning the page. */
  link?: { phrase: string; href: string };
};

/** What the closing plate says after the story. Every part is optional but the
 *  note: a book may close on a quotation (a verse, a line from someone) with its
 *  reference, or on a note alone. */
export type BookClosing = {
  /** the quotation shown first on the closing plate; unset = no quotation */
  quote?: string;
  /** whom or where the quotation is from; unset = no reference line */
  quoteRef?: string;
  /** the closing note's paragraphs */
  note: string[];
};

/** A sister edition of another book: the same book retold for another reader. */
export type BookEdition = {
  /** the slug of the book this is an edition of */
  of: string;
  /** what makes this edition its own, e.g. "for business leaders". Reading
   *  events carry it as `edition`. */
  label: string;
};

export type Book = {
  slug: string;
  title: string;
  subtitle: string;
  author: string;
  refrain?: string;
  shareHint: string;
  layout: "full-spread" | "art-and-text";
  /** the closing plate's quotation, reference and note. Wins over the three
   *  older fields below, which stay as an alias (see `closingOf`). */
  closing?: BookClosing;
  /** @deprecated use `closing.quote` */
  closingVerse?: string;
  /** @deprecated use `closing.quoteRef` */
  closingVerseRef?: string;
  /** @deprecated use `closing.note` */
  closingNote?: string[];
  /** set when this book is a sister edition of another; see BookEdition */
  edition?: BookEdition;
  /** optional front-matter note page after the cover; see BookFront. Unset =
   *  the book opens cover -> spread 1 exactly as before. */
  front?: BookFront;
  spreads: Spread[];
  theme?: BookTheme;
  /** short line for the library gallery card */
  tagline?: string;
  /** whether narration mp3s exist under `${assetBase}/audio/`; hides the
   *  listen button when false */
  hasAudio?: boolean;
  /** ElevenLabs voice id to narrate THIS book, overriding the script default.
   *  Use when a book needs a specific narrator (e.g. one that pronounces another
   *  language well). Unset falls back to the generate-narration default voice. */
  narratorVoiceId?: string;
  /** exact spoken text for the cover narration clip. Set this when the cover
   *  ART shows different words than `title`/`subtitle` (e.g. a diegetic title in
   *  another language), so the cover audio says exactly what the cover shows.
   *  When unset, the cover clip is built from `title. subtitle. Written by author`. */
  coverNarration?: string;
  /** hand-set topic tags; merged over (and winning against) the generated
   *  tags in content/tags.generated.ts for library search/filter */
  tags?: string[];
  /** provenance of the front cover: proof it was GENERATED through the image
   *  pipeline rather than hand-produced. Carries the model, the exact prompt, and
   *  every reference image by path. The reader ignores it; the stranger-book
   *  publish endpoint REQUIRES it, so a cover that skipped the generator (which has
   *  no recipe) cannot ship. Committed books do not set it (their provenance lives
   *  in their content file), and they never touch that endpoint. */
  coverRecipe?: {
    model: string;
    prompt: string;
    references: string[];
    generatedAt?: string;
  };
  /** meditative loop-mode: when true, the listen-along player seamlessly
   *  restarts at the first plate after the closing plate's track ends instead
   *  of stopping, and the reader suppresses the "The End" end screen. For
   *  loop-books (e.g. a vibes/headspace loop) that have no arc and are meant to
   *  play continuously. Default false — non-loop books are unaffected. */
  loop?: boolean;
};

/** The closing plate's words, from `book.closing` or else the older
 *  `closingVerse`, `closingVerseRef` and `closingNote`. An empty string is no
 *  quotation, so a book with no verse shows no verse line and no reference. */
export function closingOf(book: Book): BookClosing {
  const c: BookClosing = book.closing ?? {
    quote: book.closingVerse,
    quoteRef: book.closingVerseRef,
    note: book.closingNote ?? [],
  };
  const out: BookClosing = { note: c.note ?? [] };
  if (c.quote) out.quote = c.quote;
  if (c.quoteRef) out.quoteRef = c.quoteRef;
  return out;
}

/** CSS custom-property map derived from a BookTheme, applied as inline style on
 *  the reader stage so per-book tokens override the defaults. */
export function themeVars(theme?: BookTheme): Record<string, string> {
  if (!theme) return {};
  const map: Record<string, string | undefined> = {
    "--desk": theme.desk,
    "--desk-glow": theme.deskGlow,
    "--paper": theme.paper,
    "--ink": theme.ink,
    "--gold": theme.gold,
    "--gold-deep": theme.goldDeep,
    "--wisp": theme.wisp,
  };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) if (v) out[k] = v;
  return out;
}

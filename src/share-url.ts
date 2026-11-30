/**
 * The URL the reader's default share hands out. Attribution params
 * (?via=CODE) ride along; the #spread/#end position hash NEVER does —
 * a shared link always opens the book at the cover (Gary, 2026-07-16,
 * the "/s/<token>#end" bug).
 */
export function shareUrlFrom(loc: {
  origin: string;
  pathname: string;
  search: string;
}): string {
  return loc.origin + loc.pathname + loc.search;
}

import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";

// THE STUCK HALF-TURNED PAGE ON iPHONE (Gary, 2026-11-30, mobile Safari, both
// orientations, on books.garysheng.com and the legacy honestaibook.com reader).
// The counter and the left page moved on while the right half of the book kept
// showing one frozen frame of an old page turn. StPageFlip redraws every page's
// style on every animation frame, so the DOM cannot hold a half-turned page: what
// stuck was WebKit's PAINT of the turning page, not the page itself.
//
// The one thing both readers share around the page curl is a CSS `filter:
// drop-shadow(...)` on the flipbook's own ancestor (`.book-shadow`). That makes
// WebKit re-render four large blurs over the whole book on every frame of every
// turn, and it is the same subtree WebKit fails to paint at all at phone pixel
// density in Playwright's WebKit (book blank at deviceScaleFactor 2 and 3,
// painted the moment the filter is removed).
//
// So on touch devices the flipbook gets NO filtered ancestor. The same shadow is
// drawn by `.book-silhouette`, a sibling BEHIND the book with an equal box-shadow,
// which never contains the animating pages. Desktop keeps the filter untouched.

const css = readFileSync(
  resolve(__dirname, "../src/reader.css"),
  "utf8"
);
const tsx = readFileSync(
  resolve(__dirname, "../src/BookReader.tsx"),
  "utf8"
);

const TOUCH_QUERY = "@media (hover: none) and (pointer: coarse)";

/** The body of every `@media <query> { ... }` block with this exact query. */
function mediaBodies(source: string, query: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const at = source.indexOf(query, from);
    if (at < 0) return out;
    const open = source.indexOf("{", at);
    let depth = 0;
    let i = open;
    for (; i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}" && --depth === 0) break;
    }
    out.push(source.slice(open + 1, i));
    from = i;
  }
}

/** The declarations of the first top-level-looking rule for `selector`. */
function ruleBody(source: string, selector: string): string | null {
  const re = new RegExp(`(^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`);
  const m = source.match(re);
  return m ? m[2] : null;
}

/** "drop-shadow(0 3px 8px rgba(...)) drop-shadow(...)" -> ["0 3px 8px rgba(...)", ...] */
function shadowLayers(decl: string, fn: "drop-shadow" | null): string[] {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  if (fn) {
    return [...decl.matchAll(/drop-shadow\(((?:[^()]|\([^()]*\))*)\)/g)].map((m) => norm(m[1]));
  }
  // box-shadow: split on commas that are not inside rgba(...)
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of decl) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(norm(cur));
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(norm(cur));
  return parts;
}

describe("touch devices: no filter on the flipbook's ancestor", () => {
  const touch = mediaBodies(css, TOUCH_QUERY).join("\n");

  it("turns the .book-shadow filter off on touch devices", () => {
    const body = ruleBody(touch, ".book-shadow");
    expect(body, `${TOUCH_QUERY} must style .book-shadow`).not.toBeNull();
    expect(body).toMatch(/filter:\s*none/);
  });

  it("draws the same shadow from a silhouette that holds no pages", () => {
    const desktop = ruleBody(css, ".book-shadow");
    expect(desktop).not.toBeNull();
    const want = shadowLayers(desktop!.match(/filter:([^;]*);/)![1], "drop-shadow");
    expect(want.length).toBeGreaterThan(0);

    const sil = ruleBody(touch, ".book-silhouette");
    expect(sil, `${TOUCH_QUERY} must give .book-silhouette its shadow`).not.toBeNull();
    const got = shadowLayers(sil!.match(/box-shadow:([^;]*);/)![1], null);
    expect(got).toEqual(want);
  });

  it("keeps the silhouette invisible everywhere else", () => {
    const base = ruleBody(css, ".book-silhouette");
    expect(base).not.toBeNull();
    expect(base).toMatch(/display:\s*none/);
  });

  it("renders the silhouette as a sibling of the flipbook, never around it", () => {
    const sil = tsx.indexOf('className={`book-silhouette');
    const flip = tsx.indexOf("{flipbook}</Suspense>");
    expect(sil, "BookReader renders .book-silhouette").toBeGreaterThan(-1);
    expect(flip).toBeGreaterThan(-1);
    // self-closing and placed before the book, so it paints underneath it
    expect(tsx.slice(sil, flip)).toMatch(/\/>/);
    expect(sil).toBeLessThan(flip);
  });
});

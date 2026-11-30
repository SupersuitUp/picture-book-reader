import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Every class the reader's markup uses is styled by reader.css.
 *
 * The reader grew up inside a Tailwind app, and a few layout utilities (flex,
 * gap-7, w-full, text-sm...) came from the HOST's Tailwind, not from
 * reader.css. A page with no Tailwind (the mount bundle on a static page) then
 * lost the column layout and the counter's type. reader.css now carries those
 * rules itself, scoped to `.pbr-stage` and with Tailwind's own values, so a
 * Tailwind host renders exactly as before and any other host renders the same.
 */

const src = (f: string) => readFileSync(join(__dirname, "../src", f), "utf8");

// Classes that are hooks for a host or an extension, with no style of their own.
const HOOKS = new Set(["page--front-note", "page--spread-l"]);

function markupClasses(): string[] {
  const out = new Set<string>();
  for (const f of ["BookReader.tsx", "RotateHint.tsx"]) {
    for (const m of src(f).matchAll(/className="([^"]*)"/g)) {
      for (const c of m[1].split(/\s+/)) if (c) out.add(c);
    }
  }
  return [...out].sort();
}

function cssClasses(): Set<string> {
  const out = new Set<string>();
  for (const m of src("reader.css").matchAll(/\.((?:[a-zA-Z0-9_-]|\\.)+)/g)) {
    out.add(m[1].replace(/\\(.)/g, "$1"));
  }
  return out;
}

describe("reader.css styles every class the reader's markup uses", () => {
  it("no class depends on the host's Tailwind", () => {
    const css = cssClasses();
    const missing = markupClasses().filter((c) => !HOOKS.has(c) && !css.has(c));
    expect(missing).toEqual([]);
  });
});

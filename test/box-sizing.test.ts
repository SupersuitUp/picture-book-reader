// Gary, 2026-11-30, iPhone, the company library: the left-page text on the note
// spread and the closing plate sat right of center. .plate-inner is width:100%
// with padding:9%; on a host page with no global border-box reset (the library
// has no Tailwind) it measured 118% wide and slid right by ~9%. The reader must
// size its own boxes, whatever the host does.
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";

const css = readFileSync(path.join(__dirname, "../src/reader.css"), "utf8");

describe("the reader sets its own box sizing", () => {
  it("every element inside the reader stage is border-box", () => {
    expect(css).toMatch(/\.pbr-stage,\s*\.pbr-stage \*,\s*\.pbr-stage \*::before,\s*\.pbr-stage \*::after\s*\{\s*box-sizing:\s*border-box;?\s*\}/);
  });
});

// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sampleBook } from "./support/sample-book";

/**
 * The BUILT mount bundle, not the source: a static page gets only this file
 * and reader.css, so the file itself must carry React, react-dom and
 * react-pageflip, and must import nothing. Run `pnpm build` first; `pnpm
 * check` and the publish workflow do.
 */

const dist = (f: string) => join(__dirname, "../dist", f);
const need = (f: string) => {
  if (!existsSync(dist(f))) throw new Error(`dist/${f} is missing: run \`pnpm build\` before the tests`);
  return readFileSync(dist(f), "utf8");
};

describe("the built mount bundle", () => {
  it("imports nothing: React and react-pageflip are inside", () => {
    for (const f of ["mount.js", "mount.global.js"]) {
      const src = need(f);
      expect(src).not.toMatch(/\bimport\s*\(/);
      expect(src).not.toMatch(/(^|[;\n])\s*import\s*[\w{*]/);
      expect(src).not.toMatch(/\brequire\(["']react/);
    }
  });

  it("the library build keeps React, react-dom and react-pageflip outside", () => {
    const src = need("index.js");
    expect(src.startsWith('"use client";')).toBe(true);
    expect(src).toMatch(/from "react"/);
    expect(src).toMatch(/import\("react-pageflip"\)/);
    expect(src).not.toMatch(/react-jsx-runtime\.production/);
  });

  it("the classic script sets window.PictureBookReader.mountReader, which renders a book", async () => {
    const src = need("mount.global.js");
    // run it as a page runs a classic <script>. In a browser its top-level
    // `var PictureBookReader` becomes a global; eval of a "use strict" script
    // keeps vars local, so hand it to the global by name, as the page sees it
    (0, eval)(src + "\n;globalThis.PictureBookReader = PictureBookReader;");
    const api = (globalThis as unknown as { PictureBookReader?: { mountReader?: Function } }).PictureBookReader;
    expect(typeof api?.mountReader).toBe("function");
    const el = document.createElement("div");
    document.body.appendChild(el);
    const handle = api!.mountReader!(el, {
      book: sampleBook(),
      resolveAsset: (kind: string, name: string) => `/f/${kind}/${name}?lk=K`,
    });
    for (let i = 0; i < 40 && !el.querySelector("img.cover-art"); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(el.querySelector("img.cover-art")?.getAttribute("src")).toBe("/f/art/spread-00-cover.webp?lk=K");
    handle.unmount();
    el.remove();
  });

  it("reader.css ships as its own file, identical to the source", () => {
    expect(need("reader.css")).toBe(readFileSync(join(__dirname, "../src/reader.css"), "utf8"));
  });
});

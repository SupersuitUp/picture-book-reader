// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { mountReader } from "../src/mount";
import { sampleBook } from "./support/sample-book";
import { settle } from "./support/render";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * mountReader(element, props): the reader for a page with no React build of
 * its own. The host hands it an element and the same props the React
 * component takes, and gets back a handle to update or remove it.
 */

const lk = (kind: "art" | "audio", name: string) =>
  `/files/${kind === "art" ? "spreads" : "audio"}/${name}?lk=K`;

describe("mountReader", () => {
  const cleanup: Array<() => void> = [];
  afterEach(() => {
    while (cleanup.length) cleanup.pop()!();
  });

  it("renders the reader into the element, every image through the resolver", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    let handle!: ReturnType<typeof mountReader>;
    await act(async () => {
      handle = mountReader(el, { book: sampleBook(), resolveAsset: lk });
    });
    await settle();
    cleanup.push(() => el.remove());
    expect(el.querySelector(".pbr-stage")).not.toBeNull();
    const cover = el.querySelector("img.cover-art");
    expect(cover?.getAttribute("src")).toBe("/files/spreads/spread-00-cover.webp?lk=K");
    const srcs = [...el.querySelectorAll("img")].map((i) => i.getAttribute("src")).filter(Boolean);
    expect(srcs.length).toBeGreaterThan(3);
    for (const s of srcs) expect(s).toMatch(/\?lk=K$/);
    await act(async () => handle.unmount());
    expect(el.innerHTML).toBe("");
  });

  it("update() re-renders with new props", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    let handle!: ReturnType<typeof mountReader>;
    await act(async () => {
      handle = mountReader(el, { book: sampleBook(), assetBase: "/a" });
    });
    await settle();
    expect(el.querySelector("img.cover-art")?.getAttribute("src")).toBe("/a/spreads/spread-00-cover.webp");
    await act(async () => handle.update({ book: sampleBook(), assetBase: "/b" }));
    await settle();
    expect(el.querySelector("img.cover-art")?.getAttribute("src")).toBe("/b/spreads/spread-00-cover.webp");
    await act(async () => handle.unmount());
    el.remove();
  });

  it("refuses a missing element with a plain message", () => {
    expect(() => mountReader(null as unknown as Element, { book: sampleBook(), assetBase: "/a" })).toThrow(
      /mountReader needs an element/
    );
  });
});

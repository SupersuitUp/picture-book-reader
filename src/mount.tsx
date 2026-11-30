/**
 * mountReader(element, props): the reader for a page with no React build.
 *
 * Built as a self-contained browser bundle with React, react-dom and
 * react-pageflip inside (`dist/mount.js` as an ES module, `dist/mount.global.js`
 * as a classic script that sets `window.PictureBookReader`). A static page
 * loads it, loads `reader.css`, and passes the book manifest as JSON:
 *
 *   <link rel="stylesheet" href=".../reader.css">
 *   <div id="book"></div>
 *   <script type="module">
 *     import { mountReader } from ".../mount.js";
 *     mountReader(document.getElementById("book"), { book, assetBase: "/books/x" });
 *   </script>
 *
 * The props are the React component's props, unchanged.
 */
import { createRoot } from "react-dom/client";
import { PictureBookReader, type PictureBookReaderProps } from "./BookReader";

export type { PictureBookReaderProps } from "./BookReader";
export type { Book, BookClosing, BookEdition, BookFront, BookTheme, Spread } from "./types";
export type { AssetKind, AssetResolver } from "./assets";
export type { ReadingEvent } from "./reading-events";
export { assetsAt } from "./assets";
export { closingOf } from "./types";

export type MountedReader = {
  /** re-render with new props (a new book, a new resolver, a new callback) */
  update(props: PictureBookReaderProps): void;
  /** remove the reader and empty the element */
  unmount(): void;
};

export function mountReader(element: Element, props: PictureBookReaderProps): MountedReader {
  if (!element || typeof (element as Element).appendChild !== "function") {
    throw new Error("mountReader needs an element to render into; got " + String(element));
  }
  const root = createRoot(element);
  root.render(<PictureBookReader {...props} />);
  return {
    update(next) {
      root.render(<PictureBookReader {...next} />);
    },
    unmount() {
      root.unmount();
    },
  };
}

export default mountReader;

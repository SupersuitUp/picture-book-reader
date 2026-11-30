import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PictureBookReader, type PictureBookReaderProps } from "../../src/BookReader";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Render the reader into a fresh element and let the lazy flipbook load. */
export async function renderReader(props: PictureBookReaderProps) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  let root!: Root;
  await act(async () => {
    root = createRoot(el);
    root.render(<PictureBookReader {...props} />);
  });
  await settle();
  return {
    el,
    unmount: async () => {
      await act(async () => root.unmount());
      el.remove();
    },
  };
}

export async function settle(ms = 200) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

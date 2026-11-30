import { describe, expect, it } from "vitest";
import { shareUrlFrom } from "../src/share-url";

// The "/s/<token>#end" bug (Gary, 2026-07-16): the reader's default share
// handed out window.location.href verbatim, so sharing from the closing
// plate dropped recipients at the end of the book. No share URL ever
// carries the position hash.
describe("shareUrlFrom (reader default share)", () => {
  it("drops the #end hash from a solo link", () => {
    expect(
      shareUrlFrom({
        origin: "https://books.garysheng.com",
        pathname: "/s/XvsttTMnUZLMmSonIDL4",
        search: "",
        hash: "#end",
      } as unknown as Location)
    ).toBe("https://books.garysheng.com/s/XvsttTMnUZLMmSonIDL4");
  });

  it("drops a mid-book #spread hash", () => {
    expect(
      shareUrlFrom({
        origin: "https://books.garysheng.com",
        pathname: "/take-this-fire",
        search: "",
        hash: "#17",
      } as unknown as Location)
    ).toBe("https://books.garysheng.com/take-this-fire");
  });

  it("keeps attribution query params", () => {
    expect(
      shareUrlFrom({
        origin: "https://books.garysheng.com",
        pathname: "/be-kingdom",
        search: "?via=FIRE-ES4C",
        hash: "#end",
      } as unknown as Location)
    ).toBe("https://books.garysheng.com/be-kingdom?via=FIRE-ES4C");
  });
});

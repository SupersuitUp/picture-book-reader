import { describe, expect, it } from "vitest";
import {
  ROTATE_HINT_MAX_WIDTH,
  ROTATE_HINT_QUERY,
  isHandheldPortrait,
  shouldShowRotateHint,
} from "../src/rotate-hint";

// Every book on the platform is a two-page SPREAD, so a portrait phone squeezes
// two half-pages into ~390px and the art becomes unreadable (Alex Park,
// 2026-08-05: "I wish this was more mobile friendly"). The reader invites a
// rotation. These tests pin WHO gets asked, because the failure modes are both
// embarrassing: nagging a desktop reader to turn a phone they are not holding,
// and staying silent on the phone that actually needed it.

const phone = { width: 390, height: 844, coarsePointer: true };
const phoneLandscape = { width: 844, height: 390, coarsePointer: true };
const tabletPortrait = { width: 1024, height: 1366, coarsePointer: true };
const narrowDesktop = { width: 420, height: 900, coarsePointer: false };

describe("isHandheldPortrait", () => {
  it("matches a phone held upright", () => {
    expect(isHandheldPortrait(phone)).toBe(true);
  });

  it("does not match once that phone is turned", () => {
    expect(isHandheldPortrait(phoneLandscape)).toBe(false);
  });

  it("does not match a portrait tablet, which has room for the spread", () => {
    expect(isHandheldPortrait(tabletPortrait)).toBe(false);
  });

  it("does not match a narrow DESKTOP window: no phone to turn", () => {
    expect(isHandheldPortrait(narrowDesktop)).toBe(false);
  });

  it("treats the breakpoint as inclusive, matching the CSS", () => {
    expect(
      isHandheldPortrait({
        width: ROTATE_HINT_MAX_WIDTH,
        height: 900,
        coarsePointer: true,
      })
    ).toBe(true);
    expect(
      isHandheldPortrait({
        width: ROTATE_HINT_MAX_WIDTH + 1,
        height: 900,
        coarsePointer: true,
      })
    ).toBe(false);
  });
});

describe("shouldShowRotateHint", () => {
  it("asks a portrait phone that has not answered yet", () => {
    expect(
      shouldShowRotateHint({ enabled: true, resolved: false, viewport: phone })
    ).toBe(true);
  });

  it("never asks twice in a session", () => {
    expect(
      shouldShowRotateHint({ enabled: true, resolved: true, viewport: phone })
    ).toBe(false);
  });

  it("stays silent where the surface disabled it (embeds)", () => {
    expect(
      shouldShowRotateHint({ enabled: false, resolved: false, viewport: phone })
    ).toBe(false);
  });
});

describe("ROTATE_HINT_QUERY", () => {
  // The component listens on this string; reader.css styles the same case at
  // the same breakpoint. If they drift, the panel shows where it is not styled.
  it("carries all three conditions at the shared breakpoint", () => {
    expect(ROTATE_HINT_QUERY).toContain("(orientation: portrait)");
    expect(ROTATE_HINT_QUERY).toContain(`(max-width: ${ROTATE_HINT_MAX_WIDTH}px)`);
    expect(ROTATE_HINT_QUERY).toContain("(pointer: coarse)");
  });

  it("uses the breakpoint reader.css already uses for portrait phones", () => {
    expect(ROTATE_HINT_MAX_WIDTH).toBe(700);
  });
});

// Decision logic for the "turn your phone sideways" invitation, kept pure so it
// can be tested without a DOM.
//
// WHY IT EXISTS: every book on the platform is a two-page SPREAD. In portrait on
// a phone the spread has to fit two half-pages across ~390px, so each half lands
// near 180px wide and the art is unreadable (Alex Park, 2026-08-05, on How
// America Trumped Its Debt: "I wish this was more mobile friendly"). Rotating is
// a two-second fix the reader cannot discover on their own, so the reader asks.

/** Matches reader.css's existing portrait-phone breakpoint. One convention, not two. */
export const ROTATE_HINT_MAX_WIDTH = 700;

/**
 * The hint is for HANDHELD portrait only.
 *
 * - `orientation: portrait` and a narrow viewport: the spread is squeezed.
 * - `pointer: coarse`: a touch device, which is the only kind that can be
 *   rotated. A desktop browser dragged narrow gets nothing, because "turn your
 *   phone" is nonsense advice to someone holding a mouse.
 */
export const ROTATE_HINT_QUERY =
  `(orientation: portrait) and (max-width: ${ROTATE_HINT_MAX_WIDTH}px) and (pointer: coarse)`;

/** sessionStorage key. Session-scoped on purpose: a reader who has already
 *  answered the invitation (by rotating, or by choosing portrait) is not asked
 *  again while browsing the rest of the library. */
export const ROTATE_HINT_KEY = "pbr:rotate-hint-resolved";

export type Viewport = {
  width: number;
  height: number;
  /** the device reports a coarse (touch) primary pointer */
  coarsePointer: boolean;
};

/** The viewport half of the rule, expressed without matchMedia so it is testable. */
export function isHandheldPortrait(v: Viewport): boolean {
  return v.coarsePointer && v.height > v.width && v.width <= ROTATE_HINT_MAX_WIDTH;
}

export type RotateHintInput = {
  /** the surface wants the hint at all (embeds pass false) */
  enabled: boolean;
  /** the reader already rotated, or already chose to stay in portrait */
  resolved: boolean;
  viewport: Viewport;
};

export function shouldShowRotateHint({
  enabled,
  resolved,
  viewport,
}: RotateHintInput): boolean {
  if (!enabled || resolved) return false;
  return isHandheldPortrait(viewport);
}

/** Reads the session flag defensively: Safari private mode throws on access. */
export function readResolved(storage?: Storage | null): boolean {
  try {
    return storage?.getItem(ROTATE_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeResolved(storage?: Storage | null): void {
  try {
    storage?.setItem(ROTATE_HINT_KEY, "1");
  } catch {
    /* private mode, quota, or a blocked third-party frame */
  }
}

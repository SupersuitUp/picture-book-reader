export { PictureBookReader, default } from "./BookReader";
export type { PictureBookReaderProps } from "./BookReader";
export type { Book, BookClosing, BookEdition, BookFront, Spread, SpreadPos, BookTheme } from "./types";
export { bookGeometry, coverSrc, spreadSrc } from "./geometry";
export { assetsAt } from "./assets";
export type { AssetKind, AssetResolver, AssetSource } from "./assets";
export type { BookGeometry } from "./geometry";
export { closingOf, themeVars } from "./types";
export { initiallyEngaged, engagesOn } from "./engagement";
export type { EngagementSignal } from "./engagement";
export { claimPlayback } from "./exclusive-playback";
export { createReadingTracker, IDLE_CAP_MS } from "./reading-events";
export type { ReadingEvent, ReadingTracker, PageFacts, PageKey, Via, Entry } from "./reading-events";
export {
  NarrationPrefetcher,
  narrationTargets,
  nextNarrationSpread,
  prefetchTargetsFor,
} from "./narration-prefetch";
export { RotateHint } from "./RotateHint";
export {
  ROTATE_HINT_KEY,
  ROTATE_HINT_MAX_WIDTH,
  ROTATE_HINT_QUERY,
  isHandheldPortrait,
  shouldShowRotateHint,
} from "./rotate-hint";

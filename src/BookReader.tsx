"use client";

import { useKaraoke } from "./useKaraoke";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useEffect,
  lazy,
  Suspense,
  type ReactNode,
  type CSSProperties,
} from "react";
import type { Book } from "./types";
import { closingOf, themeVars } from "./types";
import { shareUrlFrom } from "./share-url";
import { RotateHint } from "./RotateHint";
import { engagesOn, initiallyEngaged } from "./engagement";
import { claimPlayback } from "./exclusive-playback";
import { emphasisForWords, parseEmphasis, stripEmphasis } from "./emphasis";
import { spreadArtWindow } from "./art-window";
import { bookGeometry, coverSrc, pad2, spreadSrc } from "./geometry";
import type { AssetResolver, AssetSource } from "./assets";
import { NarrationPrefetcher } from "./narration-prefetch";
import { createReadingTracker, type ReadingEvent, type ReadingTracker, type Via, type PageKey } from "./reading-events";

/**
 * Render caption text with `*emphasis*` as italics.
 *
 * Captions are manuscript-verbatim, so markup arrives here as literal
 * characters unless something draws it. See `emphasis.ts` for why the fix
 * belongs in the reader rather than in the manuscript.
 */
function CaptionText({ text }: { text: string }) {
  return (
    <>
      {parseEmphasis(text).map((seg, i) =>
        seg.em ? <em key={i}>{seg.text}</em> : <span key={i}>{seg.text}</span>
      )}
    </>
  );
}

// Framework-agnostic: React.lazy defers the react-pageflip import to the client
// (it touches window), and a mount guard prevents SSR of the flipbook — the same
// effect as next/dynamic({ssr:false}) without coupling this package to Next.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const HTMLFlipBook = lazy(() => import("react-pageflip") as Promise<{ default: any }>);

// listen-along playback speeds, cycled by tapping the rate button. Four stops, not
// five: 1.25 and 1.75 are close enough to their neighbours that the extra taps cost
// more than the granularity is worth. Matches the rance-proposal deck's toggle.
const RATES = [1, 1.3, 1.7, 2];

type FlipEvent = { data: number };
type FlipBookHandle = {
  pageFlip: () => {
    flipNext: () => void;
    flipPrev: () => void;
    turnToPage?: (page: number) => void;
    getState?: () => string;
  };
};

// Page math (cover, the optional front note, spreads, closing plate) lives in
// geometry.ts as pure functions, so it is tested without a DOM and the player
// carries no book-specific constants. With no `book.front` it is the old math.

/** A front-note line: `*emphasis*` as italics, and the note's link phrase as a
 *  real link. The link opens in a NEW TAB so the reader keeps its place, and the
 *  flipbook forwards taps on it (clickEventForward) instead of turning a page. */
function FrontLine({ text, link }: { text: string; link?: { phrase: string; href: string } }) {
  if (!link || !text.includes(link.phrase)) return <CaptionText text={text} />;
  const parts = text.split(link.phrase);
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {part && <CaptionText text={part} />}
          {i < parts.length - 1 && (
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="front-link"
            >
              {link.phrase}
            </a>
          )}
        </span>
      ))}
    </>
  );
}

export type PictureBookReaderProps = {
  /** the book manifest (identity + spreads + theme) */
  book: Book;
  /** base URL for this book's files: art under `<assetBase>/spreads/`,
   *  narration under `<assetBase>/audio/`. The default for `resolveAsset`. */
  assetBase?: string;
  /** where each file is fetched from, when the files are not plain paths under
   *  one base (a key on every request, a signed URL per file). Called with
   *  `("art", "spread-01.webp")`, `("audio", "spread-01.mp3")`,
   *  `("audio", "spread-01.timings.json")` and so on; see assets.ts. It wins
   *  over `assetBase`. The reader re-reads it only when the address it gives
   *  for the cover changes, so an inline function is safe. */
  resolveAsset?: AssetResolver;
  /** universe/extension flourish rendered at the top of the closing plate
   *  (e.g. the Nation of Fire breathing wisp). Optional; base ships nothing. */
  closingOrnament?: ReactNode;
  /** host-app content shown below the book once the reader reaches the end
   *  (e.g. a guestbook). Rendered OUTSIDE the frozen flipbook subtree, so it
   *  may hold live state without triggering phantom flips. */
  endSlot?: ReactNode;
  /** host-app content shown IN the empty right half beside the closed back
   *  cover once the reader reaches the end — the top half; the share CTA
   *  keeps the bottom half (e.g. the guestbook). Same live-state safety as
   *  endSlot: a sibling of the frozen flipbook, never inside it. */
  endPanel?: ReactNode;
  /** called once per mount, the first time the reader reaches the closing
   *  plate — the host app's "this reader finished the book" signal. */
  onFinished?: () => void;
  /** called whenever the visible spread changes (1..N; cover and closing
   *  plate excluded) — the host app's "reader is here" signal, for saving
   *  reading position. */
  onSpreadChange?: (spread: number) => void;
  /** replaces the default share behavior (navigator.share / copy-URL) when
   *  set — the host app renders its own share UI (e.g. a two-option sheet). */
  onShare?: () => void;
  /** when set, the reader drives this externally-owned <audio> element instead
   *  of rendering its own — so a continuous session's host can keep ONE audio
   *  element alive across in-place book swaps (the screen-off guarantee). */
  externalAudioRef?: import("react").RefObject<HTMLAudioElement | null>;
  /** mount already narrating (a continuously-swapped-in book). Default false. */
  startListening?: boolean;
  /** spread to open at: 0 = cover (default), 1..N a page, N+1 the closing
   *  plate. Lets the host resume a partly-read book. */
  startAtSpread?: number;
  /** a continuous "keep playing" session is running: at the closing-plate
   *  track end, call `onAdvance` instead of stopping playback. */
  continuousActive?: boolean;
  /** called at the closing-plate track end when `continuousActive` — the host
   *  plays the chime, resolves the next unplayed book, and swaps it in. */
  onAdvance?: () => void;
  /** render the "keep playing next" toggle in the control bar (library
   *  readers only; solo readers pass false/omit). */
  showContinuousToggle?: boolean;
  /** controlled on/off state of that toggle. */
  continuousOn?: boolean;
  /** user tapped the toggle. */
  onToggleContinuous?: () => void;
  /** title of the next queued book, shown as a "Next: …" beat on the closing
   *  plate while continuous is on; null/undefined = nothing queued. */
  nextUpTitle?: string | null;
  /** called when the reader asks for a print-ready PDF. When unset the button
   *  does not render at all, so a host that has no print route is unchanged.
   *  The host owns the fetch and the download; the reader only owns the affordance. */
  onPrint?: () => void;
  /** a print build is in flight — the button says so and stops taking taps.
   *  A cold build is tens of seconds, so a silent button reads as broken. */
  printBusy?: boolean;
  /** show the once-per-session "turn your phone sideways" invitation on a
   *  portrait handheld. Default true. Embeds pass false: a full-bleed panel
   *  inside somebody else's iframe is the host page's call, not ours. */
  rotateHint?: boolean;
  /** reading events (opened, page left with its seconds, audio, speed, deep
   *  links, finish, print, close). Unset = the reader tracks nothing at all.
   *  The host decides where they go; see reading-events.ts. */
  onEvent?: (event: ReadingEvent) => void;
};

/**
 * The reusable page-turning, listen-along picture-book reader. Universe-agnostic:
 * everything book-specific arrives via the `book` manifest and its files
 * (`assetBase` or `resolveAsset`).
 * Extension layers (nof-picture-book-reader) compose over it via props/slots.
 */
export function PictureBookReader({
  book,
  assetBase,
  resolveAsset,
  closingOrnament,
  endSlot,
  endPanel,
  onFinished,
  onSpreadChange,
  onShare,
  externalAudioRef,
  startListening,
  startAtSpread,
  continuousActive,
  onAdvance,
  showContinuousToggle,
  continuousOn,
  onToggleContinuous,
  nextUpTitle,
  onPrint,
  printBusy,
  rotateHint = true,
  onEvent,
}: PictureBookReaderProps) {
  // ASSETS. Every file the reader requests is addressed through ONE source: the
  // host's `resolveAsset`, else `assetBase` (see assets.ts). Its identity follows
  // the FILES, not the function: a host may pass a fresh function every render,
  // and a new identity here would rebuild `pages` and re-render the flipbook
  // mid-flip. So it changes only when the cover's address changes (a book swap).
  const resolveRef = useRef(resolveAsset);
  resolveRef.current = resolveAsset;
  const assetKey = resolveAsset
    ? resolveAsset("art", "spread-00-cover.webp")
    : (assetBase ?? "");
  const hasResolver = !!resolveAsset;
  const assets = useMemo<AssetSource>(
    () =>
      hasResolver
        ? (kind, name) => (resolveRef.current as AssetResolver)(kind, name)
        : (assetBase ?? ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assetKey, hasResolver]
  );
  const SPREADS = book.spreads;
  const N = SPREADS.length;
  const hasFront = !!book.front;
  // slots: 0 cover, 1..F the front note, F+1..F+N spreads, F+N+1 closing plate
  const g = useMemo(() => bookGeometry(N, hasFront), [N, hasFront]);
  const { LAST_PAGE, SEEK_MAX } = g;
  const LAYOUT = book.layout;
  const hasAudio = book.hasAudio ?? true;
  // meditative loop-mode: seamlessly restart at the first plate after the last,
  // and suppress the "The End" screen. Default false (non-loop books unchanged).
  const loop = book.loop ?? false;

  const bookRef = useRef<FlipBookHandle | null>(null);
  const internalAudioRef = useRef<HTMLAudioElement | null>(null);
  // A continuous session's host owns the <audio> so it survives book swaps;
  // standalone/solo readers fall back to their own element.
  const audioRef = externalAudioRef ?? internalAudioRef;
  const [mounted, setMounted] = useState(false);
  const [page, setPage] = useState(() =>
    g.pageForSlot(g.slotForSpread(startAtSpread ?? 0))
  );
  // live mirror of `page` so callbacks with stable deps ([]) can read the
  // current page without a stale closure (used to dismiss the front panel at
  // flip-start, before the 850ms flip updates `page`).
  const pageRef = useRef(0);
  useEffect(() => {
    pageRef.current = page;
  }, [page]);
  // READING EVENTS: how the reader moved, set by whatever turns the page and
  // read once by the page-change effect below. Nothing here runs without onEvent.
  const viaRef = useRef<Via | null>(null);
  const audioTriggerRef = useRef<string | null>(null);
  const [shared, setShared] = useState(false);
  // ENGAGEMENT GATE. Until the reader expresses intent toward THIS book
  // (play pressed, a page turned, a deep link followed, a resume), the
  // control strip and nav arrows do not exist at all: the art sits clean.
  // Hash deep links engage in the deep-link effects below, client side only,
  // so the server render and the client's first render always agree.
  const [engaged, setEngaged] = useState(() =>
    initiallyEngaged({ startListening, startAtSpread })
  );
  const engage = useCallback(() => setEngaged(true), []);
  // FULLSCREEN. Works on desktop and Android. iOS Safari does not implement
  // Element.requestFullscreen for anything but <video>, so the button is hidden
  // there rather than shown broken; on iOS the chromeless path is Add to Home
  // Screen, which the manifest + apple-mobile-web-app-capable enable.
  const [fs, setFs] = useState(false);
  const [fsSupported, setFsSupported] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setFsSupported(
      typeof document !== "undefined" && !!document.documentElement.requestFullscreen
    );
    const onChange = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => {});
  }, []);
  const [showGuest, setShowGuest] = useState(false);
  const [frontDismissed, setFrontDismissed] = useState(false);
  const [listening, setListening] = useState(startListening ?? false);
  // READ-ALONG. Engages on play and leaves on pause: it is a mode of listening,
  // not a separate thing to go find. Absence of a timings file is the off switch,
  // so books that never re-narrated are untouched.
  const karaokeSlot = g.slotForPage(page);
  const karaokeSpread = g.spreadForSlot(karaokeSlot);
  const karaokeLines = useMemo(() => {
    const sp = SPREADS.find((x) => x.n === karaokeSpread);
    return sp?.lines ?? [];
  }, [karaokeSpread]);
  const karaoke = useKaraoke({
    audioRef,
    timingsUrl:
      listening && karaokeLines.length
        ? g.timingsForSlot(karaokeSlot, assets)
        : null,
    lines: karaokeLines,
    enabled: listening,
  });
  // NARRATION PREFETCH. While one clip plays, warm the NEXT one so the page turn
  // does not pay for a function invocation, a signed-URL mint, a 302 and a fresh
  // connection to storage before the first word. See narration-prefetch.ts for why
  // this warms an HTTP cache instead of double-buffering a second <audio>, which
  // would not survive iOS's gesture-unlock rule.
  const prefetcher = useRef<NarrationPrefetcher | null>(null);
  if (prefetcher.current == null) prefetcher.current = new NarrationPrefetcher();
  useEffect(() => {
    prefetcher.current?.warm(
      g.prefetchTargetsForSlot(karaokeSlot, { assetBase: assets, hasAudio, listening })
    );
  }, [karaokeSlot, g, assets, hasAudio, listening]);
  // IDLE WARM: while the reader SITS on a page and is NOT listening, warm THAT page's
  // clip, so the first tap on Listen plays immediately instead of waiting out a
  // function invocation, a signed-URL mint, a 302 and a fresh connection to storage.
  // The next-spread warm above cannot cover this: it only runs once audio is already
  // playing, which leaves the first press on every page, and every deep link or jump,
  // paying the full cold cost. That was the whole of the reported lag.
  //
  // THE DWELL IS WHAT KEEPS THIS HONEST. A page merely passed through is never warmed,
  // so flipping through a book downloads nothing; only a page someone actually stops on
  // costs a clip, and that is a page they had a real chance of playing. Save-Data opts
  // out entirely, because a warm is a guess and a metered connection should not pay for
  // one.
  const IDLE_WARM_DELAY_MS = 700;
  useEffect(() => {
    const targets = g.idlePrefetchTargetsForSlot(karaokeSlot, {
      assetBase: assets,
      hasAudio,
      listening,
    });
    if (!targets) return;
    if (
      typeof navigator !== "undefined" &&
      (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
    ) {
      return;
    }
    const t = setTimeout(() => prefetcher.current?.warm(targets), IDLE_WARM_DELAY_MS);
    return () => clearTimeout(t);
  }, [karaokeSlot, g, assets, hasAudio, listening]);
  // Warm THIS page's clip the instant a finger goes down on Listen, with no dwell.
  // Belt and braces for the reader who lands and presses inside the delay above; the
  // prefetcher dedupes by URL, so when the dwell already fired this costs nothing.
  const warmCurrentNow = useCallback(() => {
    const targets = g.idlePrefetchTargetsForSlot(karaokeSlot, {
      assetBase: assets,
      hasAudio,
      listening,
    });
    if (targets) prefetcher.current?.warm(targets);
  }, [karaokeSlot, g, assets, hasAudio, listening]);
  useEffect(() => () => prefetcher.current?.reset(), []);

  const [rate, setRate] = useState(1);
  const [seekVal, setSeekVal] = useState(0);
  const [seeking, setSeeking] = useState(false);
  // True only while a finger or mouse is down ON THE SEEK BAR. A range input
  // fires onChange for every intermediate value of a drag, and it also fires it
  // for a keyboard arrow press, which has no pointer events at all. Committing
  // on every onChange turned one drag across the book into a page turn AND a
  // fresh audio load per page passed over. This ref is what tells the two apart.
  const seekDragging = useRef(false);
  // While the reader holds still on a value mid-drag, warm THAT clip, so the
  // page they actually land on is already in cache when they let go.
  const seekWarmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [showSeek, setShowSeek] = useState(false);

  // client-only: gate the flipbook mount so react-pageflip never runs on the server
  useEffect(() => setMounted(true), []);

  const onFlip = useCallback(
    (e: FlipEvent) => {
      // any real page turn (swipe, drag, keyboard, button) is engagement
      setEngaged(true);
      setPage(e.data);
      const hash = g.hashForSlot(g.slotForPage(e.data));
      window.history.replaceState(null, "", hash || window.location.pathname);
    },
    [g]
  );

  // StPageFlip corrupts its queue if flipNext/flipPrev land mid-animation
  // (pages then keep turning on their own); only flip from the "read" state.
  const next = useCallback(() => {
    engage();
    const pf = bookRef.current?.pageFlip();
    if (!pf || (pf.getState && pf.getState() !== "read")) return;
    // leaving the cover: hide the front invitation panel immediately, so it
    // vanishes on the arrow click rather than lingering through the flip
    // (the "Begin reading" button already does this; the nav arrow did not).
    if (pageRef.current === 0) setFrontDismissed(true);
    pf.flipNext();
  }, [engage]);
  const prev = useCallback(() => {
    engage();
    const pf = bookRef.current?.pageFlip();
    if (!pf || (pf.getState && pf.getState() !== "read")) return;
    pf.flipPrev();
  }, [engage]);
  const restart = useCallback(() => {
    // No "read"-state bail here. turnToPage jumps instantly and does not
    // corrupt StPageFlip's queue (unlike flipNext/flipPrev), so the old
    // guard only made "Read it again" a silent no-op when tapped while the
    // final flip was still settling. Same bug class the fork fixed.
    const pf = bookRef.current?.pageFlip();
    pf?.turnToPage?.(0);
    setPage(0);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  // Seek to a SLOT (0 cover .. SEEK_MAX closing plate; see geometry.ts). turnToPage() jumps instantly, which
  // (unlike flipNext/flipPrev) does not corrupt StPageFlip's queue.
  const goTo = useCallback(
    (v: number) => {
      viaRef.current = "seek";
      const pf = bookRef.current?.pageFlip();
      if (!pf || (pf.getState && pf.getState() !== "read")) return;
      const target = g.pageForSlot(v);
      pf.turnToPage?.(target);
      setPage(target);
      const hash = g.hashForSlot(g.slotForPage(target));
      window.history.replaceState(null, "", hash || window.location.pathname);
    },
    [g]
  );

  const share = useCallback(async () => {
    if (onShare) {
      onShare();
      return;
    }
    // keep attribution params (?via=CODE) but NEVER the #spread/#end hash —
    // a shared link opens the book at the cover, not wherever the sharer
    // happened to be standing (Gary, 2026-07-16)
    const url = shareUrlFrom(window.location);
    const data = {
      title: book.title,
      text: `${book.title}, a book by ${book.author}`,
      url,
    };
    try {
      if (navigator.share) {
        await navigator.share(data);
      } else {
        await navigator.clipboard.writeText(url);
        setShared(true);
        setTimeout(() => setShared(false), 2200);
      }
    } catch {
      /* user dismissed the share sheet */
    }
  }, [book.title, book.author, onShare]);

  const stopListening = useCallback(() => {
    setListening(false);
    audioRef.current?.pause();
  }, []);
  const toggleListening = useCallback(() => {
    engage();
    audioTriggerRef.current = "button";
    const el = audioRef.current;
    if (!el) return;
    if (listening) {
      stopListening();
      return;
    }
    el.src = g.audioForSlot(g.slotForPage(page), assets);
    el.play().then(
      () => setListening(true),
      () => setListening(false)
    );
  }, [listening, page, g, assets, stopListening, engage]);
  // Only one book plays at a time, page-wide: while this reader narrates it
  // holds the playback claim, and any other reader starting up pauses this
  // one through stopListening. The claim releases itself when listening ends
  // (the cleanup runs on the flip to false and on unmount).
  useEffect(() => {
    if (!listening) return;
    return claimPlayback(stopListening);
  }, [listening, stopListening]);

  const cycleRate = useCallback(() => {
    setRate((r) => RATES[(RATES.indexOf(r) + 1) % RATES.length]);
  }, []);

  // listen-along: play the current spread's track, auto-turn the page when it ends
  useEffect(() => {
    if (!listening) return;
    const el = audioRef.current;
    if (!el) return;
    const src = g.audioForSlot(g.slotForPage(page), assets);
    if (!el.src.endsWith(src)) {
      el.src = src;
      el.play().catch(() => setListening(false));
    }
    el.playbackRate = rate;
    const onEnded = () => {
      // reached the closing plate's track — the book is done
      if (page >= LAST_PAGE) {
        // continuous "keep playing": hand off to the host, which plays the
        // chime, resolves the next unplayed book, and swaps it in on the SAME
        // (externally-owned) audio element. Do NOT stop listening here.
        if (continuousActive && onAdvance) {
          onAdvance();
          return;
        }
        // loop-mode: seamlessly restart narration at the first plate (plate 1)
        // instead of stopping. Audio needs no animation frames, so drive it
        // directly and jump the flipbook to the first spread.
        if (loop) {
          const firstSlot = g.slotForSpread(1);
          const first = g.pageForSlot(firstSlot);
          el.src = g.audioForSlot(firstSlot, assets);
          el.playbackRate = rate;
          el.play().catch(() => setListening(false));
          setPage(first);
          bookRef.current?.pageFlip()?.turnToPage?.(first);
          return;
        }
        audioTriggerRef.current = "ended";
        setListening(false);
        return;
      }
      viaRef.current = "audio-advance";
      const pf = bookRef.current?.pageFlip();
      const canFlip = !pf || !pf.getState || pf.getState() === "read";
      // When the tab is visible, react-pageflip's requestAnimationFrame-driven
      // animation runs, so keep the pretty animated leaf-turn: flipNext -> onFlip
      // -> this effect re-runs on the new page and starts the next track.
      const hidden =
        typeof document !== "undefined" &&
        document.visibilityState === "hidden";
      if (!hidden && pf && canFlip) {
        pf.flipNext();
        return;
      }
      // Backgrounded tab or locked mobile screen: rAF is frozen, so the flip
      // animation never completes and onFlip never fires — the old code stalled
      // here after a single track. Drive the advance directly instead: load and
      // play the next track (audio needs no animation frames), move the page
      // state forward, and jump the flipbook so it's already on the right page
      // when the tab/screen becomes active again (visibilitychange also resyncs).
      const nextSlot = g.slotForPage(page) + 1;
      el.src = g.audioForSlot(nextSlot, assets);
      el.playbackRate = rate;
      el.play().catch(() => setListening(false));
      const target = g.pageForSlot(nextSlot);
      setPage(target);
      pf?.turnToPage?.(target);
    };
    el.addEventListener("ended", onEnded);
    return () => el.removeEventListener("ended", onEnded);
  }, [listening, page, rate, g, assets, LAST_PAGE, continuousActive, onAdvance, loop]);

  // When the tab/screen becomes active again, snap the flipbook to wherever the
  // narration advanced while it was hidden — the hidden-path auto-advance above
  // keeps the page state and audio moving, but the rAF-driven flip could not run
  // while hidden, so the visible book may lag the audio until this resyncs it.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      const pf = bookRef.current?.pageFlip();
      if (!pf || (pf.getState && pf.getState() !== "read")) return;
      pf.turnToPage?.(pageRef.current);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Media Session: on mobile, make listen-along behave like a real audiobook —
  // lock-screen art plus play/pause/skip controls, and the audio session it
  // establishes is what keeps narration alive while the screen is off. Combined
  // with the hidden-tab auto-advance above, this is what makes autoplay survive
  // a locked phone or a backgrounded tab.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator))
      return;
    const ms = navigator.mediaSession;
    if (!listening) {
      ms.playbackState = "none";
      return;
    }
    try {
      ms.metadata = new MediaMetadata({
        title: g.mediaTitleForSlot(g.slotForPage(page)),
        artist: book.author,
        album: book.title,
        artwork: [
          {
            src: new URL(coverSrc(assets), window.location.href).href,
            sizes: "512x512",
            type: "image/webp",
          },
        ],
      });
    } catch {
      /* MediaMetadata unsupported — controls still work without art */
    }
    ms.playbackState = "playing";
    const setH = (action: MediaSessionAction, handler: (() => void) | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        /* action unsupported on this platform */
      }
    };
    setH("play", () => {
      audioTriggerRef.current = "media-session";
      audioRef.current?.play().then(
        () => setListening(true),
        () => {}
      );
    });
    setH("pause", () => {
      audioTriggerRef.current = "media-session";
      stopListening();
    });
    setH("previoustrack", () => prev());
    setH("nexttrack", () => next());
    return () => {
      setH("play", null);
      setH("pause", null);
      setH("previoustrack", null);
      setH("nexttrack", null);
    };
  }, [listening, page, g, assets, book.author, book.title, prev, next, stopListening]);

  // SPREAD ART WINDOW. Every page of the flipbook is mounted at once and stacked in
  // the same place, so `loading="lazy"` loads ALL of them: 23-28MB of plates requested
  // before the reader turns a page, which is what made narration start seconds late and
  // then run dry mid-sentence. See art-window.ts for the measurements. Art gets its src
  // here, IMPERATIVELY: `pages` is memoized away from `page` on purpose, because
  // re-rendering the StPageFlip subtree mid-flip triggers phantom auto-flips.
  const artNodes = useRef(new Map<number, Set<HTMLImageElement>>());
  const artShown = useRef(new Set<number>());
  // A book swap in a continuous session re-points assets and rebuilds `pages`.
  // Reset HERE, during render, not in an effect: the new <img> nodes register during
  // commit, which is BEFORE effects run, so an effect that cleared the map would throw
  // away the very nodes the next line is about to hand art to.
  const artBase = useRef(assets);
  if (artBase.current !== assets) {
    artBase.current = assets;
    artNodes.current = new Map();
    artShown.current = new Set();
  }
  const showArt = useCallback(
    (n: number) => {
      artShown.current.add(n);
      const src = spreadSrc(assets, n);
      for (const el of artNodes.current.get(n) ?? []) {
        if (!el.getAttribute("src")) el.setAttribute("src", src);
      }
    },
    [assets]
  );
  // One stable ref callback per spread: `pages` is built once, so these are too.
  const registerArt = useCallback(
    (n: number) => (el: HTMLImageElement | null) => {
      let set = artNodes.current.get(n);
      if (!set) artNodes.current.set(n, (set = new Set()));
      if (!el) return;
      set.add(el);
      // A node that mounts after its spread entered the window still needs its art.
      if (artShown.current.has(n) && !el.getAttribute("src")) {
        el.setAttribute("src", spreadSrc(assets, n));
      }
    },
    [assets]
  );
  useEffect(() => {
    for (const n of spreadArtWindow(g.spreadForSlot(g.slotForPage(page)), N)) showArt(n);
  }, [page, g, N, showArt]);

  // deep link: jump to the spread in the URL hash once the book exists
  useEffect(() => {
    const target = g.pageForHash(window.location.hash.replace("#", ""));
    if (target === 0) return;
    // arriving mid-book via a link is engagement: the strip must be there
    setEngaged(true);
    viaRef.current = "deep-link";
    let tries = 0;
    const t = setInterval(() => {
      const pf = bookRef.current?.pageFlip();
      tries += 1;
      if (pf?.turnToPage) {
        pf.turnToPage(target);
        setPage(target);
        clearInterval(t);
      } else if (tries > 40) {
        clearInterval(t);
      }
    }, 120);
    return () => clearInterval(t);
  }, [g]);

  // live deep-link: respond to genuine user hash edits (replaceState doesn't fire this)
  useEffect(() => {
    const onHash = () => {
      // a hash edit is a user action on this book (e.g. the resume pill)
      setEngaged(true);
      viaRef.current = "deep-link";
      trackerRef.current?.deepLink(window.location.hash.replace("#", ""));
      const pf = bookRef.current?.pageFlip();
      if (!pf || (pf.getState && pf.getState() !== "read")) return;
      const target = g.pageForHash(window.location.hash.replace("#", ""));
      pf.turnToPage?.(target);
      setPage(target);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [g]);

  // keep the scrubber in step with page flips, except while dragging
  useEffect(() => {
    if (!seeking) setSeekVal(g.slotForPage(page));
  }, [page, seeking, g]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowGrid(false);
        return;
      }
      if (showGrid) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") viaRef.current = "key";
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, showGrid]);

  // `slot` is the opening on screen; `spread` is its story spread number (0 on
  // the cover AND on the front note, N+1 on the closing plate).
  const slot = g.slotForPage(page);
  const spread = g.spreadForSlot(slot);
  const onFront = g.isFront(slot);
  const atEnd = slot >= SEEK_MAX;

  // fire the host's finished signal once, the first time the end is reached
  const finishedFired = useRef(false);
  useEffect(() => {
    if (atEnd && !finishedFired.current) {
      finishedFired.current = true;
      onFinished?.();
    }
  }, [atEnd, onFinished]);

  // READING EVENTS. One tracker per mount, made only when the host asked for
  // events. Everything below is inert without onEvent.
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const trackerRef = useRef<ReadingTracker | null>(null);
  const openedRef = useRef(false);
  const pageKey = useCallback(
    (sl: number): PageKey => (g.isFront(sl) ? "note" : g.spreadForSlot(sl)),
    [g]
  );
  const slotRef = useRef(slot);
  slotRef.current = slot;
  useEffect(() => {
    if (!onEventRef.current || trackerRef.current) return;
    const session =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const tracker = createReadingTracker({
      book: book.slug,
      edition: book.edition?.label,
      session,
      now: () => Date.now(),
      emit: (e) => onEventRef.current?.(e),
    });
    trackerRef.current = tracker;
    const entry =
      window.location.hash && g.pageForHash(window.location.hash.replace("#", "")) !== 0
        ? "deep-link"
        : (startAtSpread ?? 0) > 0
          ? "resume"
          : "cover";
    // opened = the first moment the book is actually in view
    const open = () => {
      if (openedRef.current) return;
      openedRef.current = true;
      tracker.open(entry, pageKey(slotRef.current));
      viaRef.current = null;
      if (entry === "deep-link") tracker.deepLink(window.location.hash.replace("#", ""));
    };
    let io: IntersectionObserver | null = null;
    const el = stageRef.current;
    if (el && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver((entries) => {
        if (entries.some((x) => x.isIntersecting)) {
          open();
          io?.disconnect();
        }
      });
      io.observe(el);
    } else open();
    const act = () => tracker.activity();
    const onVis = () => {
      if (document.visibilityState === "hidden") tracker.hide();
      else tracker.show();
    };
    const onHide = () => tracker.hide();
    // tap or swipe on the book itself: StPageFlip turns on both, so tell them
    // apart by how far the pointer travelled
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      const d = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (!viaRef.current) viaRef.current = d < 12 ? "tap" : "swipe";
      // a tap that turns nothing must not leak into a later, other turn
      setTimeout(() => {
        if (viaRef.current === "tap" || viaRef.current === "swipe") viaRef.current = null;
      }, 1500);
    };
    window.addEventListener("pointerdown", act, { passive: true });
    window.addEventListener("keydown", act);
    window.addEventListener("wheel", act, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    el?.addEventListener("pointerdown", onDown, { passive: true });
    el?.addEventListener("pointerup", onUp, { passive: true });
    return () => {
      io?.disconnect();
      window.removeEventListener("pointerdown", act);
      window.removeEventListener("keydown", act);
      window.removeEventListener("wheel", act);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
      el?.removeEventListener("pointerdown", onDown);
      el?.removeEventListener("pointerup", onUp);
      tracker.hide();
      trackerRef.current = null;
      openedRef.current = false;
    };
    // the tracker lives for the mount; book swaps remount the reader's host
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // a page change is a page left
  useEffect(() => {
    const t = trackerRef.current;
    if (!t || !openedRef.current) return;
    t.enter(pageKey(slot), viaRef.current ?? "swipe");
    viaRef.current = null;
  }, [slot, pageKey]);

  // narration: heard seconds, clip length, start and pause
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !onEventRef.current) return;
    const onTime = () => trackerRef.current?.audioProgress(el.currentTime);
    const onMeta = () => trackerRef.current?.clip(el.duration);
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("loadedmetadata", onMeta);
    el.addEventListener("durationchange", onMeta);
    return () => {
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("loadedmetadata", onMeta);
      el.removeEventListener("durationchange", onMeta);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted]);
  const listeningSeen = useRef(listening);
  useEffect(() => {
    const t = trackerRef.current;
    if (listeningSeen.current === listening) return;
    listeningSeen.current = listening;
    if (!t) return;
    const trigger = audioTriggerRef.current ?? "other";
    audioTriggerRef.current = null;
    if (listening) t.audioStarted({ rate, autoplay: !!continuousActive, trigger });
    else t.audioPaused({ rate, trigger });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening]);
  const rateSeen = useRef(rate);
  useEffect(() => {
    if (rateSeen.current === rate) return;
    rateSeen.current = rate;
    trackerRef.current?.speed(rate);
  }, [rate]);
  useEffect(() => {
    if (atEnd) trackerRef.current?.finished();
  }, [atEnd]);

  // report the visible spread to the host (reading-position signal)
  useEffect(() => {
    if (spread >= 1 && spread <= N) onSpreadChange?.(spread);
  }, [spread, N, onSpreadChange]);

  // once we leave the cover, clear the front-dismiss flag so the invitation
  // panel returns if the reader flips back to the cover later.
  useEffect(() => {
    if (slot !== 0) setFrontDismissed(false);
  }, [slot]);

  const pages = useMemo(() => {
    const closing = closingOf(book);
    const els = [
      <div className="page page--cover" key="cover">
        <img
          className="cover-art"
          src={coverSrc(assets)}
          alt={`${book.title} ${book.subtitle}, a book by ${book.author}`}
        />
      </div>,
    ];
    if (book.front) {
      // FRONT MATTER: a title plate on the left, the note on the right. Pages
      // 1-2 of the flipbook, so every spread after it sits one opening later.
      const f = book.front;
      els.push(
        <div className="page page--left page--plate page--front" key="front-l">
          <div className="plate-inner">
            {f.eyebrow && <p className="font-display front-eyebrow">{f.eyebrow}</p>}
            <p className="font-display front-title">{book.title}</p>
            {book.subtitle && <p className="font-body front-sub">{book.subtitle}</p>}
          </div>
        </div>,
        <div className="page page--right page--text page--front-note" key="front-r">
          <div className="text-inner font-body front-note">
            <p className="font-display front-kicker">{f.kicker}</p>
            {f.lines.map((line, i) => (
              <p key={i}><FrontLine text={line} link={f.link} /></p>
            ))}
            {f.signature && <p className="front-signature">{f.signature}</p>}
          </div>
        </div>
      );
    }
    for (const s of SPREADS) {
      // No `src` here: the art window assigns it when the reader is near enough to
      // need it. See the SPREAD ART WINDOW effect above.
      const n = pad2(s.n);
      if (LAYOUT === "full-spread") {
        els.push(
          <div className="page page--left page--spread-l" key={`${n}l`}>
            <div className="spread-halfwrap">
              <img className="spread-full" ref={registerArt(s.n)} alt="" />
            </div>
          </div>,
          <div className="page page--right page--spread-r" key={`${n}r`}>
            <div className="spread-halfwrap">
              <img className="spread-full" ref={registerArt(s.n)} alt="" />
            </div>
            <div
              className={`page-caption font-body page-caption--${s.pos ?? "bottom"}`}
            >
              {s.lines.map((line, i) => (
                <p key={i}><CaptionText text={line} /></p>
              ))}
            </div>
          </div>
        );
      } else {
        els.push(
          <div className="page page--left page--art" key={`${n}l`}>
            <img
              className="art-img"
              ref={registerArt(s.n)}
              alt={`Illustration for page ${s.n}`}
            />
          </div>,
          <div className="page page--right page--text" key={`${n}r`}>
            <div className="text-inner font-body">
              {s.lines.map((line, i) => (
                <p key={i}><CaptionText text={line} /></p>
              ))}
              <span className="text-spread-num font-display">{s.n}</span>
            </div>
          </div>
        );
      }
    }
    els.push(
      <div className="page page--plate page--closing" key="end">
        <img
          className="closing-art"
          src={spreadSrc(assets, N + 1)}
          alt=""
          aria-hidden
          onError={(e) => {
            // The back cover is the closing plate at spread-(N+1). Some books never
            // produced one (a generation-contract gap), and there is no other signal
            // that it is missing until it renders as a broken image. Fall back to the
            // front cover so a book NEVER shows a broken back cover. The one-shot guard
            // stops an infinite loop if the cover is somehow missing too.
            const img = e.currentTarget;
            if (img.dataset.fellBack) return;
            img.dataset.fellBack = "1";
            img.src = coverSrc(assets);
          }}
        />
        <div className="plate-inner">
          {closingOrnament}
          {closing.quote && <p className="font-body closing-verse">{closing.quote}</p>}
          {closing.quoteRef && <p className="font-display closing-ref">{closing.quoteRef}</p>}
          <div className="closing-note font-body">
            {closing.note.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        </div>
      </div>
    );
    return els;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, assets, LAYOUT, N, closingOrnament, registerArt]);

  // Freeze the flipbook element so page-counter re-renders never reach the
  // StPageFlip subtree (re-rendering it mid-flip triggers phantom auto-flips).
  const flipbook = useMemo(
    () => (
      // @ts-expect-error react-pageflip types predate React 19
      <HTMLFlipBook
        ref={bookRef}
        width={480}
        height={640}
        size="stretch"
        minWidth={150}
        maxWidth={640}
        minHeight={200}
        maxHeight={854}
        showCover={true}
        maxShadowOpacity={0.45}
        flippingTime={850}
        usePortrait={false}
        mobileScrollSupport={true}
        // Taps on an <a>/<button> inside a page reach it instead of starting a
        // fold, but only for a book whose front note carries a link: every
        // other book keeps exactly the old setting. Flip-by-click stays off.
        clickEventForward={!!book.front?.link}
        disableFlipByClick={true}
        onFlip={onFlip}
        className=""
        style={{ margin: "0 auto" }}
      >
        {pages}
      </HTMLFlipBook>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pages, onFlip]
  );

  return (
    <div
      ref={stageRef}
      className={`pbr-stage${karaoke.mode ? " is-karaoke" : ""}${fs ? " is-fullscreen" : ""}`}
      style={themeVars(book.theme) as CSSProperties}
    >
      <div className="pbr-column flex w-full flex-col items-center gap-7">
        <div
          className="book-shadow rise w-full"
          style={{ animationDelay: "0.25s", position: "relative" }}
          // A tap on the book is engagement, so the control strip (and with it
          // SHARE) is reachable without starting the narration. pointerdown, not
          // click, so it lands at the start of a page-drag too. Deliberately NOT
          // onPointerEnter: hover must not engage, or a page of embedded books
          // lights up every one the pointer crosses. See engagesOn().
          onPointerDown={() => { if (engagesOn("tap")) engage(); }}
        >
          {/* Touch devices only (reader.css): the book's shadow, cast from BEHIND
              the flipbook instead of by a filter AROUND it. A filtered ancestor
              of the page curl left a frozen half-turned page painted on iPhone
              Safari. Outside the frozen flipbook subtree, so its class may follow
              `spread` without re-rendering StPageFlip. */}
          <div
            className={`book-silhouette${slot === 0 ? " is-cover" : atEnd ? " is-end" : ""}`}
            aria-hidden
          />
          {mounted ? <Suspense fallback={null}>{flipbook}</Suspense> : null}
          {slot === 0 && (
            <div
              className={`backcover backcover--front ${
                frontDismissed || listening ? "is-hidden" : "rise"
              }`}
              style={{ animationDelay: "0.15s" }}
              aria-hidden={frontDismissed || listening}
            >
              {/* no tint/veil here: at the cover spread this panel floats over
                  the bare desk, so a backdrop of its own reads as a brown slab
                  on the brown site (removed per Gary 2026-07-19); the END
                  panel keeps its layers — it overlays the final page's art */}
              <div className="backcover-inner">
                {book.tagline && (
                  <p className="backcover-hook font-body">{book.tagline}</p>
                )}
                <span className="backcover-rule" aria-hidden />
                <div className="backcover-acts">
                  <button
                    onClick={() => {
                      setFrontDismissed(true);
                      next();
                    }}
                    className="backcover-btn backcover-btn--solid font-display"
                  >
                    Begin reading →
                  </button>
                  {hasAudio && (
                    <button
                      onClick={() => {
                        setFrontDismissed(true);
                        toggleListening();
                      }}
                      className="backcover-btn font-display"
                    >
                      {/* An inline SVG, never the character U+25B6. iOS gives that
                          codepoint EMOJI presentation, so the button rendered a blue
                          platform play-badge next to gold serif type, on every book.
                          A text variation selector (U+FE0E) is not reliable across
                          platforms; an SVG inheriting currentColor always matches. */}
                      <svg
                        className="backcover-btn-glyph"
                        viewBox="0 0 12 14"
                        width="0.62em"
                        height="0.72em"
                        fill="currentColor"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="M1 1.2a.6.6 0 0 1 .92-.5l9 5.8a.6.6 0 0 1 0 1l-9 5.8a.6.6 0 0 1-.92-.5Z" />
                      </svg>
                      Listen along
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          {atEnd && !loop && (
            <div className="backcover rise" style={{ animationDelay: "0.15s" }}>
              {/* dark backdrop ONLY behind the open guestbook (its scrollable
                  list needs contrast); the default END state (The End + buttons)
                  floats bare over the actual back-cover art, never a page-like
                  slab, mirroring the front invitation panel (Gary 2026-07-20) */}
              {showGuest && (
                <>
                  <div
                    className="backcover-tint"
                    style={{ backgroundImage: `url(${spreadSrc(assets, N + 1)})` }}
                    aria-hidden
                  />
                  <div className="backcover-veil" aria-hidden />
                </>
              )}
              {continuousOn && nextUpTitle && (
                <div className="backcover-next font-display" aria-live="polite">
                  <span className="backcover-next-label">Next</span>
                  <span className="backcover-next-title">{nextUpTitle}</span>
                  <button
                    className="backcover-next-stop"
                    onClick={onToggleContinuous}
                  >
                    Stop
                  </button>
                </div>
              )}
              {showGuest && endPanel ? (
                <div className="backcover-guest">
                  <button
                    onClick={() => setShowGuest(false)}
                    className="backcover-back font-display"
                  >
                    ← Back
                  </button>
                  <div className="backcover-guestscroll">{endPanel}</div>
                </div>
              ) : (
                <div className="backcover-inner">
                  <span className="backcover-end font-display">The End</span>
                  <p className="backcover-title font-display">{book.title}</p>
                  {book.subtitle && (
                    <p className="backcover-sub font-body">{book.subtitle}</p>
                  )}
                  <span className="backcover-rule" aria-hidden />
                  <div className="backcover-acts">
                    <button
                      onClick={() => {
                        setShowGuest(false);
                        restart();
                      }}
                      className="backcover-btn backcover-btn--solid font-display"
                    >
                      Read it again
                    </button>
                    {endPanel && (
                      <button
                        onClick={() => setShowGuest(true)}
                        className="backcover-btn font-display"
                      >
                        Sign the guestbook
                      </button>
                    )}
                    <button
                      onClick={share}
                      className="backcover-btn font-display"
                      aria-label="Share this book"
                    >
                      {shared ? "Link copied ✓" : "Share this book"}
                    </button>
                    {onPrint && (
                      <button
                        onClick={() => {
                          trackerRef.current?.printed();
                          onPrint();
                        }}
                        disabled={printBusy}
                        className="backcover-btn font-display"
                        aria-label="Download a print-ready PDF of this book"
                      >
                        {printBusy ? "Preparing…" : "Print this book"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

        {/* READ-ALONG line, OVERLAID ON THE ARTWORK, inside the art box.
            It lives INSIDE .book-shadow (which is position:relative) and is
            absolutely positioned near the bottom of the picture, so it reads as
            a caption ON the painting the way a subtitle sits on a film frame.

            HISTORY, so this does not get re-litigated a third time. It was first
            pinned to the viewport, where the position:fixed control bar (z-index
            20) covered it. It was then moved into FLOW as a sibling below the
            artwork, with a landscape rule shrinking .book-shadow to reserve the
            space; that still collided with the bar at common window sizes and
            cost the art height besides (Gary, 2026-07-29: "the captions should be
            within the spread box, overlaid over the spread"). Overlaying inside
            the art box fixes both: the bar can never cover it, because the line
            sits above the art's own bottom edge, and the artwork gives up
            nothing. */}
        {karaoke.active ? (
          <div className="karaoke-slot" aria-live="polite">
            {karaoke.line ? (
              <div className="karaoke-line font-body">
                {(() => {
                  // Emphasis is resolved against the WHOLE caption line at
                  // build time and sliced to this chunk, because a span can
                  // straddle the sentence split. See karaoke.ts.
                  const em = karaoke.line.em ?? [];
                  return karaoke.line.words.map((w, i) => (
                    <span
                      key={i}
                      className={
                        i === karaoke.wordIndex
                          ? "karaoke-w is-now"
                          : i < karaoke.wordIndex
                            ? "karaoke-w is-past"
                            : "karaoke-w"
                      }
                    >
                      {em[i] ? <em>{stripEmphasis(w.w)}</em> : stripEmphasis(w.w)}{" "}
                    </span>
                  ));
                })()}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* The nav arrows live ON the spread: children of .book-shadow, so
            they track the rendered art box itself (its height follows the
            aspect fit at any viewport), vertically centered on the artwork
            and straddling its left and right edges (Gary, 2026-08-07).
            Engagement-gated with the rest of the chrome. */}
        {engaged && (
          <>
            <button
              onClick={() => {
                viaRef.current = "arrow";
                prev();
              }}
              aria-label="Previous page"
              className="nav-btn nav-btn--prev"
            >
              ←
            </button>
            <button
              onClick={() => {
                viaRef.current = "arrow";
                next();
              }}
              aria-label="Next page"
              className="nav-btn nav-btn--next"
            >
              →
            </button>
          </>
        )}
        </div>

        {hasAudio && !externalAudioRef && (
          <audio ref={internalAudioRef} preload="none" />
        )}

        {/* The whole control strip (playback pill + nav arrows, including the
            position:fixed arrows the media queries float to the screen edges)
            exists only once the reader has engaged with this book. Before
            that: clean art, no chrome. Mounting late means the strip enters
            through its own animation instead of popping. */}
        {engaged && (
        <div
          className="controls rise flex flex-col items-center gap-3"
          style={{ animationDelay: "0.45s" }}
        >
          {showSeek && (
            <div className="seek">
              <button
                onClick={() => setShowGrid(true)}
                aria-label="Show all pages"
                className="grid-btn"
              >
                <span aria-hidden>▦</span>
              </button>
              <div className="seek-track-wrap">
                <input
                  type="range"
                  className="seek-range"
                  min={0}
                  max={SEEK_MAX}
                  step={1}
                  value={seekVal}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setSeeking(true);
                    setSeekVal(v);
                    // MID-DRAG: move the preview only. The page turn and the
                    // audio load happen once, on release. Committing here fired
                    // both for every value the drag passed through.
                    if (!seekDragging.current) {
                      goTo(v);
                      return;
                    }
                    if (seekWarmTimer.current) clearTimeout(seekWarmTimer.current);
                    seekWarmTimer.current = setTimeout(() => {
                      prefetcher.current?.warm(
                        g.narrationForSlot(Math.min(Math.max(v, 0), SEEK_MAX), assets)
                      );
                    }, 250);
                  }}
                  onPointerDown={() => {
                    seekDragging.current = true;
                    setSeeking(true);
                  }}
                  onPointerUp={() => {
                    seekDragging.current = false;
                    if (seekWarmTimer.current) clearTimeout(seekWarmTimer.current);
                    goTo(seekVal);
                    setSeeking(false);
                  }}
                  onPointerCancel={() => {
                    seekDragging.current = false;
                    if (seekWarmTimer.current) clearTimeout(seekWarmTimer.current);
                    setSeeking(false);
                  }}
                  onBlur={() => {
                    seekDragging.current = false;
                    setSeeking(false);
                  }}
                  aria-label="Seek to a page"
                  aria-valuetext={g.labelForSlot(seekVal)}
                />
                {seeking && (
                  <div
                    className="seek-preview"
                    style={{ left: `${(seekVal / SEEK_MAX) * 100}%` }}
                  >
                    <img src={g.thumbForSlot(seekVal, assets)} alt="" />
                    <span className="font-display">
                      {g.labelForSlot(seekVal)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
          <div className="controls-playback flex items-center gap-6">
            {hasAudio && (
              <>
                <button
                  onPointerDown={warmCurrentNow}
                  onPointerEnter={warmCurrentNow}
                  onClick={toggleListening}
                  aria-label={listening ? "Pause narration" : "Listen along"}
                  aria-pressed={listening}
                  className={`listen-btn font-display${listening ? " listen-btn--on" : ""}`}
                >
                  {listening ? (
                    <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden fill="currentColor">
                      <rect x="5" y="4" width="5" height="16" rx="1" />
                      <rect x="14" y="4" width="5" height="16" rx="1" />
                    </svg>
                  ) : (
                    // The triangle is centred on its CENTROID, not its bounding box.
                    // A right-pointing triangle carries its area toward the flat left
                    // edge (centroid sits 1/3 of the width in), so a box-centred one
                    // reads as sitting left, and the usual fix is an eyeballed nudge.
                    // This path is pre-shifted +0.66 units so the centroid lands
                    // exactly on the viewBox centre (12). That is why there is no
                    // marginLeft here any more: the old 2px margin was a second nudge
                    // stacked on a glyph that was already off-centre, and the two
                    // together pushed it right of the circle.
                    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden fill="currentColor">
                      <path d="M7.66 4.8v14.4c0 .83.92 1.33 1.62.9l11.4-7.2c.65-.41.65-1.39 0-1.8L9.28 3.9C8.58 3.47 7.66 3.97 7.66 4.8z" />
                    </svg>
                  )}
                </button>
                <button
                  onClick={cycleRate}
                  aria-label={`Playback speed ${rate}x, tap to change`}
                  className={`rate-btn${rate !== 1 ? " rate-btn--on" : ""}`}
                >
                  {rate}x
                </button>
              </>
            )}
            {showContinuousToggle && hasAudio && (
              <button
                onClick={onToggleContinuous}
                aria-label={
                  continuousOn
                    ? "Stop auto-playing the next book"
                    : "Keep playing the next unplayed book"
                }
                aria-pressed={continuousOn}
                className={`continuous-btn font-display${continuousOn ? " continuous-btn--on" : ""}`}
                title={
                  continuousOn
                    ? "Auto-play is on. Tap to stop."
                    : "Keep playing the next unplayed book"
                }
              >
                {/* A NEXT-TRACK glyph, not a circular arrow. The old loop icon
                    plus the word "next" read as repeat-this, or as skip-a-page,
                    when what the control actually does is keep playing into the
                    NEXT BOOK once this one ends. */}
                <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden fill="currentColor">
                  <path d="M5 5.5v13l9-6.5-9-6.5zM16 5h3v14h-3V5z" />
                </svg>
                <span className="continuous-btn-label">autoplay</span>
              </button>
            )}
            {atEnd ? (
              <button
                onClick={restart}
                className="font-display text-sm tracking-[0.18em] restart-btn counter-slot"
                style={{ color: "var(--gold-deep)" }}
              >
                ↺ READ AGAIN
              </button>
            ) : (
              <p
                className="font-display text-sm tracking-[0.18em] counter-slot"
                style={{ color: "var(--gold-deep)" }}
              >
                {spread >= 1 ? (
                  <>
                    <span className="counter-num">{spread}</span>
                    <span className="counter-of">of</span>
                    <span className="counter-num">{N}</span>
                  </>
                ) : onFront ? (
                  "A NOTE"
                ) : (
                  "COVER"
                )}
              </p>
            )}
            <button
              onClick={() => setShowSeek((v) => !v)}
              aria-label={showSeek ? "Hide the page seek bar" : "Seek between pages"}
              aria-pressed={showSeek}
              className={`seek-toggle font-display${showSeek ? " seek-toggle--on" : ""}`}
            >
              <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M8.8 8.6 7.4 7.2 2.6 12l4.8 4.8 1.4-1.4L6.4 13h11.2l-2.4 2.4 1.4 1.4L21.4 12l-4.8-4.8-1.4 1.4 2.4 2.4H6.4l2.4-2.4z"/></svg>
            </button>
            {fsSupported && (
              <button
                onClick={toggleFullscreen}
                aria-label={fs ? "Leave full screen" : "Read full screen"}
                aria-pressed={fs}
                className={`seek-toggle${fs ? " seek-toggle--on" : ""}`}
              >
                <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                  {fs ? (
                    <path d="M9 3H7v4H3v2h6V3zm6 0h-2v6h6V7h-4V3zM3 15v2h4v4h2v-6H3zm12 6h2v-4h4v-2h-6v6z" />
                  ) : (
                    <path d="M3 3h6v2H5v4H3V3zm12 0h6v6h-2V5h-4V3zM3 15h2v4h4v2H3v-6zm16 0h2v6h-6v-2h4v-4z" />
                  )}
                </svg>
              </button>
            )}
            <button
              onClick={share}
              aria-label={shared ? "Link copied" : "Share this book"}
              className={`seek-toggle${shared ? " seek-toggle--on" : ""}`}
            >
              <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.2 16.6 6.8 15.2 8.2 13 6v9.2h-2V6L8.8 8.2 7.4 6.8 12 2.2zM5 10.5h4v2H7v8.3h10v-8.3h-2v-2h4v12.3H5V10.5z"/></svg>
            </button>
          </div>
        </div>
        )}

        {atEnd && endSlot}

        {showGrid && (
          <div
            className="page-grid-overlay"
            onClick={() => setShowGrid(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Jump to a page"
          >
            <div className="page-grid-panel" onClick={(e) => e.stopPropagation()}>
              <div className="page-grid-head">
                <span className="font-display">JUMP TO A PAGE</span>
                <button
                  onClick={() => setShowGrid(false)}
                  aria-label="Close"
                  className="page-grid-close"
                >
                  ✕
                </button>
              </div>
              <div className="page-grid">
                {g.gridSlots(SPREADS.map((s) => s.n)).map((v) => (
                  <button
                    key={v}
                    onClick={() => {
                      goTo(v);
                      setShowGrid(false);
                    }}
                    className={`page-grid-item${slot === v ? " page-grid-item--current" : ""}`}
                  >
                    <img src={g.thumbForSlot(v, assets)} alt="" loading="lazy" />
                    <span className="font-display">{g.gridLabelForSlot(v)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sibling of .pbr-column, inside .pbr-stage: it is position:fixed, so it
          needs no layout slot, but it MUST stay inside the stage to inherit the
          book's own theme vars (and to survive the fullscreen element). */}
      <RotateHint enabled={rotateHint} title={book.title} />
    </div>
  );
}

export default PictureBookReader;

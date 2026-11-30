import { useEffect, useRef, useState } from "react";
import {
  buildKaraokeLines,
  activeLineIndex,
  activeWordIndex,
  type KaraokeLine,
  type WordSpan,
} from "./karaoke";

/**
 * Read-along state for the spread currently being narrated.
 *
 * Absence of data is the off switch. A book whose clips carry no
 * `<clip>.timings.json` yields `lines: []`, the caller renders nothing, and the
 * reader behaves exactly as it did before karaoke existed. That is why this is
 * safe to land across all books at once.
 *
 * Timing is read from the audio element with rAF rather than `timeupdate`,
 * because `timeupdate` fires roughly 4x/sec and word highlighting at that rate
 * visibly lags the voice.
 */
export function useKaraoke(opts: {
  audioRef: { current: HTMLAudioElement | null };
  timingsUrl: string | null;
  lines: string[];
  enabled: boolean;
}) {
  const { audioRef, timingsUrl, lines, enabled } = opts;
  const [kl, setKl] = useState<KaraokeLine[]>([]);
  const [t, setT] = useState(0);
  const raf = useRef<number | null>(null);
  // Sticky for the listening session: true once ANY clip has produced lines.
  // Per-clip state cannot drive the static caption's visibility, because it is
  // empty during every hand-off between spreads. See `mode` in the return.
  const [everHadLines, setEverHadLines] = useState(false);

  // A book with no timings at all never enters karaoke mode, and leaving
  // listening resets it so the caption comes back.
  useEffect(() => {
    if (!enabled) setEverHadLines(false);
  }, [enabled]);

  // fetch the timings for this spread
  useEffect(() => {
    let dead = false;
    // DROP THE OUTGOING SPREAD'S LINES SYNCHRONOUSLY, BEFORE THE FETCH.
    //
    // Without this, advancing to the next spread flashes the PREVIOUS spread's
    // FIRST line for a beat. The sequence: the clip changes, so the audio
    // element's currentTime resets to ~0, but `kl` still holds the OUTGOING
    // spread's lines until the new timings resolve over the network. At t≈0
    // `activeLineIndex` legitimately returns 0, so the reader lights up line 1
    // of the spread the reader has just left. It looks like a stutter and it is
    // pure staleness: the state that says WHICH WORDS and the state that says
    // WHERE IN THE AUDIO belong to different spreads for those few frames.
    //
    // Clearing `t` matters as much as clearing `kl`: a large leftover `t` from
    // the end of the old clip would otherwise index straight into the middle of
    // the new spread's lines on the first frame after they arrive.
    setKl([]);
    setT(0);
    if (!enabled || !timingsUrl) {
      return;
    }
    fetch(timingsUrl)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { words: WordSpan[] } | null) => {
        if (dead) return;
        const built = j?.words?.length ? buildKaraokeLines(lines, j.words) : [];
        setKl(built);
        if (built.length) setEverHadLines(true);
      })
      // A missing or unreadable timings file is NOT an error worth surfacing:
      // it just means this clip predates karaoke, so the mode stays off.
      .catch(() => {
        if (!dead) setKl([]);
      });
    return () => {
      dead = true;
    };
  }, [timingsUrl, enabled, lines]);

  // follow playback
  useEffect(() => {
    if (!enabled || !kl.length) return;
    const tick = () => {
      // read the ref LIVE: on the render where playback starts the element may
      // not have been attached yet, so capturing .current would pin null.
      const el = audioRef.current;
      if (el) setT(el.currentTime);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
    };
  }, [audioRef, enabled, kl.length]);

  const li = activeLineIndex(kl, t);
  const line = li >= 0 ? kl[li] : undefined;
  return {
    /**
     * KARAOKE MODE IS ON, which is NOT the same as "a line is on screen now".
     *
     * The static caption is hidden by a stage class, and that class must follow
     * MODE. Gating it on `active` made the caption flicker back into view on
     * every page flip: `active` is false whenever no line is current, which
     * happens at the head of every clip (before the first word's timestamp) and
     * again while the next spread's timings are in flight. The class dropped,
     * the caption faded up over its 180ms transition, and the new line then
     * hid it again.
     *
     * Sticky for the whole listening session rather than per clip, so the gaps
     * between clips and between lines change nothing on screen.
     */
    mode: enabled && everHadLines,
    /** true only when there is something to show */
    active: enabled && kl.length > 0 && li >= 0,
    line,
    wordIndex: activeWordIndex(line, t),
  };
}

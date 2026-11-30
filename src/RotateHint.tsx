"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ROTATE_HINT_QUERY,
  readResolved,
  writeResolved,
} from "./rotate-hint";
import { shareUrlFrom } from "./share-url";

export type RotateHintProps = {
  /** the surface wants the hint (embeds pass false) */
  enabled?: boolean;
  /** book title, used in the copied-link share text */
  title: string;
};

/**
 * The portrait-phone invitation to turn the phone sideways.
 *
 * DESIGN RULES, from the accessibility guidance every "rotate your device"
 * pattern gets wrong:
 *
 *  1. NEVER a hard block. Orientation lock exists, some people cannot rotate a
 *     mounted or propped device, and iOS honours a system-wide lock the page
 *     cannot see. So the escape hatch ("Read in portrait anyway") is a real,
 *     focusable, first-tab-stop button, not a hidden ✕.
 *  2. It resolves itself. Rotating dismisses it, with no tap, because the
 *     media query stops matching.
 *  3. It asks ONCE per session, across every book. A reader who has answered
 *     is not re-asked on the next book.
 *  4. Motion is decorative and drops out under prefers-reduced-motion.
 */
export function RotateHint({ enabled = true, title }: RotateHintProps) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const dismissRef = useRef<HTMLButtonElement | null>(null);

  const resolve = useCallback(() => {
    setVisible(false);
    writeResolved(typeof window === "undefined" ? null : window.sessionStorage);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined" || !window.matchMedia) return;
    if (readResolved(window.sessionStorage)) return;

    const mq = window.matchMedia(ROTATE_HINT_QUERY);
    setVisible(mq.matches);
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        // back to portrait without ever having answered: still worth asking
        if (!readResolved(window.sessionStorage)) setVisible(true);
        return;
      }
      // they rotated. That IS the answer; do not ask again this session.
      setVisible(false);
      writeResolved(window.sessionStorage);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [enabled]);

  // Escape dismisses, and focus lands on the escape hatch so a switch or
  // keyboard user is never trapped behind the panel.
  useEffect(() => {
    if (!visible) return;
    dismissRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        resolve();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, resolve]);

  const copyLink = useCallback(async () => {
    const url = shareUrlFrom(window.location);
    try {
      if (navigator.share) {
        await navigator.share({ title, text: title, url });
      } else {
        await navigator.clipboard.writeText(url);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      /* the reader dismissed the share sheet */
    }
  }, [title]);

  if (!visible) return null;

  return (
    <div
      className="rotate-hint"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rotate-hint-title"
      aria-describedby="rotate-hint-body"
    >
      <div className="rotate-hint-veil" aria-hidden />
      <div className="rotate-hint-card">
        <RotatingPhone />
        <p className="rotate-hint-eyebrow font-display">TURN YOUR PHONE</p>
        <p id="rotate-hint-title" className="rotate-hint-title font-display">
          This book reads sideways.
        </p>
        <p id="rotate-hint-body" className="rotate-hint-body font-body">
          Every page opens as a two-page spread. Sideways gives it the whole
          screen. A laptop gives it more.
        </p>
        <button
          ref={dismissRef}
          onClick={resolve}
          className="rotate-hint-btn font-display"
        >
          Read in portrait anyway
        </button>
        <button onClick={copyLink} className="rotate-hint-link font-body">
          {copied ? "Link copied ✓" : "Send it to my computer"}
        </button>
      </div>
    </div>
  );
}

/**
 * A phone turning from portrait to landscape, with the spread inside it opening
 * up as it lands. Built from divs rather than an SVG so the frame, the screen
 * and the two half-pages can each carry their own keyframes off ONE shared
 * 4-second timeline and stay in step.
 */
function RotatingPhone() {
  return (
    <div className="rotate-hint-anim" aria-hidden>
      {/* The arc bows ABOVE y=30, which is the top edge of the phone once it has
          turned, so the turn arrow can never cross the device it describes. */}
      <svg className="rotate-hint-arc" viewBox="0 0 120 120" fill="none">
        <path
          d="M42 24A24 24 0 0 1 78 24"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path d="M82.6 29.3 73.9 26.3 80.7 20.3Z" fill="currentColor" />
      </svg>
      <div className="rotate-hint-phone">
        <span className="rotate-hint-speaker" />
        <div className="rotate-hint-screen">
          <span className="rotate-hint-page rotate-hint-page--l" />
          <span className="rotate-hint-page rotate-hint-page--r" />
        </div>
      </div>
    </div>
  );
}

export default RotateHint;

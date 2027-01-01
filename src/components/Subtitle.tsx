import { useRef, useLayoutEffect, useEffect, useState } from "react";
import { SubtitleCue } from "@/types";
import { breakLines, lineProgresses, charCount, type MeasureFn } from "@/lib/subtitleLines";

interface Props {
  cues: SubtitleCue[];
  currentTime: number;
}

/**
 * Karaoke-style subtitle — progress driven directly by currentTime.
 *
 * Font size logic:
 * - Base size is text-3xl (1.875rem)
 * - If text overflows by a small margin (up to ~20%), shrink font to fit 1 line
 * - Beyond that, allow wrapping at the reduced floor size (1.25rem)
 *
 * Multi-line sweep (Issue #24): the fill used to be ONE background
 * gradient across the whole <p> box, so when a cue wrapped, line 2
 * started filling from the left at the same time as line 1. Now the
 * text is split into lines ONCE (breakLines — optimal breaking over
 * word units: no 1-character orphan lines, balanced, phrase-aware,
 * and a word like ラー油 is never split) and each line gets its own
 * gradient whose progress comes from lineProgresses() over that exact
 * split: line 2 does not begin until line 1 is complete, weighted by
 * each line's character share.
 *
 * Layout/sweep agreement is structural, not estimated (kako's
 * real-device reproduction: 油 wrapped under ラー and lit first).
 * Every rendered line is a non-wrapping block, so the browser can
 * never re-wrap a computed line into different lines; and after each
 * layout the REAL rendered text widths are measured in the DOM — if
 * the device's font is wider than the canvas estimate and a line
 * overflows its box, the font shrinks and the split is recomputed
 * until the DOM itself confirms every line fits. The sweep therefore
 * always runs over exactly the lines on screen.
 */

const LEAD_SEC = 1.5;
const BASE_REM = 1.875;
const FLOOR_REM = 1.25;
/** Horizontal padding on the <p> (px-6 = 24px each side). */
const TEXT_PADDING_PX = 48;

const SWEEP_GRADIENT =
  "linear-gradient(90deg, #fff 0%, #fff 49%, rgba(255,255,255,0.5) 50%, transparent 51%, transparent 100%)";

let measureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  return measureCtx;
}

export default function Subtitle({ cues, currentTime }: Props) {
  const [pEl, setPEl] = useState<HTMLParagraphElement | null>(null);
  // Font size and line split are one layout, computed for one exact
  // text — the render only trusts the split when it belongs to the
  // text on screen, so layout and sweep can never disagree.
  const [layout, setLayout] = useState<{ text: string; fontSize: number; lines: string[] }>({
    text: "",
    fontSize: BASE_REM,
    lines: [],
  });
  const [boxWidth, setBoxWidth] = useState(0);
  // Bumped when webfonts finish loading: canvas measurements taken
  // against a fallback font would otherwise never be redone.
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  const lastLayoutRef = useRef("");
  // DOM-verified shrink: when the real rendered text is wider than
  // the canvas estimate (device font substitution etc.), the layout
  // for `key` is redone at fontSize × factor. Bounded attempts.
  const [adjFactor, setAdjFactor] = useState<{ key: string; factor: number; attempts: number }>({
    key: "",
    factor: 1,
    attempts: 0,
  });

  const hasCues = cues.length > 0;
  const firstShowAt = hasCues ? cues[0].showAt : 0;
  const leadStart = firstShowAt - LEAD_SEC;

  let activeCue: SubtitleCue | null = null;
  let progress = 0;

  if (hasCues) {
    for (let i = cues.length - 1; i >= 0; i--) {
      const cue = cues[i];
      if (currentTime >= cue.showAt) {
        activeCue = cue;
        const elapsed = currentTime - cue.showAt;
        progress = cue.duration > 0 ? Math.min(1, elapsed / cue.duration) : 1;
        break;
      }
    }
  }

  const displayText = activeCue?.text ?? (hasCues ? cues[0].text : "");

  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => {
      if (!live) return;
      lastLayoutRef.current = "";
      setLayoutEpoch((e) => e + 1);
    });
    return () => {
      live = false;
    };
  }, []);

  // Track the <p> width so the line split is recomputed on resize.
  useLayoutEffect(() => {
    if (!pEl) return;
    setBoxWidth(pEl.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBoxWidth(pEl.clientWidth));
    ro.observe(pEl);
    return () => ro.disconnect();
  }, [pEl]);

  // Font size + line split, measured on a canvas with the element's own
  // font so layout and sweep share one split (useLayoutEffect: no flash
  // of the unsplit text).
  useLayoutEffect(() => {
    if (!pEl || !displayText) return;
    const layoutKey = `${displayText}|${boxWidth}|${layoutEpoch}`;
    const factor = adjFactor.key === layoutKey ? adjFactor.factor : 1;
    if (`${layoutKey}|${factor}` === lastLayoutRef.current) return;

    const ctx = getMeasureCtx();
    const containerW = pEl.clientWidth - TEXT_PADDING_PX;
    if (!ctx || containerW <= 0) return;
    lastLayoutRef.current = `${layoutKey}|${factor}`;

    const cs = getComputedStyle(pEl);
    const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const measureAt = (rem: number): MeasureFn => {
      const px = rem * rootPx;
      ctx.font = `${cs.fontWeight} ${px}px ${cs.fontFamily}`;
      // tracking-wider = 0.05em of letter-spacing after each character.
      const ls = 0.05 * px;
      return (s: string) => ctx.measureText(s).width + ls * Array.from(s).length;
    };

    const baseMeasure = measureAt(BASE_REM);
    const longestParagraph = Math.max(
      ...displayText.split("\n").map((p) => baseMeasure(p)),
    );

    let size = BASE_REM;
    if (longestParagraph > containerW) {
      // Shrink proportionally, but not below floor — beyond that, wrap.
      size = Math.max(FLOOR_REM, BASE_REM * (containerW / longestParagraph));
    }
    if (factor !== 1) size = Math.max(0.5, size * factor);
    setLayout({ text: displayText, fontSize: size, lines: breakLines(displayText, containerW, measureAt(size)) });
  }, [pEl, displayText, boxWidth, layoutEpoch, adjFactor]);

  // DOM verification (the structural backstop): measure the REAL
  // rendered text widths via Range rects. If any line is wider than
  // its box — the device rendered a wider font than canvas estimated
  // — shrink the font by the measured ratio and let the layout effect
  // redo the split at that size, until the DOM confirms the fit.
  // Lines are non-wrapping blocks, so an overflowing line can only
  // overflow — it can never become two lines and corrupt the sweep.
  useLayoutEffect(() => {
    if (!pEl || layout.text !== displayText || !displayText) return;
    const key = `${displayText}|${boxWidth}|${layoutEpoch}`;
    const spans = pEl.querySelectorAll<HTMLElement>("[data-sub-line]");
    let worst = 1; // worst rendered/available width ratio
    const range = document.createRange();
    if (spans.length > 0) {
      spans.forEach((span) => {
        if (span.clientWidth <= 0) return;
        range.selectNodeContents(span);
        const w = range.getBoundingClientRect().width;
        if (w > 0) worst = Math.max(worst, w / span.clientWidth);
      });
    } else {
      const avail = pEl.clientWidth - TEXT_PADDING_PX;
      if (avail > 0) {
        range.selectNodeContents(pEl);
        const w = range.getBoundingClientRect().width;
        if (w > 0) worst = Math.max(worst, w / avail);
      }
    }
    range.detach();
    if (worst > 1.005) {
      const cur = adjFactor.key === key ? adjFactor : { key, factor: 1, attempts: 0 };
      if (cur.attempts < 4) {
        setAdjFactor({ key, factor: cur.factor * (0.98 / worst), attempts: cur.attempts + 1 });
      }
    }
  }, [layout, pEl, displayText, boxWidth, layoutEpoch, adjFactor]);

  if (!hasCues) return null;

  let backdropOpacity = 0;
  if (currentTime >= firstShowAt) {
    backdropOpacity = 1;
  } else if (currentTime >= leadStart) {
    backdropOpacity = (currentTime - leadStart) / LEAD_SEC;
  }

  if (backdropOpacity <= 0 && !activeCue) return null;

  const fontSize = layout.text === displayText ? layout.fontSize : BASE_REM;
  const lines = layout.text === displayText ? layout.lines : [];
  const multiLine = lines.length > 1;
  const progresses = multiLine
    ? lineProgresses(activeCue ? progress : 0, lines.map(charCount))
    : null;
  const bgPos = activeCue ? `${100 - progress * 100}% 0` : "100% 0";

  return (
    <div
      className="w-full text-center py-4 px-4 -mt-16 relative z-10 rounded-b-lg transition-none"
      style={{
        backgroundColor: `rgba(0, 0, 0, ${0.5 * backdropOpacity})`,
        backdropFilter: `blur(${12 * backdropOpacity}px)`,
        WebkitBackdropFilter: `blur(${12 * backdropOpacity}px)`,
      }}
    >
      {activeCue && (
        <span
          aria-hidden="true"
          className="absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 text-neon-yellow text-lg leading-none pointer-events-none transition-opacity duration-300"
          style={{ opacity: backdropOpacity * 0.55 }}
        >
          &#9834;
        </span>
      )}
      <p
        ref={setPEl}
        className="font-black tracking-wider relative px-6"
        style={
          multiLine
            ? { fontSize: `${fontSize}rem`, opacity: backdropOpacity, whiteSpace: "nowrap" }
            : {
                fontSize: `${fontSize}rem`,
                whiteSpace: "nowrap",
                background: SWEEP_GRADIENT,
                backgroundSize: "200% 100%",
                backgroundPosition: bgPos,
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
                opacity: backdropOpacity,
              }
        }
      >
        {multiLine && progresses
          ? lines.map((line, i) => (
              <span
                key={i}
                data-sub-line={i}
                className="block whitespace-nowrap"
                style={{
                  background: SWEEP_GRADIENT,
                  backgroundSize: "200% 100%",
                  backgroundPosition: `${100 - progresses[i] * 100}% 0`,
                  WebkitBackgroundClip: "text",
                  backgroundClip: "text",
                  color: "transparent",
                }}
              >
                {line}
              </span>
            ))
          : displayText}
      </p>
    </div>
  );
}

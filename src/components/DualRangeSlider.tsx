import { useRef, useCallback, useEffect, useState } from "react";
import { formatTimePrecise, parseTime } from "@/lib/video";
import { clampTenth, MIN_CUE_SEC, nudgeEnd, nudgeStart, STEP_LARGE, STEP_SMALL } from "@/lib/cueTiming";
import { useI18n } from "@/i18n";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";

interface Props {
  min: number;
  max: number;
  startVal: number;
  endVal: number;
  onStartChange: (v: number) => void;
  onEndChange: (v: number) => void;
  /** Called (throttled) while a thumb is being dragged — use for video seek */
  onSeek?: (sec: number) => void;
  /** Called once when a drag is released with the final position — definitive seek */
  onSeekEnd?: (sec: number) => void;
}

const SEEK_THROTTLE_MS = 150;

/**
 * Dual-thumb range slider at 0.1-second granularity with:
 * - Two draggable thumbs (drag seeks the preview, throttled, with a
 *   definitive seek on release)
 * - ±1s and ±0.1s nudge buttons (long-press repeats)
 * - Editable time displays (parseTime: "0:29.5" or "29.5")
 * - Keyboard control on the thumbs (arrows = 0.1s, Shift+arrows = 1s)
 */
export default function DualRangeSlider({
  min,
  max,
  startVal,
  endVal,
  onStartChange,
  onEndChange,
  onSeek,
  onSeekEnd,
}: Props) {
  const t = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<"start" | "end" | null>(null);
  const range = max - min || 1;

  const pctStart = ((startVal - min) / range) * 100;
  const pctEnd = ((endVal - min) / range) * 100;

  const clamp = useCallback((v: number) => clampTenth(v, min, max), [min, max]);

  // Latest values for repeat/seek closures that outlive a render.
  const valuesRef = useRef({ startVal, endVal });
  valuesRef.current = { startVal, endVal };
  const lastSeekRef = useRef(0);
  const lastDragSecRef = useRef<number | null>(null);

  const getSecFromX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return min;
      const rect = track.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return clamp(min + pct * range);
    },
    [min, range, clamp]
  );

  const seekThrottled = useCallback(
    (sec: number) => {
      lastDragSecRef.current = sec;
      const now = Date.now();
      if (now - lastSeekRef.current >= SEEK_THROTTLE_MS) {
        lastSeekRef.current = now;
        onSeek?.(sec);
      }
    },
    [onSeek]
  );

  const handlePointerDown = useCallback(
    (thumb: "start" | "end") => (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      setDragging(thumb);
    },
    []
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragging) return;
      const sec = getSecFromX(e.clientX);
      const { startVal: s, endVal: en } = valuesRef.current;
      if (dragging === "start") {
        const clamped = clamp(Math.min(sec, en - MIN_CUE_SEC));
        if (clamped < en) {
          onStartChange(clamped);
          seekThrottled(clamped);
        }
      } else {
        const clamped = clamp(Math.max(sec, s + MIN_CUE_SEC));
        if (clamped > s) {
          onEndChange(clamped);
          seekThrottled(clamped);
        }
      }
    },
    [dragging, getSecFromX, clamp, onStartChange, onEndChange, seekThrottled]
  );

  const handlePointerUp = useCallback(() => {
    if (dragging && lastDragSecRef.current != null) {
      // Definitive seek on release (SoundCloud seek lag countermeasure).
      lastSeekRef.current = Date.now();
      (onSeekEnd ?? onSeek)?.(lastDragSecRef.current);
    }
    lastDragSecRef.current = null;
    setDragging(null);
  }, [dragging, onSeek, onSeekEnd]);

  const nudge = useCallback(
    (thumb: "start" | "end", delta: number) => {
      const { startVal: s, endVal: en } = valuesRef.current;
      if (thumb === "start") {
        const next = nudgeStart(s, en, delta, min);
        if (next !== s) {
          onStartChange(next);
          onSeek?.(next);
        }
      } else {
        const next = nudgeEnd(s, en, delta, max);
        if (next !== en) {
          onEndChange(next);
          onSeek?.(next);
        }
      }
    },
    [min, max, onStartChange, onEndChange, onSeek]
  );

  const commitInput = useCallback(
    (thumb: "start" | "end", parsed: number) => {
      const { startVal: s, endVal: en } = valuesRef.current;
      const next = clamp(parsed);
      if (thumb === "start") {
        if (next < en) {
          onStartChange(next);
          onSeek?.(next);
        }
      } else if (next > s) {
        onEndChange(next);
        onSeek?.(next);
      }
    },
    [clamp, onStartChange, onEndChange, onSeek]
  );

  // Long-press repeat for nudge buttons
  const repeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startRepeat = useCallback(
    (thumb: "start" | "end", delta: number) => {
      nudge(thumb, delta);
      repeatRef.current = setInterval(() => nudge(thumb, delta), 200);
    },
    [nudge]
  );
  const stopRepeat = useCallback(() => {
    if (repeatRef.current) {
      clearInterval(repeatRef.current);
      repeatRef.current = null;
    }
  }, []);
  useEffect(() => () => stopRepeat(), [stopRepeat]);

  const handleThumbKeyDown = useCallback(
    (thumb: "start" | "end") => (e: React.KeyboardEvent) => {
      const step = e.shiftKey ? STEP_LARGE : STEP_SMALL;
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        e.preventDefault();
        nudge(thumb, -step);
      } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        e.preventDefault();
        nudge(thumb, step);
      }
    },
    [nudge]
  );

  const labels = {
    backLarge: t.editor.backOneSecond,
    backSmall: t.editor.backTenthSecond,
    forwardSmall: t.editor.forwardTenthSecond,
    forwardLarge: t.editor.forwardOneSecond,
  };

  return (
    <div className="space-y-2">
      {/* Time displays with ±1s / ±0.1s nudge buttons and direct input */}
      <div className="flex items-center justify-between gap-1 flex-wrap">
        <TimeControl
          value={startVal}
          ariaLabel={t.editor.startTime}
          labels={labels}
          onRepeatStart={(d) => startRepeat("start", d)}
          onRepeatStop={stopRepeat}
          onCommit={(v) => commitInput("start", v)}
        />
        <span className="text-white/30 text-xs tabular-nums">
          {(Math.round((endVal - startVal) * 10) / 10).toFixed(1)}s
        </span>
        <TimeControl
          value={endVal}
          ariaLabel={t.editor.endTime}
          labels={labels}
          onRepeatStart={(d) => startRepeat("end", d)}
          onRepeatStop={stopRepeat}
          onCommit={(v) => commitInput("end", v)}
        />
      </div>

      {/* Slider track */}
      <div
        ref={trackRef}
        className="relative h-8 flex items-center cursor-pointer touch-none select-none"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        {/* Background track */}
        <div className="absolute left-0 right-0 h-1.5 rounded-full bg-white/10" />

        {/* Selected range */}
        <div
          className="absolute h-1.5 rounded-full bg-neon-blue"
          style={{ left: `${pctStart}%`, width: `${pctEnd - pctStart}%` }}
        />

        {/* Start thumb */}
        <div
          role="slider"
          tabIndex={0}
          aria-label={t.editor.startTime}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={startVal}
          aria-valuetext={formatTimePrecise(startVal)}
          className="absolute w-5 h-5 rounded-full bg-neon-blue border-2 border-white shadow-lg
                     hover:scale-110 active:scale-95 transition-transform cursor-grab active:cursor-grabbing z-10
                     focus-visible:outline-2 focus-visible:outline-neon-blue"
          style={{ left: `calc(${pctStart}% - 10px)` }}
          onPointerDown={handlePointerDown("start")}
          onKeyDown={handleThumbKeyDown("start")}
        />

        {/* End thumb */}
        <div
          role="slider"
          tabIndex={0}
          aria-label={t.editor.endTime}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={endVal}
          aria-valuetext={formatTimePrecise(endVal)}
          className="absolute w-5 h-5 rounded-full bg-neon-blue border-2 border-white shadow-lg
                     hover:scale-110 active:scale-95 transition-transform cursor-grab active:cursor-grabbing z-10
                     focus-visible:outline-2 focus-visible:outline-neon-blue"
          style={{ left: `calc(${pctEnd}% - 10px)` }}
          onPointerDown={handlePointerDown("end")}
          onKeyDown={handleThumbKeyDown("end")}
        />
      </div>

      {/* Min / Max labels */}
      <div className="flex justify-between text-[10px] text-white/30 tabular-nums">
        <span>{formatTimePrecise(min)}</span>
        <span>{formatTimePrecise(max)}</span>
      </div>
    </div>
  );
}

function TimeControl({
  value,
  ariaLabel,
  labels,
  onRepeatStart,
  onRepeatStop,
  onCommit,
}: {
  value: number;
  ariaLabel: string;
  labels: { backLarge: string; backSmall: string; forwardSmall: string; forwardLarge: string };
  onRepeatStart: (delta: number) => void;
  onRepeatStop: () => void;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? formatTimePrecise(value);

  const commit = () => {
    if (draft != null) {
      const parsed = parseTime(draft);
      if (parsed != null) onCommit(parsed);
    }
    setDraft(null);
  };

  const btnClass =
    "min-w-[28px] h-7 px-0.5 flex items-center justify-center rounded text-white/50 hover:text-white/80 hover:bg-white/10 transition-colors";

  return (
    <div className="flex items-center gap-0.5">
      <button
        className={btnClass}
        onPointerDown={() => onRepeatStart(-STEP_LARGE)}
        onPointerUp={onRepeatStop}
        onPointerLeave={onRepeatStop}
        aria-label={labels.backLarge}
      >
        <ChevronsLeft size={14} />
        <span className="text-[9px]">1</span>
      </button>
      <button
        className={btnClass}
        onPointerDown={() => onRepeatStart(-STEP_SMALL)}
        onPointerUp={onRepeatStop}
        onPointerLeave={onRepeatStop}
        aria-label={labels.backSmall}
      >
        <ChevronLeft size={14} />
        <span className="text-[9px]">0.1</span>
      </button>
      <input
        value={shown}
        aria-label={ariaLabel}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => {
          setDraft(formatTimePrecise(value));
          e.target.select();
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setDraft(null);
        }}
        className="w-[4.2rem] text-sm font-mono text-white/80 text-center tabular-nums
                   bg-black/30 border border-white/15 rounded px-1 py-1
                   focus:border-neon-blue/50 focus-visible:outline-2 focus-visible:outline-neon-blue"
      />
      <button
        className={btnClass}
        onPointerDown={() => onRepeatStart(STEP_SMALL)}
        onPointerUp={onRepeatStop}
        onPointerLeave={onRepeatStop}
        aria-label={labels.forwardSmall}
      >
        <span className="text-[9px]">0.1</span>
        <ChevronRight size={14} />
      </button>
      <button
        className={btnClass}
        onPointerDown={() => onRepeatStart(STEP_LARGE)}
        onPointerUp={onRepeatStop}
        onPointerLeave={onRepeatStop}
        aria-label={labels.forwardLarge}
      >
        <span className="text-[9px]">1</span>
        <ChevronsRight size={14} />
      </button>
    </div>
  );
}

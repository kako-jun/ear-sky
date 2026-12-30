import { roundToTenth } from "./video";

/**
 * Pure helpers for the cue timing editor (Issue #20).
 * All times are seconds at 0.1s granularity; the downstream DB/API/subtitle
 * sweep already carry float seconds, so only the editor quantises — to a
 * tenth, never to a whole second.
 */

export const STEP_SMALL = 0.1;
export const STEP_LARGE = 1;
/** Minimum cue length kept when nudging / capturing boundaries. */
export const MIN_CUE_SEC = 0.1;
/** Fallback slider range when a platform exposes no duration (Niconico). */
export const FALLBACK_DURATION = 300;
/** Half-width of the zoomed slider window around a cue. */
export const ZOOM_PAD_SEC = 20;

export function clampTenth(v: number, min: number, max: number): number {
  return roundToTenth(Math.max(min, Math.min(max, v)));
}

/** Nudge a start boundary, keeping at least MIN_CUE_SEC before `end`. */
export function nudgeStart(start: number, end: number, delta: number, min: number): number {
  const next = clampTenth(start + delta, min, end - MIN_CUE_SEC);
  return next < end ? next : start;
}

/** Nudge an end boundary, keeping at least MIN_CUE_SEC after `start`. */
export function nudgeEnd(start: number, end: number, delta: number, max: number): number {
  const next = clampTenth(end + delta, start + MIN_CUE_SEC, max);
  return next > start ? next : end;
}

/**
 * Capture the live playhead into a cue boundary (P1).
 * Returns the patch to apply, or null when the captured position would
 * collapse / invert the cue. `neighbours.prevStartSec` guards the linked
 * previous cue: capturing this cue's start also moves the previous cue's
 * end (useCueEditor linking), so the capture must keep at least
 * MIN_CUE_SEC of the previous cue alive.
 */
export function capturePlayhead(
  cue: { startSec: number; endSec: number },
  playhead: number,
  edge: "start" | "end",
  bounds: { min: number; max: number },
  neighbours?: { prevStartSec?: number },
): { startSec: number } | { endSec: number } | null {
  const t = clampTenth(playhead, bounds.min, bounds.max);
  if (edge === "start") {
    if (t >= cue.endSec) return null;
    if (neighbours?.prevStartSec != null && t < neighbours.prevStartSec + MIN_CUE_SEC) {
      return null;
    }
    return { startSec: t };
  }
  return t > cue.startSec ? { endSec: t } : null;
}

/**
 * Editor-preview range-end decision, owned by VideoSegment (#20 P4).
 * Returns what to do when the playhead reaches the active play range's
 * end (+ post margin): loop back to the range start, pause in place, or
 * nothing yet. Players must not run their own segment-end handling in
 * editor mode (see playerShouldEndSegment) or they would undo this.
 */
export function rangeEndAction(
  range: { start: number; end: number } | null,
  loop: boolean,
  t: number,
  postMargin: number = 0.3,
): { type: "loop"; seekTo: number } | { type: "pause" } | null {
  if (!range || t < range.end + postMargin) return null;
  return loop ? { type: "loop", seekTo: range.start } : { type: "pause" };
}

/**
 * Whether a player may run its own segment-end handling (pause + notify)
 * on this tick. In editor-preview mode VideoSegment owns end detection
 * exclusively via onTimeUpdate/rangeEndAction, so players suppress their
 * own handling — otherwise, at the last cue's end, the player's pause +
 * onSegmentEnd would fire in the same tick right after onTimeUpdate and
 * clear the active range, undoing a loop seek.
 */
export function playerShouldEndSegment(suppressSegmentEnd: boolean, alreadyEnded: boolean): boolean {
  return !suppressSegmentEnd && !alreadyEnded;
}

/**
 * Effective slider duration: a real reported duration wins; anything
 * missing/invalid falls back to FALLBACK_DURATION, and the range always
 * covers the cue end.
 */
export function resolveDuration(reported: number | null | undefined, cueEnd: number): number {
  const base = reported != null && Number.isFinite(reported) && reported > 0
    ? reported
    : FALLBACK_DURATION;
  return Math.max(base, roundToTenth(cueEnd));
}

/** Zoomed slider window around a cue (P5), clamped to [min, max]. */
export function zoomWindow(
  cue: { startSec: number; endSec: number },
  min: number,
  max: number,
  pad: number = ZOOM_PAD_SEC,
): { min: number; max: number } {
  return {
    min: clampTenth(Math.max(min, cue.startSec - pad), min, max),
    max: clampTenth(Math.min(max, cue.endSec + pad), min, max),
  };
}

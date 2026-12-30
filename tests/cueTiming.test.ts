import { describe, expect, it } from "vitest";
import { formatTime, formatTimePrecise, parseTime, roundToTenth } from "../src/lib/video";
import {
  capturePlayhead,
  clampTenth,
  nudgeEnd,
  nudgeStart,
  resolveDuration,
  zoomWindow,
  FALLBACK_DURATION,
} from "../src/lib/cueTiming";

describe("parseTime / formatTimePrecise round-trips (#20 P2)", () => {
  it("parses sub-second colon and plain forms", () => {
    expect(parseTime("0:29.5")).toBe(29.5);
    expect(parseTime("29.5")).toBe(29.5);
    expect(parseTime("1:05.3")).toBeCloseTo(65.3);
    expect(parseTime("0:42")).toBe(42);
    expect(parseTime("90")).toBe(90);
  });

  it("rejects invalid input", () => {
    expect(parseTime("")).toBeNull();
    expect(parseTime("abc")).toBeNull();
    expect(parseTime("-3")).toBeNull();
    expect(parseTime("0:75")).toBeNull();
    expect(parseTime("0:75.2")).toBeNull();
  });

  it("rejects trailing garbage and Infinity instead of partially parsing", () => {
    expect(parseTime("1:30abc")).toBeNull();
    expect(parseTime("29.5abc")).toBeNull();
    expect(parseTime("Infinity")).toBeNull();
    expect(parseTime("29.5 ")).toBe(29.5); // surrounding whitespace is trimmed
  });

  it("formats at 0.1s precision", () => {
    expect(formatTimePrecise(29.5)).toBe("0:29.5");
    expect(formatTimePrecise(0)).toBe("0:00.0");
    expect(formatTimePrecise(65.3)).toBe("1:05.3");
    expect(formatTimePrecise(29.97)).toBe("0:30.0");
  });

  it("round-trips parse(format(x)) at tenth precision", () => {
    for (const v of [0, 5.1, 29.5, 65.3, 299.9, 3600.4]) {
      expect(parseTime(formatTimePrecise(v))).toBeCloseTo(roundToTenth(v), 5);
    }
  });

  it("keeps formatTime whole-second behaviour for other surfaces", () => {
    expect(formatTime(29.9)).toBe("0:29");
    expect(formatTime(65)).toBe("1:05");
  });
});

describe("0.1s clamp / nudge (#20 P2)", () => {
  it("clamps to a tenth, not a whole second", () => {
    expect(clampTenth(29.54, 0, 300)).toBe(29.5);
    expect(clampTenth(29.56, 0, 300)).toBe(29.6);
    expect(clampTenth(-1, 0, 300)).toBe(0);
    expect(clampTenth(400, 0, 300)).toBe(300);
  });

  it("nudges start by 0.1 without crossing end", () => {
    expect(nudgeStart(29.5, 34, 0.1, 0)).toBe(29.6);
    expect(nudgeStart(29.5, 34, -1, 0)).toBe(28.5);
    expect(nudgeStart(33.9, 34, 0.1, 0)).toBe(33.9); // would collapse the cue
    expect(nudgeStart(0, 34, -0.1, 0)).toBe(0);
  });

  it("nudges end by 0.1 without crossing start or max", () => {
    expect(nudgeEnd(29.5, 34, 0.1, 300)).toBe(34.1);
    expect(nudgeEnd(29.5, 34, -0.1, 300)).toBe(33.9);
    expect(nudgeEnd(29.5, 29.6, -0.1, 300)).toBe(29.6);
    expect(nudgeEnd(29.5, 300, 0.1, 300)).toBe(300);
  });
});

describe("set start/end from playhead (#20 P1)", () => {
  const cue = { startSec: 29.5, endSec: 34 };
  const bounds = { min: 0, max: 300 };

  it("captures the playhead at tenth precision", () => {
    expect(capturePlayhead(cue, 31.24, "start", bounds)).toEqual({ startSec: 31.2 });
    expect(capturePlayhead(cue, 31.26, "end", bounds)).toEqual({ endSec: 31.3 });
  });

  it("rejects captures that would invert the cue", () => {
    expect(capturePlayhead(cue, 34, "start", bounds)).toBeNull();
    expect(capturePlayhead(cue, 29.5, "end", bounds)).toBeNull();
  });

  it("clamps captures to bounds", () => {
    expect(capturePlayhead(cue, -5, "start", bounds)).toEqual({ startSec: 0 });
    expect(capturePlayhead(cue, 999, "end", bounds)).toEqual({ endSec: 300 });
  });

  it("rejects a start capture that would collapse the previous cue (#20 should-fix)", () => {
    // Cue 2 starts at 29.5; cue 1 starts at 25. Capturing cue 2's start at
    // 25.0 would move cue 1's end to 25.0 and silently zero it out.
    const cue2 = { startSec: 29.5, endSec: 34 };
    expect(capturePlayhead(cue2, 25.0, "start", bounds, { prevStartSec: 25 })).toBeNull();
    expect(capturePlayhead(cue2, 25.1, "start", bounds, { prevStartSec: 25 })).toEqual({ startSec: 25.1 });
    // Without neighbour info the own-cue check still applies.
    expect(capturePlayhead(cue2, 25.0, "start", bounds)).toEqual({ startSec: 25 });
  });
});

describe("duration handling (#20 P5)", () => {
  it("uses a reported real duration", () => {
    expect(resolveDuration(187.4, 47)).toBe(187.4);
  });

  it("falls back to 300 when the platform reports nothing", () => {
    expect(resolveDuration(null, 47)).toBe(FALLBACK_DURATION);
    expect(resolveDuration(0, 47)).toBe(FALLBACK_DURATION);
    expect(resolveDuration(undefined, 47)).toBe(FALLBACK_DURATION);
  });

  it("always covers the cue end", () => {
    expect(resolveDuration(40, 47.2)).toBe(47.2);
  });

  it("zoom window centres on the cue and clamps to bounds", () => {
    expect(zoomWindow({ startSec: 100, endSec: 105 }, 0, 300, 20)).toEqual({ min: 80, max: 125 });
    expect(zoomWindow({ startSec: 5, endSec: 10 }, 0, 300, 20)).toEqual({ min: 0, max: 30 });
    expect(zoomWindow({ startSec: 290, endSec: 295 }, 0, 300, 20)).toEqual({ min: 270, max: 300 });
  });
});

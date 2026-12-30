import { describe, expect, it } from "vitest";
import { playerShouldEndSegment, rangeEndAction } from "../src/lib/cueTiming";

/**
 * Regression test for the #20 review blocker: loop was broken for the
 * last cue because each player called onTimeUpdate FIRST and then, in
 * the same tick at the same threshold, ran its own segment-end handling
 * (pause + onSegmentEnd), which cleared VideoSegment's active range and
 * undid the loop seek.
 *
 * This harness reproduces the exact production callback order at the
 * VideoSegment/player boundary, using the same helpers both sides now
 * use: VideoSegment decides via rangeEndAction inside onTimeUpdate, and
 * the player gates its own end handling via playerShouldEndSegment.
 */
class BoundaryHarness {
  events: string[] = [];
  range: { start: number; end: number } | null;
  ended = false;

  constructor(
    private opts: { editorPreview: boolean; loop: boolean; segmentEnd: number },
    range: { start: number; end: number } | null,
  ) {
    this.range = range;
  }

  /** One player tick, in production order: onTimeUpdate, then end check. */
  tick(t: number) {
    // --- VideoSegment.handleTimeUpdate (editor branch) ---
    this.events.push(`timeupdate:${t}`);
    if (this.opts.editorPreview) {
      const action = rangeEndAction(this.range, this.opts.loop, t);
      if (action?.type === "loop") {
        this.events.push(`seek:${action.seekTo}`);
      } else if (action?.type === "pause") {
        this.range = null;
        this.events.push("pause");
      }
    }
    // --- Player's own segment-end handling (same tick, same threshold) ---
    if (t >= this.opts.segmentEnd + 0.3 && playerShouldEndSegment(this.opts.editorPreview, this.ended)) {
      this.ended = true;
      this.range = null; // onSegmentEnd cleared the active range (the bug)
      this.events.push("player-segment-end");
    }
  }
}

describe("VideoSegment/player boundary: loop at the last cue (#20 blocker)", () => {
  const lastCueRange = { start: 42, end: 47 };

  it("editor + loop: seeks back to the range start and the player does not undo it", () => {
    const h = new BoundaryHarness({ editorPreview: true, loop: true, segmentEnd: 47 }, { ...lastCueRange });
    h.tick(47.3);
    expect(h.events).toEqual(["timeupdate:47.3", "seek:42"]);
    expect(h.range).toEqual(lastCueRange); // still active for the next loop
    // Next pass reaches the end again and loops again.
    h.tick(47.4);
    expect(h.events.filter((e) => e.startsWith("seek:"))).toHaveLength(2);
    expect(h.events).not.toContain("player-segment-end");
  });

  it("editor + no loop: pauses in place, range cleared once, no player end", () => {
    const h = new BoundaryHarness({ editorPreview: true, loop: false, segmentEnd: 47 }, { ...lastCueRange });
    h.tick(47.3);
    expect(h.events).toEqual(["timeupdate:47.3", "pause"]);
    expect(h.range).toBeNull();
  });

  it("posted card (non-editor): the player still owns segment end, exactly once", () => {
    const h = new BoundaryHarness({ editorPreview: false, loop: false, segmentEnd: 47 }, null);
    h.tick(47.3);
    h.tick(47.4);
    expect(h.events.filter((e) => e === "player-segment-end")).toHaveLength(1);
  });

  it("rangeEndAction does nothing before the post-margin threshold", () => {
    expect(rangeEndAction(lastCueRange, true, 47.2)).toBeNull();
    expect(rangeEndAction(null, true, 99)).toBeNull();
  });
});

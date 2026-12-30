import { describe, expect, it } from "vitest";
import { waveformPath } from "../src/components/motifs/WaveformDivider";

describe("waveformPath", () => {
  it("starts on the centre line at the left edge", () => {
    expect(waveformPath(288, 14)).toMatch(/^M 0 7 /);
  });

  it("spans the full width with one hump per segment", () => {
    const d = waveformPath(288, 14, 24, 5);
    const segments = d.match(/[qt] /g) ?? [];
    // 288 / 24 = 12 half-cycle humps: one `q` plus eleven reflected `t`
    expect(segments).toHaveLength(12);
    // Sum of the horizontal deltas = width (q carries 4 numbers, t carries 2)
    const qDelta = Number(/q [\d.]+ -?[\d.]+ ([\d.]+) 0/.exec(d)?.[1] ?? 0);
    const tDeltas = [...d.matchAll(/ t ([\d.]+) 0/g)].map((m) => Number(m[1]));
    expect(qDelta + tDeltas.reduce((a, b) => a + b, 0)).toBe(288);
  });

  it("keeps the control points within the amplitude band", () => {
    const d = waveformPath(200, 20, 25, 4);
    // Control-point y offsets are ±2*amplitude relative to the centre line
    const offsets = [...d.matchAll(/q [\d.]+ (-?[\d.]+) [\d.]+ 0/g)].map((m) => Number(m[1]));
    expect(offsets.length).toBeGreaterThan(0);
    for (const off of offsets) expect(Math.abs(off)).toBe(8);
  });

  it("ends on the centre line at the right edge", () => {
    // Commands are relative: every segment's endpoint y-delta is 0, so the
    // reflected `t` humps land back on the centre line (no vertical drift),
    // and the horizontal deltas sum to the full width (checked above for
    // the default size; here for a non-default size too).
    for (const d of [waveformPath(288, 14), waveformPath(200, 20, 25, 4)]) {
      // No segment ends off the centre line: the last number of every q/t
      // command (its endpoint y-delta) is 0.
      const tails = [...d.matchAll(/[qt]((?: -?[\d.]+)+)/g)].map((m) =>
        m[1].trim().split(" ").pop(),
      );
      expect(tails.length).toBeGreaterThan(0);
      for (const tail of tails) expect(tail).toBe("0");
    }
    const d2 = waveformPath(200, 20, 25, 4);
    const qDelta2 = Number(/q [\d.]+ -?[\d.]+ ([\d.]+) 0/.exec(d2)?.[1] ?? 0);
    const tDeltas2 = [...d2.matchAll(/ t ([\d.]+) 0/g)].map((m) => Number(m[1]));
    expect(qDelta2 + tDeltas2.reduce((a, b) => a + b, 0)).toBe(200);
  });

  it("honours non-default parameters", () => {
    const d = waveformPath(100, 10, 50, 3);
    // 100 / 50 = 2 half-cycle humps around cy=5, control offset ±2*3
    expect(d).toMatch(/^M 0 5 /);
    expect(d).toContain("q 25 -6 50 0");
    expect(d.match(/[qt] /g) ?? []).toHaveLength(2);
  });

  it("is deterministic", () => {
    expect(waveformPath()).toBe(waveformPath());
  });
});

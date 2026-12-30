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

  it("is deterministic", () => {
    expect(waveformPath()).toBe(waveformPath());
  });
});

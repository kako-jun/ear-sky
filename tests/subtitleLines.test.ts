import { describe, it, expect } from "vitest";
import { breakLines, lineProgresses, charCount } from "../src/lib/subtitleLines";

// Fake measure: every code point is 10px wide, so maxWidth 100 = 10 chars/line.
const measure = (s: string) => Array.from(s).length * 10;
const MAX = 100;

describe("breakLines", () => {
  it("returns the text untouched when it fits on one line", () => {
    expect(breakLines("短い字幕", MAX, measure)).toEqual(["短い字幕"]);
  });

  it("never strands a single character on the last line (greedy would)", () => {
    // 11 chars, 10 fit per line: greedy fill gives 10 + 1.
    const text = "あいうえおかきくけこさ";
    const lines = breakLines(text, MAX, measure);
    expect(lines.length).toBe(2);
    for (const line of lines) {
      expect(charCount(line)).toBeGreaterThan(1);
      expect(measure(line)).toBeLessThanOrEqual(MAX);
    }
    expect(lines.join("")).toBe(text);
  });

  it("balances three lines instead of filling the first two", () => {
    // 21 chars: greedy gives 10 + 10 + 1 (orphan); optimal is even.
    const text = "あいうえおかきくけこさしすせそたちつてとな";
    const lines = breakLines(text, MAX, measure);
    expect(lines.length).toBe(3);
    const lens = lines.map(charCount);
    for (const len of lens) expect(len).toBeGreaterThan(1);
    expect(Math.max(...lens) - Math.min(...lens)).toBeLessThanOrEqual(2);
    expect(lines.join("")).toBe(text);
  });

  it("prefers breaking at a phrase boundary (、)", () => {
    const text = "あああああああ、ああああああ"; // 、 at index 7
    const lines = breakLines(text, MAX, measure);
    expect(lines.length).toBe(2);
    expect(lines[0].endsWith("、")).toBe(true);
    expect(lines.join("")).toBe(text);
  });

  it("never starts a line with closing punctuation (kinsoku)", () => {
    // The slack-optimal break would put 、 at the head of line 2.
    const text = "あああああああああ、ああああ";
    const lines = breakLines(text, MAX, measure);
    for (const line of lines) {
      expect(line.startsWith("、")).toBe(false);
      expect(charCount(line)).toBeGreaterThan(1);
    }
    expect(lines.join("")).toBe(text);
  });

  it("never ends a line with an opening bracket (kinsoku NO_END)", () => {
    // The slack-greedy fill would end line 1 with 「; that break is banned.
    const text = "ああああああああ「ああああああ";
    const lines = breakLines(text, MAX, measure);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(line.endsWith("「")).toBe(false);
      expect(charCount(line)).toBeGreaterThan(1);
    }
    expect(lines.join("")).toBe(text);
  });

  it("judges the orphan rule on the rendered line, not the raw segment (spaced text)", () => {
    // A segment "あ " trims to a 1-char rendered line; the DP must not
    // let a trailing space smuggle an orphan past the check.
    const text = "あああああああ あああああああああ";
    const lines = breakLines(text, MAX, measure);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(charCount(line)).toBeGreaterThan(1);
      expect(measure(line)).toBeLessThanOrEqual(MAX);
      expect(line).not.toMatch(/\s$/u);
    }
    expect(lines.join("")).toBe(text.replace(/\s/gu, ""));
  });

  it("does not start a line with 、 even when a space precedes it", () => {
    const text = "ああああああああ 、あああああああ";
    const lines = breakLines(text, MAX, measure);
    for (const line of lines) {
      expect(line.startsWith("、")).toBe(false);
      expect(charCount(line)).toBeGreaterThan(1);
    }
  });

  it("respects explicit newlines and keeps every line within maxWidth", () => {
    const text = "あいうえおかきくけこさしすせそ\nたちつてと";
    const lines = breakLines(text, MAX, measure);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(MAX);
    expect(lines.join("")).toBe(text.replace("\n", ""));
  });
});

describe("word-unit integrity (kako's real-device reproduction, 2027-01-01)", () => {
  // The exact subtitle kako reproduced with: phrases separated by
  // full-width spaces. Pre-fix, ラー油 split as ラー／油 and 油 —
  // rendered at the head of the next line — lit up before its turn.
  const text = "そばに　つゆ　ラー油";

  it("never splits ラー油 across lines (the old character DP did at this width)", () => {
    // maxWidth 30 is exactly the width of ラー油 itself (3 chars × 10px),
    // so the word fits a line — the old code still produced
    // [そば, に, つゆ, ラー, 油] here.
    const lines = breakLines(text, 30, measure);
    expect(lines).toEqual(["そばに", "つゆ", "ラー油"]);
    for (let i = 0; i + 1 < lines.length; i++) {
      expect(lines[i].endsWith("ラー") && lines[i + 1].startsWith("油")).toBe(false);
    }
    expect(lines.join("")).toBe(text.replace(/　/g, ""));
  });

  it("keeps ラー油 whole at every width where the word itself fits", () => {
    for (let max = 30; max <= 100; max += 5) {
      const lines = breakLines(text, max, measure);
      expect(lines.some((l) => l.includes("ラー油"))).toBe(true);
      for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(max);
    }
  });

  it("does not split ラー油 in the middle of a longer text either", () => {
    const longer = "そばに　つゆ　ラー油　多めでお願いします";
    for (let max = 40; max <= 120; max += 10) {
      const lines = breakLines(longer, max, measure);
      expect(lines.some((l) => l.includes("ラー油"))).toBe(true);
    }
  });

  it("keeps 油 in the last line's sweep window (lineProgresses)", () => {
    const lines = breakLines(text, 30, measure);
    const lengths = lines.map(charCount);
    const idx = lines.findIndex((l) => l.includes("ラー油"));
    expect(idx).toBe(lines.length - 1);
    const total = lengths.reduce((a, b) => a + b, 0);
    const boundary = lengths.slice(0, idx).reduce((a, b) => a + b, 0) / total;
    // Before — and exactly at — the ラー油 line's turn, it has not
    // started filling: 油 cannot light up early.
    expect(lineProgresses(boundary - 0.01, lengths)[idx]).toBe(0);
    expect(lineProgresses(boundary, lengths)[idx]).toBe(0);
    // 油 is the line's last character: it completes only at progress 1.
    expect(lineProgresses(0.99, lengths)[idx]).toBeLessThan(1);
    expect(lineProgresses(1, lengths)[idx]).toBe(1);
    // And the earlier lines are exactly full by then.
    expect(lineProgresses(boundary, lengths).slice(0, idx)).toEqual(
      lengths.slice(0, idx).map(() => 1),
    );
  });
});

describe("lineProgresses", () => {
  it("is the identity for a single line", () => {
    expect(lineProgresses(0, [10])).toEqual([0]);
    expect(lineProgresses(0.3, [10])).toEqual([0.3]);
    expect(lineProgresses(1, [10])).toEqual([1]);
  });

  it("fills line 2 only after line 1 completes (equal lengths)", () => {
    expect(lineProgresses(0.25, [10, 10])).toEqual([0.5, 0]);
    expect(lineProgresses(0.5, [10, 10])).toEqual([1, 0]);
    expect(lineProgresses(0.75, [10, 10])).toEqual([1, 0.5]);
    expect(lineProgresses(1, [10, 10])).toEqual([1, 1]);
  });

  it("weights lines by character share (uneven lengths)", () => {
    // 30 + 10 chars: line 2 starts only at progress 30/40 = 0.75.
    expect(lineProgresses(0.75, [30, 10])).toEqual([1, 0]);
    expect(lineProgresses(0.875, [30, 10])).toEqual([1, 0.5]);
  });

  it("follows the exact lines breakLines produced", () => {
    const text = "あいうえおかきくけこさ";
    const lines = breakLines(text, MAX, measure);
    const lengths = lines.map(charCount);
    const total = lengths.reduce((a, b) => a + b, 0);
    const boundary = lengths[0] / total;
    // Just before line 1 completes, line 2 has not started.
    const before = lineProgresses(boundary - 0.01, lengths);
    expect(before[1]).toBe(0);
    expect(before[0]).toBeLessThan(1);
    // At the boundary line 1 is exactly full and line 2 still empty.
    expect(lineProgresses(boundary, lengths)).toEqual([1, 0]);
    // After it, line 2 is under way while line 1 stays full.
    const after = lineProgresses(boundary + 0.05, lengths);
    expect(after[0]).toBe(1);
    expect(after[1]).toBeGreaterThan(0);
  });

  it("clamps out-of-range progress", () => {
    expect(lineProgresses(-0.5, [10, 10])).toEqual([0, 0]);
    expect(lineProgresses(1.5, [10, 10])).toEqual([1, 1]);
    expect(lineProgresses(Number.NaN, [10, 10])).toEqual([0, 0]);
  });

  it("handles zero-length lines without stalling the sequence", () => {
    expect(lineProgresses(0.5, [10, 0, 10])).toEqual([1, 0, 0]);
    expect(lineProgresses(0.6, [10, 0, 10])).toEqual([1, 1, 0.2]);
    expect(lineProgresses(0.5, [0, 0])).toEqual([0.5, 0.5]);
  });
});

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

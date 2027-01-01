/**
 * Subtitle line breaking + per-line karaoke sweep mapping (Issue #24).
 *
 * Two pure pieces, deliberately shared: the SAME line split drives both
 * the rendered layout and the sweep, so the order the viewer sees lines
 * fill can never disagree with the lines on screen.
 *
 * - breakLines(): optimal (balanced) line breaking. Greedy fill would
 *   strand a single character on the last line for many texts — kako
 *   (2027-01-01): 「1文字だけの改行などないように、最適な改行をすべき」.
 *   A DP over break positions minimises raggedness, forbids 1-character
 *   lines, respects basic kinsoku (a line may not start with closing
 *   punctuation nor end with an opening bracket), and prefers breaking
 *   at phrase boundaries (spaces, 、。etc.).
 * - lineProgresses(): maps the cue's overall progress (0..1) onto each
 *   line by character share, sequentially — line 2 does not start
 *   filling until line 1 is complete.
 */

/** Characters a line must not START with (kinsoku). */
const NO_START = new Set(Array.from("、。，．・：；！？）」』】〉》ー…‥)]}!?.,:;"));
/** Characters a line must not END with (kinsoku). */
const NO_END = new Set(Array.from("（「『【〈《([{"));
/** Breaking right after one of these is a phrase boundary (preferred). */
const PHRASE_END = new Set(Array.from("、。，．！？!?・：；:;"));

const ONE_CHAR_LINE_PENALTY = 1_000_000;
const KINSOKU_PENALTY = 1_000_000;
const PHRASE_BONUS = 400;
/** Fixed per-line cost so the DP does not add lines it doesn't need. */
const LINE_COST = 60;

export type MeasureFn = (text: string) => number;

function isSpace(ch: string): boolean {
  return ch === " " || ch === "　";
}

/**
 * Break `text` into lines of at most `maxWidth` (measured by `measure`),
 * choosing the most balanced split. Returns [text] when it fits on one
 * line. Explicit "\n" in the text is always a break. A single "word"
 * longer than maxWidth overflows on its own line rather than looping.
 */
export function breakLines(text: string, maxWidth: number, measure: MeasureFn): string[] {
  if (!text) return [text];
  const paragraphs = text.split("\n");
  const out: string[] = [];
  for (const p of paragraphs) {
    if (p === "") continue;
    out.push(...breakParagraph(p, maxWidth, measure));
  }
  return out.length > 0 ? out : [text];
}

function breakParagraph(text: string, maxWidth: number, measure: MeasureFn): string[] {
  if (measure(text) <= maxWidth) return [text];

  const chars = Array.from(text);
  const n = chars.length;

  // Prefix substrings are measured directly (subtitle texts are short,
  // and substring measurement stays exact for kerning/ligatures).
  const width = (from: number, to: number) => measure(chars.slice(from, to).join(""));

  // dp[i] = minimal cost of breaking chars[i..n]; next[i] = end of the
  // first line of that optimal breaking.
  const dp = new Array<number>(n + 1).fill(Infinity);
  const next = new Array<number>(n + 1).fill(n);
  dp[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    // A line may not start with a space.
    if (isSpace(chars[i])) {
      dp[i] = dp[i + 1];
      next[i] = i + 1;
      continue;
    }
    for (let j = i + 1; j <= n; j++) {
      const last = chars[j - 1];
      const w = width(i, j);
      if (w > maxWidth && j > i + 1) break; // only a lone char may overflow
      if (dp[j] === Infinity) continue;

      const slack = Math.max(0, maxWidth - w) / maxWidth;
      let cost = LINE_COST + slack * slack * 1000 + dp[j];
      const lineLen = j - i;
      if (lineLen === 1 && n > 1) cost += ONE_CHAR_LINE_PENALTY;
      if (j < n) {
        if (NO_START.has(chars[j])) cost += KINSOKU_PENALTY;
        if (NO_END.has(last)) cost += KINSOKU_PENALTY;
        if (PHRASE_END.has(last) || isSpace(last)) cost -= PHRASE_BONUS;
      }
      if (cost < dp[i]) {
        dp[i] = cost;
        next[i] = j;
      }
    }
  }

  const lines: string[] = [];
  let i = 0;
  while (i < n) {
    let j = next[i];
    if (j <= i) j = i + 1; // safety: always make progress
    const line = chars.slice(i, j).join("").replace(/[\s　]+$/u, "");
    if (line) lines.push(line);
    i = j;
    while (i < n && isSpace(chars[i])) i++; // a break consumes following spaces
  }
  return lines.length > 0 ? lines : [text];
}

/**
 * Map overall cue progress onto per-line progress, sequentially by
 * character share. `lineLengths` are the character counts (code points)
 * of the exact lines being displayed, so layout and sweep always agree.
 */
export function lineProgresses(progress: number, lineLengths: number[]): number[] {
  const total = lineLengths.reduce((a, b) => a + b, 0);
  if (total <= 0) return lineLengths.map(() => (progress >= 1 ? 1 : 0));
  let consumed = Math.min(1, Math.max(0, progress)) * total;
  return lineLengths.map((len) => {
    if (len <= 0) return consumed > 0 ? 1 : 0;
    const p = Math.min(1, Math.max(0, consumed / len));
    consumed -= Math.min(consumed, len);
    return p;
  });
}

/** Character count (code points) — the unit lineProgresses works in. */
export function charCount(text: string): number {
  return Array.from(text).length;
}

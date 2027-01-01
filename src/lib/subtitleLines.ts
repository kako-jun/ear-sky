/**
 * Subtitle line breaking + per-line karaoke sweep mapping (Issue #24).
 *
 * Three pure pieces, deliberately shared: the SAME line split drives
 * both the rendered layout and the sweep, so the order the viewer sees
 * lines fill can never disagree with the lines on screen.
 *
 * - breakLines(): optimal (balanced) line breaking over WORD UNITS.
 *   Kako (2027-01-01): 「1文字だけの改行などないように、最適な改行を
 *   すべき」 — and, from his real-device reproduction with the subtitle
 *   「そばに　つゆ　ラー油」, a word must never be split across lines
 *   (ラー油 broke as ラー／油 and 油 lit up first). So the text is
 *   first tokenised into unbreakable units: a unit is a run of
 *   characters terminated by a phrase boundary (a space, which the
 *   break consumes, or phrase punctuation 、。etc., which stays
 *   attached to its unit — Japanese phrase punctuation belongs with
 *   what precedes it). A DP over unit boundaries minimises raggedness,
 *   forbids 1-character lines, and respects basic kinsoku (a line may
 *   not start with closing punctuation nor end with an opening
 *   bracket). These are strong penalties, not absolutes: in a
 *   width-forced corner where no unit-respecting split can satisfy
 *   everything at once, the DP picks the least-bad option. A unit is
 *   split internally ONLY when the unit alone is
 *   wider than the line; that fallback uses the character-level DP,
 *   with Intl.Segmenter word boundaries (where available) as
 *   preferred break points. Intl.Segmenter is deliberately NOT the
 *   primary tokeniser: a space/punctuation-delimited run is
 *   unbreakable by construction, whatever a segmenter would do.
 * - lineProgresses(): maps the cue's overall progress (0..1) onto each
 *   line by character share, sequentially — line 2 does not start
 *   filling until line 1 is complete.
 *
 * The component side completes the guarantee: Subtitle.tsx renders
 * each computed line as a non-wrapping block and verifies the real
 * rendered widths in the DOM, so a computed line can never re-wrap on
 * device and drift away from the split the sweep is using.
 */

/** Characters a line must not START with (kinsoku). */
const NO_START = new Set(Array.from("、。，．・：；！？）」』】〉》ー…‥)]}!?.,;:\""));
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
 * choosing the most balanced split that never breaks a word unit.
 * Returns [text] when it fits on one line. Explicit "\n" in the text
 * forces a break (blank lines are collapsed, as HTML rendering would
 * collapse them anyway). A single character wider than maxWidth
 * overflows on its own line rather than looping.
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

/**
 * An unbreakable unit of a paragraph, as a char range [start, end).
 * A unit ends at a space (the space itself belongs to no unit) or
 * right after phrase punctuation (which stays with its unit).
 */
interface Unit {
  start: number;
  end: number;
}

function tokenize(chars: string[]): Unit[] {
  const units: Unit[] = [];
  let i = 0;
  const n = chars.length;
  while (i < n) {
    if (isSpace(chars[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !isSpace(chars[j])) {
      j++;
      if (PHRASE_END.has(chars[j - 1])) break; // unit ends after phrase punctuation
    }
    units.push({ start: i, end: j });
    i = j;
  }
  return units;
}

/** Per-character prefix widths: one measure per character, O(1) per span. */
function prefixWidths(chars: string[], measure: MeasureFn): number[] {
  const prefix = new Array<number>(chars.length + 1).fill(0);
  for (let i = 0; i < chars.length; i++) prefix[i + 1] = prefix[i] + measure(chars[i]);
  return prefix;
}

function breakParagraph(text: string, maxWidth: number, measure: MeasureFn): string[] {
  if (measure(text) <= maxWidth) return [text];

  const chars = Array.from(text);
  const prefix = prefixWidths(chars, measure);
  const width = (from: number, to: number) => prefix[to] - prefix[from];

  const units = tokenize(chars);
  if (units.length === 0) return [text];

  const totalVisible = units.reduce((a, u) => a + (u.end - u.start), 0);

  // Walk the units in order. Consecutive units that fit the line are
  // grouped and broken optimally by the unit DP; a unit that alone is
  // wider than the line is pre-split by the character DP and its lines
  // are forced (the only case a word may be split at all).
  const lines: string[] = [];
  let group: Unit[] = [];
  const flushGroup = () => {
    if (group.length === 0) return;
    lines.push(...breakUnitGroup(group, chars, width, maxWidth, totalVisible));
    group = [];
  };
  for (const u of units) {
    if (width(u.start, u.end) > maxWidth) {
      flushGroup();
      lines.push(...breakCharLevel(chars.slice(u.start, u.end).join(""), maxWidth, measure));
    } else {
      group.push(u);
    }
  }
  flushGroup();
  return lines.length > 0 ? lines : [text];
}

/**
 * Optimal breaking of a group of units (each of which fits the line
 * on its own). Breaks fall only on unit boundaries, so no word is
 * ever split and no line can start or end mid-phrase.
 */
function breakUnitGroup(
  units: Unit[],
  chars: string[],
  width: (from: number, to: number) => number,
  maxWidth: number,
  totalVisible: number,
): string[] {
  const m = units.length;
  const visible = units.map((u) => u.end - u.start);
  // dp[k] = minimal cost of breaking units[k..m]; next[k] = last unit
  // index of the first line of that optimal breaking.
  const dp = new Array<number>(m + 1).fill(Infinity);
  const next = new Array<number>(m + 1).fill(m - 1);
  dp[m] = 0;

  for (let k = m - 1; k >= 0; k--) {
    for (let e = k; e < m; e++) {
      const w = width(units[k].start, units[e].end);
      if (w > maxWidth) break; // adding more units only gets wider
      if (dp[e + 1] === Infinity) continue;

      let lineVisible = 0;
      for (let t = k; t <= e; t++) lineVisible += visible[t];
      const lastChar = chars[units[e].end - 1];
      const slack = Math.max(0, maxWidth - w) / maxWidth;
      let cost = LINE_COST + slack * slack * 1000 + dp[e + 1];
      if (lineVisible === 1 && totalVisible > 1) cost += ONE_CHAR_LINE_PENALTY;
      if (e + 1 < m) {
        const nextFirst = chars[units[e + 1].start];
        if (NO_START.has(nextFirst)) cost += KINSOKU_PENALTY;
        if (NO_END.has(lastChar)) cost += KINSOKU_PENALTY;
        // Every unit boundary is a phrase boundary (a space, or phrase
        // punctuation ending the unit) — prefer breaking there.
        cost -= PHRASE_BONUS;
        if (PHRASE_END.has(lastChar)) cost -= PHRASE_BONUS;
      }
      if (cost < dp[k]) {
        dp[k] = cost;
        next[k] = e;
      }
    }
  }

  const lines: string[] = [];
  let k = 0;
  while (k < m) {
    let e = next[k];
    if (e < k) e = k; // safety: always make progress
    lines.push(chars.slice(units[k].start, units[e].end).join(""));
    k = e + 1;
  }
  return lines;
}

/**
 * Character-level breaking — the fallback for a single unit that is
 * wider than the line on its own (the only place a word may split).
 * Word boundaries from Intl.Segmenter (when available) earn the
 * phrase bonus, so even here the split prefers word edges.
 */
function breakCharLevel(text: string, maxWidth: number, measure: MeasureFn): string[] {
  if (measure(text) <= maxWidth) return [text];

  const chars = Array.from(text);
  const n = chars.length;
  // Per-character prefix sums are exact for kana/kanji; for latin
  // kerning the small SAFETY margin absorbs the difference.
  const SAFETY = 0.98;
  const limit = maxWidth * SAFETY;
  const prefix = prefixWidths(chars, measure);
  const width = (from: number, to: number) => prefix[to] - prefix[from];

  // Preferred break positions: ends of word-like segments.
  const wordEnds = new Set<number>();
  try {
    type SegmenterCtor = new (
      locale: string,
      options: { granularity: "word" },
    ) => { segment(text: string): Iterable<{ segment: string; isWordLike?: boolean }> };
    const Seg = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
    if (typeof Seg === "function") {
      const segmenter = new Seg("ja", { granularity: "word" });
      let pos = 0;
      for (const part of segmenter.segment(text)) {
        pos += Array.from(part.segment).length;
        if (part.isWordLike) wordEnds.add(pos);
      }
    }
  } catch {
    // No segmenter — character DP proceeds without word bonuses.
  }

  const dp = new Array<number>(n + 1).fill(Infinity);
  const next = new Array<number>(n + 1).fill(n);
  dp[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j <= n; j++) {
      const w = width(i, j);
      if (w > limit && j > i + 1) break; // only a lone char may overflow
      if (dp[j] === Infinity) continue;

      const last = chars[j - 1];
      const slack = Math.max(0, limit - w) / limit;
      let cost = LINE_COST + slack * slack * 1000 + dp[j];
      if (j - i === 1 && n > 1) cost += ONE_CHAR_LINE_PENALTY;
      if (j < n) {
        if (NO_START.has(chars[j])) cost += KINSOKU_PENALTY;
        if (NO_END.has(last)) cost += KINSOKU_PENALTY;
        if (PHRASE_END.has(last) || wordEnds.has(j)) cost -= PHRASE_BONUS;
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
    lines.push(chars.slice(i, j).join(""));
    i = j;
  }
  return lines.length > 0 ? lines : [text];
}

/**
 * Map overall cue progress onto per-line progress, sequentially by
 * character share. `lineLengths` are the character counts (code points)
 * of the exact lines being displayed, so layout and sweep always agree.
 */
export function lineProgresses(progress: number, lineLengths: number[]): number[] {
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const total = lineLengths.reduce((a, b) => a + b, 0);
  if (total <= 0) return lineLengths.map(() => p);
  let consumed = p * total;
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

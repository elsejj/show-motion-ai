import type { WordTiming as TimelineWordTiming } from "../../shared/hydration/timeline";

export interface TTSWordTiming {
  word: string;
  charStart: number;
  charEnd: number;
  startMs: number;
  endMs: number;
}

export interface SpokenWordInput {
  word: string;
  startMs: number;
  endMs: number;
}

const ASCII_TOKEN_RE = /[A-Za-z0-9]+(?:[._'-][A-Za-z0-9]+)*|\s+|./gu;
const PAUSE_PUNCT_STRONG = /[。！？.!?]/;
const PAUSE_PUNCT_MED = /[，；：,;:\n]/;
const PAUSE_PUNCT_LIGHT = /[、]/;

function tokenizeOriginalText(
  text: string,
): Array<{ word: string; charStart: number; charEnd: number }> {
  const tokens: Array<{ word: string; charStart: number; charEnd: number }> = [];
  for (const m of text.matchAll(ASCII_TOKEN_RE)) {
    const val = m[0];
    const start = m.index ?? 0;
    if (/^\s+$/.test(val)) continue;
    tokens.push({ word: val, charStart: start, charEnd: start + val.length });
  }
  return tokens;
}

export function weightedInterpolationAlign(
  text: string,
  durationMs: number,
): TTSWordTiming[] {
  const tokens = tokenizeOriginalText(text);
  if (tokens.length === 0) return [];

  const totalMs = Math.max(1, Math.round(durationMs));
  const weights = tokens.map((tok) => {
    const w = tok.word;
    if (PAUSE_PUNCT_STRONG.test(w)) return 2.5;
    if (PAUSE_PUNCT_MED.test(w)) return 1.8;
    if (PAUSE_PUNCT_LIGHT.test(w)) return 1.4;
    if (/^[A-Za-z0-9_.'-]+$/.test(w)) {
      return Math.max(0.6, w.length * 0.35);
    }
    return 1.0;
  });

  const sumWeights = weights.reduce((a, b) => a + b, 0) || 1;
  const result: TTSWordTiming[] = [];
  let cursor = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    const startMs = Math.round(cursor);
    cursor += (weights[i]! / sumWeights) * totalMs;
    const endMs =
      i === tokens.length - 1
        ? totalMs
        : Math.max(startMs, Math.round(cursor));

    result.push({
      word: tok.word,
      charStart: tok.charStart,
      charEnd: tok.charEnd,
      startMs,
      endMs,
    });
  }

  return result;
}

/**
 * Monotonic LCS character-anchor alignment handling TTS text_normalization expansions
 * (e.g. "2026年" -> "二零二六年", "99.95%" -> "百分之九十九点九五").
 */
export function alignSpokenWordsToOriginalText(
  originalText: string,
  spokenWords: SpokenWordInput[],
  totalDurationMs: number,
): TTSWordTiming[] {
  const origTokens = tokenizeOriginalText(originalText);
  if (origTokens.length === 0) return [];
  if (spokenWords.length === 0) {
    return weightedInterpolationAlign(originalText, totalDurationMs);
  }

  const safeDurationMs = Math.max(1, Math.round(totalDurationMs));

  // Build normalized spoken character timeline
  const spokenChars: Array<{ ch: string; startMs: number; endMs: number }> = [];
  let lastEnd = 0;
  for (const sw of spokenWords) {
    const sMs = Math.max(lastEnd, Math.min(safeDurationMs, Math.round(sw.startMs)));
    const eMs = Math.max(sMs, Math.min(safeDurationMs, Math.round(sw.endMs)));
    lastEnd = eMs;

    const chars = Array.from(sw.word).filter((c) => !/\s/.test(c));
    const n = Math.max(1, chars.length);
    for (let i = 0; i < chars.length; i++) {
      const chStart = Math.round(sMs + ((eMs - sMs) * i) / n);
      const chEnd = Math.round(sMs + ((eMs - sMs) * (i + 1)) / n);
      spokenChars.push({
        ch: chars[i]!.toLowerCase(),
        startMs: chStart,
        endMs: Math.max(chStart, chEnd),
      });
    }
  }

  if (spokenChars.length === 0) {
    return weightedInterpolationAlign(originalText, safeDurationMs);
  }

  // Extract non-whitespace characters from originalText with their UTF-16 index
  const origChars: Array<{ ch: string; utf16Idx: number }> = [];
  for (let i = 0; i < originalText.length; ) {
    const cp = originalText.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    if (!/\s/.test(ch)) {
      origChars.push({ ch: ch.toLowerCase(), utf16Idx: i });
    }
    i += ch.length;
  }

  const n = origChars.length;
  const m = spokenChars.length;

  // LCS DP table (Uint16Array per row; narration segments are short <= ~300 chars)
  const dp: Uint16Array[] = Array.from(
    { length: n + 1 },
    () => new Uint16Array(m + 1),
  );
  for (let i = 1; i <= n; i++) {
    const row = dp[i]!;
    const prevRow = dp[i - 1]!;
    const oc = origChars[i - 1]!.ch;
    for (let j = 1; j <= m; j++) {
      if (oc === spokenChars[j - 1]!.ch) {
        row[j] = prevRow[j - 1]! + 1;
      } else {
        row[j] = Math.max(prevRow[j]!, row[j - 1]!);
      }
    }
  }

  // Backtrack matched character pairs
  const matchedPairs: Array<{ origIdx: number; spokenIdx: number }> = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (origChars[i - 1]!.ch === spokenChars[j - 1]!.ch) {
      matchedPairs.push({ origIdx: i - 1, spokenIdx: j - 1 });
      i -= 1;
      j -= 1;
    } else if (dp[i - 1]![j]! >= dp[i]![j - 1]!) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  matchedPairs.reverse();

  if (matchedPairs.length === 0) {
    return weightedInterpolationAlign(originalText, safeDurationMs);
  }

  const utf16ToTiming = new Map<number, { startMs: number; endMs: number }>();
  for (const pair of matchedPairs) {
    const oc = origChars[pair.origIdx]!;
    const sc = spokenChars[pair.spokenIdx]!;
    utf16ToTiming.set(oc.utf16Idx, { startMs: sc.startMs, endMs: sc.endMs });
  }

  // Resolve each original token's timing via matched anchors + gap interpolation
  const rawTokenTimings: Array<{
    word: string;
    charStart: number;
    charEnd: number;
    startMs: number | null;
    endMs: number | null;
  }> = origTokens.map((tok) => {
    let minStart: number | null = null;
    let maxEnd: number | null = null;
    for (let pos = tok.charStart; pos < tok.charEnd; pos++) {
      const hit = utf16ToTiming.get(pos);
      if (hit) {
        if (minStart === null || hit.startMs < minStart) minStart = hit.startMs;
        if (maxEnd === null || hit.endMs > maxEnd) maxEnd = hit.endMs;
      }
    }
    return {
      ...tok,
      startMs: minStart,
      endMs: maxEnd,
    };
  });

  // Fill unmatched gaps using surrounding anchors (or 0 .. safeDurationMs)
  const result: TTSWordTiming[] = [];
  let idx = 0;
  let prevEndMs = 0;

  while (idx < rawTokenTimings.length) {
    const cur = rawTokenTimings[idx]!;
    if (cur.startMs !== null && cur.endMs !== null) {
      const startMs = Math.max(prevEndMs, Math.min(safeDurationMs, cur.startMs));
      const endMs = Math.max(startMs, Math.min(safeDurationMs, cur.endMs));
      result.push({
        word: cur.word,
        charStart: cur.charStart,
        charEnd: cur.charEnd,
        startMs,
        endMs,
      });
      prevEndMs = endMs;
      idx += 1;
      continue;
    }

    // Find end of unmatched run
    let gapEnd = idx + 1;
    while (
      gapEnd < rawTokenTimings.length &&
      rawTokenTimings[gapEnd]!.startMs === null
    ) {
      gapEnd += 1;
    }

    const nextAnchorStart =
      gapEnd < rawTokenTimings.length && rawTokenTimings[gapEnd]!.startMs !== null
        ? Math.max(prevEndMs, rawTokenTimings[gapEnd]!.startMs!)
        : safeDurationMs;

    const gapCount = gapEnd - idx;
    const span = Math.max(0, nextAnchorStart - prevEndMs);
    for (let k = 0; k < gapCount; k++) {
      const tok = rawTokenTimings[idx + k]!;
      const startMs = Math.round(prevEndMs + (span * k) / gapCount);
      const endMs = Math.max(
        startMs,
        Math.round(prevEndMs + (span * (k + 1)) / gapCount),
      );
      result.push({
        word: tok.word,
        charStart: tok.charStart,
        charEnd: tok.charEnd,
        startMs,
        endMs,
      });
    }
    prevEndMs = nextAnchorStart;
    idx = gapEnd;
  }

  return result;
}

export function toTimelineWordTimings(
  timings: TTSWordTiming[],
): TimelineWordTiming[] {
  return timings.map((t) => ({
    text: t.word,
    charStart: t.charStart,
    charEnd: t.charEnd,
    startMs: t.startMs,
    endMs: t.endMs,
  }));
}

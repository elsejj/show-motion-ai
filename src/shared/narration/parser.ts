import { ID_PATTERN } from "../ir/schemas";

export interface NarrationCueAnchor {
  action: "show" | "mark";
  targetId: string;
  charOffset: number;
  segmentIndex: number;
  localCharOffset: number;
}

export const DEFAULT_SPEAKER_TURN_PAUSE_MS = 180;

export interface SpeechSegment {
  index: number;
  text: string;
  pauseAfterMs: number;
  globalStartCharOffset: number;
  speakerId?: string;
}

export interface InvalidPauseTag {
  raw: string;
  ms: number;
}

export interface ParsedNarration {
  cleanText: string;
  anchors: NarrationCueAnchor[];
  segments: SpeechSegment[];
  leadingPauseMs: number;
  totalPauseMs: number;
  unknownTags: string[];
  invalidPauses: InvalidPauseTag[];
  speakersUsed: string[];
}

const CUE_TAG_RE = /^\[(show|mark):([a-zA-Z][a-zA-Z0-9_-]{0,31})\]$/;
const SAY_TAG_RE = /^\[say:([a-zA-Z][a-zA-Z0-9_-]{0,31})\]$/;
const PAUSE_TAG_RE = /^\[pause:(\d+)ms\]$/;
const BRACKET_TOKEN_RE = /\[[^\]]*\]/g;
const ASCII_WORD_CHAR_RE = /[A-Za-z0-9]/;

function isAsciiWordChar(ch: string | undefined): boolean {
  return ch !== undefined && ASCII_WORD_CHAR_RE.test(ch);
}

function isCjkChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

interface PendingAnchor {
  action: "show" | "mark";
  targetId: string;
  segmentIndex: number;
  localCharOffset: number;
}

export function parseNarration(narration: string): ParsedNarration {
  const unknownTags: string[] = [];
  const invalidPauses: InvalidPauseTag[] = [];
  const pendingAnchors: PendingAnchor[] = [];
  const segments: SpeechSegment[] = [];

  let leadingPauseMs = 0;
  let currentText = "";
  let currentSpeakerId: string | undefined;
  const speakersUsedSet = new Set<string>();
  let pendingSpaceAfterTag = false;
  let lastSegmentIndexWithPause = -1;

  const appendPlainChunk = (rawChunk: string) => {
    const collapsed = rawChunk.replace(/\s+/g, " ");
    if (collapsed.length === 0) return;

    const hadLeadingSpace = /^\s/.test(collapsed);
    const hadTrailingSpace = /\s$/.test(collapsed);
    const trimmed = collapsed.trim();

    if (trimmed.length === 0) {
      if (currentText.length > 0) {
        pendingSpaceAfterTag = true;
      }
      return;
    }

    if (currentText.length === 0) {
      currentText = trimmed;
      pendingSpaceAfterTag = hadTrailingSpace;
      return;
    }

    const needSpaceCheck = pendingSpaceAfterTag || hadLeadingSpace;
    if (needSpaceCheck) {
      const leftLast = currentText.at(-1);
      const rightFirst = trimmed.at(0);
      const bothCjk = isCjkChar(leftLast) && isCjkChar(rightFirst);
      const hasAsciiBoundary = isAsciiWordChar(leftLast) || isAsciiWordChar(rightFirst);
      if (!bothCjk && hasAsciiBoundary) {
        const boundaryOffset = currentText.length;
        const curSegIdx = segments.length;
        currentText += " ";
        for (const anchor of pendingAnchors) {
          if (anchor.segmentIndex === curSegIdx && anchor.localCharOffset === boundaryOffset) {
            anchor.localCharOffset += 1;
          }
        }
      }
    }

    currentText += trimmed;
    pendingSpaceAfterTag = hadTrailingSpace;
  };

  const flushSegment = () => {
    const trimmed = currentText.trim();
    if (trimmed.length > 0) {
      const idx = segments.length;
      segments.push({
        index: idx,
        text: trimmed,
        pauseAfterMs: 0,
        globalStartCharOffset: 0,
        ...(currentSpeakerId ? { speakerId: currentSpeakerId } : {}),
      });
      lastSegmentIndexWithPause = idx;
    }
    currentText = "";
    pendingSpaceAfterTag = false;
  };

  // Tokenize bracket tags in order
  let cursor = 0;
  for (const match of narration.matchAll(BRACKET_TOKEN_RE)) {
    const matchIndex = match.index ?? 0;
    if (matchIndex > cursor) {
      appendPlainChunk(narration.slice(cursor, matchIndex));
    }

    const token = match[0];
    const cueMatch = CUE_TAG_RE.exec(token);
    if (cueMatch) {
      const action = cueMatch[1] as "show" | "mark";
      const targetId = cueMatch[2]!;
      if (ID_PATTERN.test(targetId)) {
        // Determine effective local offset if a space will be inserted before next word
        pendingAnchors.push({
          action,
          targetId,
          segmentIndex: segments.length,
          localCharOffset: currentText.length,
        });
      } else {
        unknownTags.push(token);
      }
    } else {
      const sayMatch = SAY_TAG_RE.exec(token);
      if (sayMatch) {
        const nextSpeakerId = sayMatch[1]!;
        if (ID_PATTERN.test(nextSpeakerId)) {
          speakersUsedSet.add(nextSpeakerId);
          const switchedSpeaker = nextSpeakerId !== currentSpeakerId;
          if (currentText.trim().length > 0) {
            flushSegment();
            if (
              switchedSpeaker &&
              lastSegmentIndexWithPause >= 0 &&
              segments[lastSegmentIndexWithPause] &&
              segments[lastSegmentIndexWithPause]!.pauseAfterMs === 0
            ) {
              segments[lastSegmentIndexWithPause]!.pauseAfterMs =
                DEFAULT_SPEAKER_TURN_PAUSE_MS;
            }
          }
          currentSpeakerId = nextSpeakerId;
        } else {
          unknownTags.push(token);
        }
      } else {
        const pauseMatch = PAUSE_TAG_RE.exec(token);
        if (pauseMatch) {
          const ms = Number.parseInt(pauseMatch[1]!, 10);
          if (!Number.isFinite(ms) || ms < 100 || ms > 3000) {
            invalidPauses.push({ raw: token, ms });
          }
          const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
          if (currentText.trim().length > 0) {
            flushSegment();
          }
          if (segments.length === 0) {
            leadingPauseMs += safeMs;
          } else if (lastSegmentIndexWithPause >= 0 && segments[lastSegmentIndexWithPause]) {
            segments[lastSegmentIndexWithPause]!.pauseAfterMs += safeMs;
          }
        } else {
          unknownTags.push(token);
        }
      }
    }

    cursor = matchIndex + token.length;
  }

  if (cursor < narration.length) {
    const tail = narration.slice(cursor);
    const unclosedIdx = tail.indexOf("[");
    if (unclosedIdx >= 0) {
      appendPlainChunk(tail.slice(0, unclosedIdx));
      unknownTags.push(tail.slice(unclosedIdx));
    } else {
      appendPlainChunk(tail);
    }
  }

  flushSegment();

  // Build cleanText and compute global offsets for segments and anchors
  let cleanText = "";
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (i > 0) {
      const prevSeg = segments[i - 1]!;
      if (isAsciiWordChar(prevSeg.text.at(-1)) && isAsciiWordChar(seg.text.at(0))) {
        cleanText += " ";
      }
    }
    seg.globalStartCharOffset = cleanText.length;
    cleanText += seg.text;
  }

  const anchors: NarrationCueAnchor[] = pendingAnchors.map((a) => {
    if (segments.length === 0) {
      return {
        action: a.action,
        targetId: a.targetId,
        charOffset: 0,
        segmentIndex: 0,
        localCharOffset: 0,
      };
    }

    if (a.segmentIndex < segments.length) {
      const seg = segments[a.segmentIndex]!;
      const localCharOffset = Math.min(a.localCharOffset, seg.text.length);
      return {
        action: a.action,
        targetId: a.targetId,
        charOffset: seg.globalStartCharOffset + localCharOffset,
        segmentIndex: a.segmentIndex,
        localCharOffset,
      };
    }

    // Trailing anchor after final pause with no following speech: clamp to end of last segment
    const lastIdx = segments.length - 1;
    const lastSeg = segments[lastIdx]!;
    return {
      action: a.action,
      targetId: a.targetId,
      charOffset: lastSeg.globalStartCharOffset + lastSeg.text.length,
      segmentIndex: lastIdx,
      localCharOffset: lastSeg.text.length,
    };
  });

  const totalPauseMs =
    leadingPauseMs + segments.reduce((sum, seg) => sum + seg.pauseAfterMs, 0);

  return {
    cleanText,
    anchors,
    segments,
    leadingPauseMs,
    totalPauseMs,
    unknownTags,
    invalidPauses,
    speakersUsed: Array.from(speakersUsedSet),
  };
}

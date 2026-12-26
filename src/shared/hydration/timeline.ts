import type {
  CaptionSegment,
  DraftScene,
  FinalIR,
  FinalScene,
  MarkType,
  ProjectMeta,
  SfxCueKind,
  TransitionType,
  VisualCue,
} from "../ir/types";
import type { ParsedNarration } from "../narration/parser";
import { weightedLength } from "../validator/rules";

export interface WordTiming {
  text: string;
  charStart: number;
  charEnd: number;
  startMs: number;
  endMs: number;
}

export interface SegmentTimingInput {
  index: number;
  text: string;
  durationMs: number;
  pauseAfterMs: number;
  wordTimings: WordTiming[];
  speakerId?: string;
  speakerName?: string;
}

export interface SceneFrameMetrics {
  leadInFrames: number;
  audioFrames: number;
  transitionDurationFrames: number;
  tailPaddingFrames: number;
  durationInFrames: number;
}

export function computeLeadInFrames(fps: number): number {
  return Math.round(0.2 * fps);
}

export function computeTransitionFrames(
  transition: TransitionType,
  isLastScene: boolean,
  fps: number,
): number {
  if (transition === "none" || isLastScene) return 0;
  return Math.round(0.5 * fps);
}

export function computeTailPaddingFrames(
  transitionDurationFrames: number,
  fps: number,
): number {
  return Math.max(
    Math.round(0.3 * fps),
    transitionDurationFrames + Math.round(0.2 * fps),
  );
}

export interface SceneTimingConstraints {
  holdAfterMs?: number;
  minDurationMs?: number;
}

export function computeSceneFrameMetrics(
  durationMs: number,
  transition: TransitionType,
  isLastScene: boolean,
  fps: number,
  timing?: SceneTimingConstraints,
): SceneFrameMetrics {
  const leadInFrames = computeLeadInFrames(fps);
  const audioFrames = Math.max(1, Math.ceil((Math.max(0, durationMs) / 1000) * fps));
  const transitionDurationFrames = computeTransitionFrames(transition, isLastScene, fps);
  const baseTailPaddingFrames = computeTailPaddingFrames(transitionDurationFrames, fps);
  const holdAfterFrames =
    timing?.holdAfterMs !== undefined && timing.holdAfterMs > 0
      ? Math.round((timing.holdAfterMs / 1000) * fps)
      : 0;
  const minTotalFrames =
    timing?.minDurationMs !== undefined && timing.minDurationMs > 0
      ? Math.ceil((timing.minDurationMs / 1000) * fps)
      : 0;
  const rawTotal = leadInFrames + audioFrames + holdAfterFrames + baseTailPaddingFrames;
  const extraMinFrames = Math.max(0, minTotalFrames - rawTotal);
  const tailPaddingFrames = baseTailPaddingFrames + holdAfterFrames + extraMinFrames;
  const durationInFrames = leadInFrames + audioFrames + tailPaddingFrames;

  return {
    leadInFrames,
    audioFrames,
    transitionDurationFrames,
    tailPaddingFrames,
    durationInFrames,
  };
}

export function lookupWordStartMs(
  segment: SegmentTimingInput,
  localCharOffset: number,
): number {
  const clampedOffset = Math.max(0, Math.min(localCharOffset, segment.text.length));
  if (clampedOffset >= segment.text.length) {
    return segment.durationMs;
  }

  const timings = segment.wordTimings;
  if (timings.length === 0) {
    return Math.round(
      (clampedOffset / Math.max(1, segment.text.length)) * segment.durationMs,
    );
  }

  for (const wt of timings) {
    if (clampedOffset < wt.charStart) {
      return wt.startMs;
    }
    if (clampedOffset >= wt.charStart && clampedOffset < wt.charEnd) {
      const spanChars = Math.max(1, wt.charEnd - wt.charStart);
      const frac = (clampedOffset - wt.charStart) / spanChars;
      return Math.round(wt.startMs + frac * (wt.endMs - wt.startMs));
    }
  }

  return segment.durationMs;
}

export function lookupRangeTimingMs(
  segment: SegmentTimingInput,
  charStart: number,
  charEnd: number,
): { startMs: number; endMs: number } {
  const startMs = lookupWordStartMs(segment, charStart);
  const endMs =
    charEnd >= segment.text.length
      ? segment.durationMs
      : lookupWordStartMs(segment, charEnd);
  return {
    startMs,
    endMs: Math.max(startMs, endMs),
  };
}

export function resolveMarkStyleForTarget(
  scene: DraftScene,
  targetId: string,
): MarkType {
  switch (scene.type) {
    case "statement":
      return scene.content.statement.emphasis?.id === targetId
        ? scene.content.statement.emphasis.mark
        : "highlight";
    case "steps":
      for (const s of scene.content.steps) {
        if (s.emphasis?.id === targetId) return s.emphasis.mark;
      }
      return "highlight";
    case "compare":
      for (const col of [scene.content.slots.left, scene.content.slots.right]) {
        for (const item of col.items) {
          if (item.emphasis?.id === targetId) return item.emphasis.mark;
        }
      }
      return "highlight";
    case "code":
      for (const hl of scene.content.highlights) {
        if (hl.id === targetId) return "highlight";
        if (hl.emphasis?.id === targetId) return hl.emphasis.mark;
      }
      for (const pt of scene.content.points ?? []) {
        if (pt.emphasis?.id === targetId) return pt.emphasis.mark;
      }
      return "highlight";
    case "metrics":
      for (const card of scene.content.cards) {
        if (card.emphasis?.id === targetId) return card.emphasis.mark;
      }
      return "highlight";
    case "media":
      for (const pt of scene.content.points) {
        if (pt.emphasis?.id === targetId) return pt.emphasis.mark;
      }
      return "highlight";
    case "chart":
      for (const item of scene.content.data) {
        if (item.emphasis?.id === targetId) return item.emphasis.mark;
      }
      for (const ins of scene.content.insights ?? []) {
        if (ins.emphasis?.id === targetId) return ins.emphasis.mark;
      }
      return "highlight";
    case "table":
      return "highlight";
    case "cards":
      for (const card of scene.content.cards) {
        if (card.emphasis?.id === targetId) return card.emphasis.mark;
      }
      return "highlight";
    case "timeline":
      for (const ms of scene.content.milestones) {
        if (ms.emphasis?.id === targetId) return ms.emphasis.mark;
      }
      return "highlight";
    case "cover":
      return "highlight";
  }
}

export function resolveMarkSfxForTarget(
  scene: DraftScene,
  targetId: string,
): SfxCueKind | undefined {
  switch (scene.type) {
    case "statement":
      return scene.content.statement.emphasis?.id === targetId
        ? scene.content.statement.emphasis.sfx
        : undefined;
    case "steps":
      for (const s of scene.content.steps) {
        if (s.emphasis?.id === targetId) return s.emphasis.sfx;
      }
      return undefined;
    case "compare":
      for (const col of [scene.content.slots.left, scene.content.slots.right]) {
        for (const item of col.items) {
          if (item.emphasis?.id === targetId) return item.emphasis.sfx;
        }
      }
      return undefined;
    case "code":
      for (const hl of scene.content.highlights) {
        if (hl.emphasis?.id === targetId) return hl.emphasis.sfx;
      }
      for (const pt of scene.content.points ?? []) {
        if (pt.emphasis?.id === targetId) return pt.emphasis.sfx;
      }
      return undefined;
    case "metrics":
      for (const card of scene.content.cards) {
        if (card.emphasis?.id === targetId) return card.emphasis.sfx;
      }
      return undefined;
    case "media":
      for (const pt of scene.content.points) {
        if (pt.emphasis?.id === targetId) return pt.emphasis.sfx;
      }
      return undefined;
    case "chart":
      for (const item of scene.content.data) {
        if (item.emphasis?.id === targetId) return item.emphasis.sfx;
      }
      for (const ev of scene.content.events ?? []) {
        if (ev.id === targetId) return ev.sfx;
      }
      for (const ins of scene.content.insights ?? []) {
        if (ins.emphasis?.id === targetId) return ins.emphasis.sfx;
      }
      return undefined;
    case "table":
      for (const hl of scene.content.highlights) {
        if (hl.id === targetId) return hl.sfx;
      }
      return undefined;
    case "cards":
      for (const card of scene.content.cards) {
        if (card.emphasis?.id === targetId) return card.emphasis.sfx;
      }
      return undefined;
    case "timeline":
      for (const ms of scene.content.milestones) {
        if (ms.emphasis?.id === targetId) return ms.emphasis.sfx;
      }
      return undefined;
    case "cover":
      return undefined;
  }
}

export function mapAnchorsToVisualCues(
  parsed: ParsedNarration,
  scene: DraftScene,
  segmentTimings: SegmentTimingInput[],
  leadInFrames: number,
  audioFrames: number,
  fps: number,
): VisualCue[] {
  const prefixMs: number[] = [];
  let accMs = parsed.leadingPauseMs;
  for (let i = 0; i < segmentTimings.length; i++) {
    prefixMs.push(accMs);
    const seg = segmentTimings[i]!;
    accMs += seg.durationMs + seg.pauseAfterMs;
  }

  const maxFrame = Math.max(0, leadInFrames + audioFrames - 1);
  const cues: VisualCue[] = [];

  for (const anchor of parsed.anchors) {
    const segTiming = segmentTimings[anchor.segmentIndex];
    const segStartMs = prefixMs[anchor.segmentIndex] ?? parsed.leadingPauseMs;
    const localMs = segTiming
      ? lookupWordStartMs(segTiming, anchor.localCharOffset)
      : 0;
    const totalMs = segStartMs + localMs;
    const rawFrame = leadInFrames + Math.round((totalMs / 1000) * fps);
    const frame = Math.max(0, Math.min(maxFrame, rawFrame));

    if (anchor.action === "mark") {
      const sfx = resolveMarkSfxForTarget(scene, anchor.targetId);
      cues.push({
        frame,
        action: "mark",
        targetId: anchor.targetId,
        style: resolveMarkStyleForTarget(scene, anchor.targetId),
        ...(sfx ? { sfx } : {}),
      });
    } else {
      cues.push({
        frame,
        action: "show",
        targetId: anchor.targetId,
      });
    }
  }

  cues.sort((a, b) => {
    if (a.frame !== b.frame) return a.frame - b.frame;
    if (a.action === b.action) return 0;
    return a.action === "show" ? -1 : 1;
  });

  return cues;
}

const CLAUSE_SPLIT_RE = /[^，。！？；：、,.!?;:]+[，。！？；：、,.!?;:]*/g;

function splitLongClause(
  text: string,
  baseStart: number,
  maxWeighted = 18,
): Array<{ text: string; charStart: number; charEnd: number }> {
  if (weightedLength(text) <= 20) {
    return [{ text, charStart: baseStart, charEnd: baseStart + text.length }];
  }

  const chunks: Array<{ text: string; charStart: number; charEnd: number }> = [];
  // Tokenize into ASCII words / spaces / single non-ASCII chars so words stay intact
  const tokens = Array.from(text.matchAll(/[A-Za-z0-9_'-]+|\s+|./gu));

  let curStartOffset = 0;
  let curText = "";

  const flushChunk = (endOffset: number) => {
    const leadingWs = curText.length - curText.trimStart().length;
    const trimmed = curText.trim();
    if (trimmed.length > 0) {
      const start = baseStart + curStartOffset + leadingWs;
      chunks.push({
        text: trimmed,
        charStart: start,
        charEnd: start + trimmed.length,
      });
    }
    curStartOffset = endOffset;
    curText = "";
  };

  for (const tok of tokens) {
    const val = tok[0];
    const idx = tok.index ?? 0;
    const candidate = curText + val;
    if (curText.trim().length > 0 && weightedLength(candidate.trim()) > maxWeighted) {
      flushChunk(idx);
    }
    if (curText.length === 0 && /^\s+$/.test(val)) {
      curStartOffset = idx + val.length;
      continue;
    }
    curText += val;
  }

  if (curText.trim().length > 0) {
    flushChunk(text.length);
  }

  return chunks;
}

export function splitCaptions(
  segmentTimings: SegmentTimingInput[],
  leadingPauseMs: number,
  leadInFrames: number,
  fps: number,
): CaptionSegment[] {
  const captions: CaptionSegment[] = [];
  let cursorMs = leadingPauseMs;
  let prevEndFrame = leadInFrames;

  for (const seg of segmentTimings) {
    const rawClauses = Array.from(seg.text.matchAll(CLAUSE_SPLIT_RE));
    const subChunks: Array<{ text: string; charStart: number; charEnd: number }> = [];

    if (rawClauses.length === 0) {
      if (seg.text.trim().length > 0) {
        subChunks.push(...splitLongClause(seg.text, 0));
      }
    } else {
      for (const m of rawClauses) {
        const raw = m[0];
        const idx = m.index ?? 0;
        const leadingWs = raw.length - raw.trimStart().length;
        const trimmed = raw.trim();
        if (trimmed.length === 0) continue;
        subChunks.push(...splitLongClause(trimmed, idx + leadingWs));
      }
    }

    for (const chunk of subChunks) {
      const { startMs, endMs } = lookupRangeTimingMs(
        seg,
        chunk.charStart,
        chunk.charEnd,
      );
      let startFrame =
        leadInFrames + Math.round(((cursorMs + startMs) / 1000) * fps);
      let endFrame =
        leadInFrames + Math.round(((cursorMs + endMs) / 1000) * fps);

      startFrame = Math.max(prevEndFrame, Math.max(0, startFrame));
      endFrame = Math.max(startFrame + 1, endFrame);

      captions.push({
        text: chunk.text,
        startFrame,
        endFrame,
        ...(seg.speakerId ? { speakerId: seg.speakerId } : {}),
        ...(seg.speakerName ? { speakerName: seg.speakerName } : {}),
      });
      prevEndFrame = endFrame;
    }

    cursorMs += seg.durationMs + seg.pauseAfterMs;
  }

  return captions;
}

export function computeDeckTimeline(
  meta: ProjectMeta,
  scenes: FinalScene[],
): FinalIR {
  const fps = meta.fps;
  const computedScenes: FinalScene[] = [];
  let currentStartFrame = 0;

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i]!;
    const isLast = i === scenes.length - 1;
    const metrics = computeSceneFrameMetrics(
      scene.audio.durationMs,
      scene.transition,
      isLast,
      fps,
      {
        holdAfterMs: scene.holdAfterMs,
        minDurationMs: scene.minDurationMs,
      },
    );

    const updated: FinalScene = {
      ...scene,
      startFrame: currentStartFrame,
      durationInFrames: metrics.durationInFrames,
      transitionDurationFrames: metrics.transitionDurationFrames,
      audio: {
        ...scene.audio,
        leadInFrames: metrics.leadInFrames,
        tailPaddingFrames: metrics.tailPaddingFrames,
      },
    };
    computedScenes.push(updated);
    currentStartFrame += metrics.durationInFrames - metrics.transitionDurationFrames;
  }

  const lastScene = computedScenes.at(-1);
  const totalDurationInFrames = lastScene
    ? lastScene.startFrame + lastScene.durationInFrames
    : 1;
  const isMock = computedScenes.some((s) => s.hydrationState === "mock");

  return {
    schemaVersion: "1.0",
    meta: {
      ...meta,
      totalDurationInFrames,
      isMock,
    },
    scenes: computedScenes,
  };
}

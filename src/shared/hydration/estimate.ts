import type { DraftIR, FinalScene } from "../ir/types";
import { parseNarration } from "../narration/parser";
import { weightedLength } from "../validator/rules";
import { resolveEffectiveSegmentVoice } from "./canonical-hash";
import { estimateSegmentTiming, mockHydrate } from "./mock-hydrator";
import { computeTailPaddingFrames } from "./timeline";

export interface SceneRhythmBlock {
  kind: "leadIn" | "speech" | "pause" | "hold" | "tail";
  label: string;
  startMs: number;
  durationMs: number;
}

export type SceneDurationBudgetStatus =
  | "ok"
  | "over-target"
  | "over-max"
  | "under-min";

export interface SceneEstimate {
  sceneId: string;
  sceneIndex: number;
  type: DraftIR["scenes"][number]["type"];
  hydrationState: "real" | "mock";
  durationMs: number;
  durationSec: number;
  durationInFrames: number;
  leadInMs: number;
  speechMs: number;
  pauseMs: number;
  holdAfterMs: number;
  tailPaddingMs: number;
  spokenChars: number;
  cleanWeightedLength: number;
  ttsSegmentCount: number;
  aiImageCount: number;
  mermaidCount: number;
  localUploadCount: number;
  targetDurationMs?: number;
  maxDurationMs?: number;
  minDurationMs?: number;
  budgetStatus: SceneDurationBudgetStatus;
  rhythmBlocks: SceneRhythmBlock[];
}

export interface DeckEstimate {
  totalDurationMs: number;
  totalDurationSec: number;
  totalDurationInFrames: number;
  targetTotalDurationSec?: number;
  overDeckBudget: boolean;
  sceneCount: number;
  cachedRealSceneCount: number;
  pendingHydrationSceneCount: number;
  totalSpokenChars: number;
  totalTtsSegments: number;
  estimatedTtsMinutes: number;
  aiImageCount: number;
  mermaidCount: number;
  localUploadCount: number;
  scenes: SceneEstimate[];
}

export function estimateDeckMetrics(
  draftIR: DraftIR,
  cachedRealScenes?: Record<string, FinalScene>,
): DeckEstimate {
  const finalIR = mockHydrate(draftIR, cachedRealScenes);
  const fps = Math.max(1, draftIR.meta.fps || 30);
  const speechRate = draftIR.meta.speechRate ?? 1.0;

  let totalSpokenChars = 0;
  let totalTtsSegments = 0;
  let aiImageCount = 0;
  let mermaidCount = 0;
  let localUploadCount = 0;
  let cachedRealSceneCount = 0;

  const scenes: SceneEstimate[] = draftIR.scenes.map((draftScene, idx) => {
    const finalScene = finalIR.scenes[idx]!;
    const isReal = finalScene.hydrationState === "real";
    if (isReal) cachedRealSceneCount += 1;

    const parsed = parseNarration(draftScene.narration);
    const cleanText = parsed.cleanText;
    const spokenChars = cleanText.replace(/\s+/g, "").length;
    const cleanWeightedLength = weightedLength(cleanText);
    const ttsSegmentCount = parsed.segments.length;

    const sceneAiImages =
      draftScene.assets?.filter((a) => a.kind === "ai-image").length ?? 0;
    const sceneMermaids =
      draftScene.assets?.filter((a) => a.kind === "mermaid").length ?? 0;
    const sceneLocalUploads =
      draftScene.assets?.filter((a) => a.kind === "local-upload").length ?? 0;

    totalSpokenChars += spokenChars;
    totalTtsSegments += ttsSegmentCount;
    aiImageCount += sceneAiImages;
    mermaidCount += sceneMermaids;
    localUploadCount += sceneLocalUploads;

    const leadInMs = Math.round((finalScene.audio.leadInFrames / fps) * 1000);
    const totalSceneMs = Math.round((finalScene.durationInFrames / fps) * 1000);
    const baseTailFrames = computeTailPaddingFrames(
      finalScene.transitionDurationFrames,
      fps,
    );
    const baseTailMs = Math.round((baseTailFrames / fps) * 1000);

    // Build visual rhythm blocks (leadIn -> leadingPause -> [speech, pause]... -> hold -> tail)
    const rhythmBlocks: SceneRhythmBlock[] = [];
    let cursorMs = 0;

    if (leadInMs > 0) {
      rhythmBlocks.push({
        kind: "leadIn",
        label: `入场 ${leadInMs}ms`,
        startMs: cursorMs,
        durationMs: leadInMs,
      });
      cursorMs += leadInMs;
    }

    if (parsed.leadingPauseMs > 0) {
      rhythmBlocks.push({
        kind: "pause",
        label: `前停顿 ${parsed.leadingPauseMs}ms`,
        startMs: cursorMs,
        durationMs: parsed.leadingPauseMs,
      });
      cursorMs += parsed.leadingPauseMs;
    }

    const segTimings = parsed.segments.map((seg) =>
      estimateSegmentTiming(
        seg.text,
        seg.index,
        seg.pauseAfterMs,
        resolveEffectiveSegmentVoice(draftIR.meta, draftScene, seg.speakerId)
          .speechRate,
      ),
    );
    const rawSpeechSum = segTimings.reduce((acc, s) => acc + s.durationMs, 0);
    const rawPauseSum = parsed.totalPauseMs;
    const actualAudioMs = Math.max(0, finalScene.audio.durationMs);
    const actualSpeechTotal = Math.max(0, actualAudioMs - rawPauseSum);
    const speechScale =
      rawSpeechSum > 0 ? actualSpeechTotal / rawSpeechSum : 1;

    let speechMs = 0;
    let pauseMs = parsed.leadingPauseMs;

    for (const seg of segTimings) {
      const scaledSegMs = Math.max(100, Math.round(seg.durationMs * speechScale));
      rhythmBlocks.push({
        kind: "speech",
        label: `语段 #${seg.index + 1} (${(scaledSegMs / 1000).toFixed(1)}s)`,
        startMs: cursorMs,
        durationMs: scaledSegMs,
      });
      cursorMs += scaledSegMs;
      speechMs += scaledSegMs;

      if (seg.pauseAfterMs > 0) {
        rhythmBlocks.push({
          kind: "pause",
          label: `[pause:${seg.pauseAfterMs}ms]`,
          startMs: cursorMs,
          durationMs: seg.pauseAfterMs,
        });
        cursorMs += seg.pauseAfterMs;
        pauseMs += seg.pauseAfterMs;
      }
    }

    const tailTotalMs = Math.max(
      0,
      Math.round((finalScene.audio.tailPaddingFrames / fps) * 1000),
    );
    const holdAfterMs = Math.max(0, tailTotalMs - baseTailMs);
    if (holdAfterMs > 0) {
      rhythmBlocks.push({
        kind: "hold",
        label: `画面停留 ${(holdAfterMs / 1000).toFixed(1)}s`,
        startMs: cursorMs,
        durationMs: holdAfterMs,
      });
      cursorMs += holdAfterMs;
    }

    if (baseTailMs > 0) {
      rhythmBlocks.push({
        kind: "tail",
        label: `转场缓冲 ${baseTailMs}ms`,
        startMs: cursorMs,
        durationMs: baseTailMs,
      });
      cursorMs += baseTailMs;
    }

    let budgetStatus: SceneDurationBudgetStatus = "ok";
    if (
      draftScene.maxDurationMs !== undefined &&
      totalSceneMs > draftScene.maxDurationMs
    ) {
      budgetStatus = "over-max";
    } else if (
      draftScene.targetDurationMs !== undefined &&
      totalSceneMs > Math.round(draftScene.targetDurationMs * 1.2)
    ) {
      budgetStatus = "over-target";
    } else if (
      draftScene.minDurationMs !== undefined &&
      totalSceneMs < draftScene.minDurationMs
    ) {
      budgetStatus = "under-min";
    }

    return {
      sceneId: draftScene.id,
      sceneIndex: idx,
      type: draftScene.type,
      hydrationState: finalScene.hydrationState,
      durationMs: totalSceneMs,
      durationSec: Math.round((totalSceneMs / 1000) * 10) / 10,
      durationInFrames: finalScene.durationInFrames,
      leadInMs,
      speechMs,
      pauseMs,
      holdAfterMs,
      tailPaddingMs: baseTailMs,
      spokenChars,
      cleanWeightedLength,
      ttsSegmentCount,
      aiImageCount: sceneAiImages,
      mermaidCount: sceneMermaids,
      localUploadCount: sceneLocalUploads,
      targetDurationMs: draftScene.targetDurationMs,
      maxDurationMs: draftScene.maxDurationMs,
      minDurationMs: draftScene.minDurationMs,
      budgetStatus,
      rhythmBlocks,
    };
  });

  const totalDurationInFrames = finalIR.meta.totalDurationInFrames;
  const totalDurationMs = Math.round((totalDurationInFrames / fps) * 1000);
  const totalDurationSec = Math.round((totalDurationMs / 1000) * 10) / 10;
  const targetTotalDurationSec = draftIR.meta.targetTotalDurationSec;
  const overDeckBudget =
    targetTotalDurationSec !== undefined &&
    totalDurationSec > targetTotalDurationSec * 1.1;

  return {
    totalDurationMs,
    totalDurationSec,
    totalDurationInFrames,
    targetTotalDurationSec,
    overDeckBudget,
    sceneCount: draftIR.scenes.length,
    cachedRealSceneCount,
    pendingHydrationSceneCount: draftIR.scenes.length - cachedRealSceneCount,
    totalSpokenChars,
    totalTtsSegments,
    estimatedTtsMinutes: Math.round((totalDurationSec / 60) * 100) / 100,
    aiImageCount,
    mermaidCount,
    localUploadCount,
    scenes,
  };
}

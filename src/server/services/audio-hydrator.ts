import path from "node:path";
import {
  computeAudioHash,
  computeSegmentHash,
  resolveEffectiveSegmentVoice,
} from "../../shared/hydration/canonical-hash";
import {
  computeSceneFrameMetrics,
  mapAnchorsToVisualCues,
  splitCaptions,
  type SegmentTimingInput,
} from "../../shared/hydration/timeline";
import type {
  AlignmentSource,
  DraftScene,
  FinalSceneAudio,
  ProjectMeta,
  VisualCue,
} from "../../shared/ir/types";
import { parseNarration } from "../../shared/narration/parser";
import type { StorageAdapter } from "../adapters/storage";
import type { AppConfig } from "../config";
import type { CacheRepository } from "../db/repositories";
import {
  resolveWordTimingsWithFallback,
  type ForcedAligner,
} from "../providers/aligner";
import {
  toTimelineWordTimings,
  type TTSWordTiming,
} from "../providers/alignment-utils";
import { synthesizeWithRetry, type TTSProvider } from "../providers/tts";
import {
  computePcm16DurationMs,
  concatPcmWithPauses,
  createSilencePcm16,
  decodeWavToPcm16,
  encodePcm16ToWav,
  normalizePcm16Rms,
  resamplePcm16Mono,
} from "../utils/wav";
import type { WorkspaceService } from "./workspace-service";

export interface AudioHydrationDeps {
  config: AppConfig;
  workspace: WorkspaceService;
  storage: StorageAdapter;
  cacheRepo: CacheRepository;
  ttsProvider: TTSProvider;
  aligner: ForcedAligner | null;
}

export interface AudioHydrationResult {
  audio: FinalSceneAudio;
  cues: VisualCue[];
  cacheHit: boolean;
}

interface CachedSceneAudioMeta {
  kind: "scene";
  alignmentSource: AlignmentSource;
  segments: SegmentTimingInput[];
}

export async function hydrateSceneAudio(
  deps: AudioHydrationDeps,
  input: {
    projectSlug: string;
    meta: ProjectMeta;
    scene: DraftScene;
    isLastScene: boolean;
  },
): Promise<AudioHydrationResult> {
  const { config, workspace, storage, cacheRepo, ttsProvider, aligner } = deps;
  const { projectSlug, meta, scene, isLastScene } = input;
  const parsed = parseNarration(scene.narration);
  const effectiveVoice = resolveEffectiveSegmentVoice(meta, scene, undefined);
  const isMultiSpeaker = parsed.speakersUsed.length >= 2;

  const hashCfg = {
    ttsProvider: config.ttsProvider,
    ttsModelId: config.ttsModelId,
  };
  const audioHash = await computeAudioHash(meta, scene.narration, hashCfg, scene);
  const hashHex = audioHash.replace(/^sha256:/, "");
  const shortHex = hashHex.slice(0, 16);

  const cacheRelPath = `.ppt2vid/cache/tts/${hashHex}.wav`;
  const cacheAbsPath = path.join(workspace.workspaceDir, cacheRelPath);
  const projectAudioAbsPath = path.join(
    workspace.getProjectSubPaths(projectSlug).audioDir,
    `${scene.id}_${shortHex}.wav`,
  );
  const projectAudioRelPath =
    workspace.toWorkspaceRelativePath(projectAudioAbsPath);

  // 1. Check scene-level audioHash cache
  const existingSceneCache = cacheRepo.getTtsCache(audioHash);
  if (existingSceneCache && (await Bun.file(cacheAbsPath).exists())) {
    cacheRepo.touchTtsCache(audioHash);
    await workspace.materializeFile(cacheAbsPath, projectAudioAbsPath);

    let cachedSegments: SegmentTimingInput[] = [];
    let alignmentSource: AlignmentSource =
      existingSceneCache.alignment_source as AlignmentSource;

    try {
      const metaJson = JSON.parse(
        existingSceneCache.word_timings_json,
      ) as CachedSceneAudioMeta | SegmentTimingInput[];
      if (Array.isArray(metaJson)) {
        cachedSegments = metaJson;
      } else if (metaJson && Array.isArray(metaJson.segments)) {
        cachedSegments = metaJson.segments;
        alignmentSource = metaJson.alignmentSource;
      }
    } catch {
      cachedSegments = [];
    }

    const durationMs = existingSceneCache.duration_ms;
    const metrics = computeSceneFrameMetrics(
      durationMs,
      scene.transition,
      isLastScene,
      meta.fps,
      {
        holdAfterMs: scene.holdAfterMs,
        minDurationMs: scene.minDurationMs,
      },
    );

    const cues = mapAnchorsToVisualCues(
      parsed,
      scene,
      cachedSegments,
      metrics.leadInFrames,
      metrics.audioFrames,
      meta.fps,
    );
    const captions = splitCaptions(
      cachedSegments,
      parsed.leadingPauseMs,
      metrics.leadInFrames,
      meta.fps,
    );

    return {
      audio: {
        audioHash,
        url: storage.getPublicOrProxyUrl(projectAudioRelPath),
        durationMs,
        leadInFrames: metrics.leadInFrames,
        tailPaddingFrames: metrics.tailPaddingFrames,
        alignmentSource,
        captions,
      },
      cues,
      cacheHit: true,
    };
  }

  // 2. Synthesize segments (checking segmentHash cache when session_id is off)
  const speakerSessionIds = new Map<string, string>();
  const getSessionId = (speakerId?: string): string | undefined => {
    if (!config.ttsUseSessionId) return undefined;
    const key = speakerId ?? "__default__";
    let sid = speakerSessionIds.get(key);
    if (!sid) {
      sid = `${scene.id}_${key}_${crypto.randomUUID().slice(0, 8)}`;
      speakerSessionIds.set(key, sid);
    }
    return sid;
  };

  const pcmSegments: Array<{ pcmBytes: Uint8Array; pauseAfterMs: number }> = [];
  const segmentTimings: SegmentTimingInput[] = [];
  let targetSampleRate: number | null = null;
  let sampleRate = 48000;
  let overallAlignmentSource: AlignmentSource = "tts-native";

  for (const seg of parsed.segments) {
    const segVoice = resolveEffectiveSegmentVoice(meta, scene, seg.speakerId);
    const segOverrides = { ...scene, speakerId: seg.speakerId };
    let segPcmBytes: Uint8Array | null = null;
    let segSampleRate = 48000;
    let segDurationMs = 0;
    let segWordTimings: TTSWordTiming[] = [];
    let segAlignmentSource: AlignmentSource = "tts-native";

    if (!config.ttsUseSessionId) {
      const segHash = await computeSegmentHash(meta, seg.text, hashCfg, segOverrides);
      const segHex = segHash.replace(/^sha256:/, "");
      const segCacheAbs = path.join(workspace.ttsCacheDir, `${segHex}.wav`);
      const cachedSeg = cacheRepo.getTtsCache(segHash);
      if (cachedSeg && (await Bun.file(segCacheAbs).exists())) {
        cacheRepo.touchTtsCache(segHash);
        const wavBytes = new Uint8Array(
          await Bun.file(segCacheAbs).arrayBuffer(),
        );
        const decoded = decodeWavToPcm16(wavBytes);
        segPcmBytes = decoded.pcmBytes;
        segSampleRate = decoded.sampleRate;
        segDurationMs = cachedSeg.duration_ms;
        segWordTimings = JSON.parse(
          cachedSeg.word_timings_json,
        ) as TTSWordTiming[];
        segAlignmentSource = cachedSeg.alignment_source as AlignmentSource;
      }
    }

    if (!segPcmBytes) {
      const ttsRes = await synthesizeWithRetry(ttsProvider, {
        text: seg.text,
        voice: segVoice.voice,
        speechRate: segVoice.speechRate,
        language: meta.language,
        instructions:
          segVoice.voiceInstructions.length > 0
            ? segVoice.voiceInstructions
            : undefined,
        pronunciationDict: meta.pronunciationDict,
        sessionId: getSessionId(seg.speakerId),
      });

      const resolved = await resolveWordTimingsWithFallback({
        ttsResult: ttsRes,
        text: seg.text,
        aligner,
      });

      if (ttsRes.format === "wav") {
        const decoded = decodeWavToPcm16(ttsRes.audioBytes);
        segPcmBytes = decoded.pcmBytes;
        segSampleRate = decoded.sampleRate;
      } else {
        segPcmBytes = ttsRes.audioBytes;
        segSampleRate = ttsRes.sampleRate;
      }

      segDurationMs = computePcm16DurationMs(
        segPcmBytes.byteLength,
        segSampleRate,
        1,
      );
      segWordTimings = resolved.wordTimings;
      segAlignmentSource = resolved.alignmentSource;

      if (!config.ttsUseSessionId) {
        const segHash = await computeSegmentHash(meta, seg.text, hashCfg, segOverrides);
        const segHex = segHash.replace(/^sha256:/, "");
        const segCacheRel = `.ppt2vid/cache/tts/${segHex}.wav`;
        const segCacheAbs = path.join(workspace.workspaceDir, segCacheRel);
        const segWav = encodePcm16ToWav(segPcmBytes, segSampleRate, 1);
        await workspace.atomicWriteBytes(segCacheAbs, segWav);
        const now = Date.now();
        cacheRepo.putTtsCache({
          segment_hash: segHash,
          provider: ttsProvider.name,
          voice: segVoice.voice,
          text: seg.text,
          file_path: segCacheRel,
          duration_ms: segDurationMs,
          word_timings_json: JSON.stringify(segWordTimings),
          alignment_source: segAlignmentSource,
          size_bytes: segWav.byteLength,
          last_accessed_at: now,
          created_at: now,
        });
      }
    }

    if (targetSampleRate === null) {
      targetSampleRate = segSampleRate;
      sampleRate = segSampleRate;
    } else if (segSampleRate !== targetSampleRate) {
      segPcmBytes = resamplePcm16Mono(segPcmBytes, segSampleRate, targetSampleRate);
    }

    if (isMultiSpeaker) {
      segPcmBytes = normalizePcm16Rms(segPcmBytes);
    }

    if (segAlignmentSource === "weighted-interpolation") {
      overallAlignmentSource = "weighted-interpolation";
    } else if (
      segAlignmentSource === "forced-aligner" &&
      overallAlignmentSource === "tts-native"
    ) {
      overallAlignmentSource = "forced-aligner";
    }

    pcmSegments.push({
      pcmBytes: segPcmBytes,
      pauseAfterMs: seg.pauseAfterMs,
    });
    segmentTimings.push({
      index: seg.index,
      text: seg.text,
      durationMs: segDurationMs,
      pauseAfterMs: seg.pauseAfterMs,
      wordTimings: toTimelineWordTimings(segWordTimings),
      ...(seg.speakerId
        ? {
            speakerId: seg.speakerId,
            speakerName: meta.voices?.[seg.speakerId]?.name ?? seg.speakerId,
          }
        : {}),
    });
  }

  // 3. Stitch PCM + pauses and write WAV to global cache + hardlink to project
  const { pcmBytes: stitchedPcm, durationMs: rawDurationMs } = concatPcmWithPauses({
    leadingPauseMs: parsed.leadingPauseMs,
    segments: pcmSegments,
    sampleRate,
    channels: 1,
  });

  const durationMs = Math.max(400, rawDurationMs);
  const mergedPcm =
    stitchedPcm.byteLength > 0
      ? stitchedPcm
      : createSilencePcm16(durationMs, sampleRate, 1);
  const wavBytes = encodePcm16ToWav(mergedPcm, sampleRate, 1);
  await workspace.atomicWriteBytes(cacheAbsPath, wavBytes);

  const now = Date.now();
  const cachedMeta: CachedSceneAudioMeta = {
    kind: "scene",
    alignmentSource: overallAlignmentSource,
    segments: segmentTimings,
  };

  cacheRepo.putTtsCache({
    segment_hash: audioHash,
    provider: ttsProvider.name,
    voice: effectiveVoice.voice,
    text: parsed.cleanText,
    file_path: cacheRelPath,
    duration_ms: durationMs,
    word_timings_json: JSON.stringify(cachedMeta),
    alignment_source: overallAlignmentSource,
    size_bytes: wavBytes.byteLength,
    last_accessed_at: now,
    created_at: now,
  });

  await workspace.materializeFile(cacheAbsPath, projectAudioAbsPath);

  const metrics = computeSceneFrameMetrics(
    durationMs,
    scene.transition,
    isLastScene,
    meta.fps,
    {
      holdAfterMs: scene.holdAfterMs,
      minDurationMs: scene.minDurationMs,
    },
  );

  const cues = mapAnchorsToVisualCues(
    parsed,
    scene,
    segmentTimings,
    metrics.leadInFrames,
    metrics.audioFrames,
    meta.fps,
  );
  const captions = splitCaptions(
    segmentTimings,
    parsed.leadingPauseMs,
    metrics.leadInFrames,
    meta.fps,
  );

  return {
    audio: {
      audioHash,
      url: storage.getPublicOrProxyUrl(projectAudioRelPath),
      durationMs,
      leadInFrames: metrics.leadInFrames,
      tailPaddingFrames: metrics.tailPaddingFrames,
      alignmentSource: overallAlignmentSource,
      captions,
    },
    cues,
    cacheHit: false,
  };
}

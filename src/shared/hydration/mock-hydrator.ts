import { normalizeRelativeAssetPath } from "../ir/asset-path";
import type {
  DraftIR,
  DraftScene,
  FinalIR,
  FinalScene,
  ResolvedAsset,
} from "../ir/types";
import { parseNarration } from "../narration/parser";
import {
  computeAssetHashSync,
  computeAudioHashSync,
  computeSceneContentHashSync,
  resolveEffectiveSegmentVoice,
} from "./canonical-hash";
import {
  computeDeckTimeline,
  computeSceneFrameMetrics,
  mapAnchorsToVisualCues,
  splitCaptions,
  type SegmentTimingInput,
  type WordTiming,
} from "./timeline";

const PAUSE_PUNCT_RE = /^[，。！？；：、,.!?;:]$/;
const NON_PAUSE_PUNCT_RE = /^[\p{P}\p{S}]$/u;

export function estimateSegmentTiming(
  text: string,
  index: number,
  pauseAfterMs: number,
  speechRate: number,
): SegmentTimingInput {
  const rate = Math.max(0.5, speechRate);
  const cjkCharDurationMs = 1000 / (5.0 * rate);
  const englishWordDurationMs = 1000 / (3.0 * rate);
  const pausePunctDurationMs = 90 / rate;

  const tokens = Array.from(text.matchAll(/[A-Za-z0-9_'-]+|\s+|./gu));
  const weights: Array<{
    text: string;
    charStart: number;
    charEnd: number;
    weightMs: number;
  }> = [];

  for (const m of tokens) {
    const val = m[0];
    const start = m.index ?? 0;
    const end = start + val.length;
    if (/^\s+$/.test(val)) continue;
    const isAsciiWord = /^[A-Za-z0-9_'-]+$/.test(val);
    let weightMs: number;
    if (isAsciiWord) {
      weightMs = englishWordDurationMs;
    } else if (PAUSE_PUNCT_RE.test(val)) {
      weightMs = pausePunctDurationMs;
    } else if (NON_PAUSE_PUNCT_RE.test(val)) {
      continue;
    } else {
      weightMs = cjkCharDurationMs;
    }
    weights.push({ text: val, charStart: start, charEnd: end, weightMs });
  }

  const rawTotalMs = weights.reduce((acc, w) => acc + w.weightMs, 0);
  const durationMs = Math.max(400, Math.round(rawTotalMs));
  const scale = rawTotalMs > 0 ? durationMs / rawTotalMs : 1;

  const wordTimings: WordTiming[] = [];
  let cursorMs = 0;
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i]!;
    const startMs = Math.round(cursorMs);
    cursorMs += w.weightMs * scale;
    const endMs = i === weights.length - 1 ? durationMs : Math.max(startMs + 1, Math.round(cursorMs));
    wordTimings.push({
      text: w.text,
      charStart: w.charStart,
      charEnd: w.charEnd,
      startMs,
      endMs,
    });
  }

  return {
    index,
    text,
    durationMs,
    pauseAfterMs,
    wordTimings,
  };
}

export type ResolvedLocalAssetInfo = Omit<
  ResolvedAsset,
  "id" | "kind" | "assetHash"
>;

export interface LocalPreviewResolutionMap {
  /** Keyed by `upload:<uploadId>` or `path:<normalizedRelativePath>` */
  assets: Record<string, ResolvedLocalAssetInfo>;
  /** Keyed by `upload:<logoUploadId>` or `path:<normalizedLogoPath>` */
  brandKitLogos?: Record<string, string>;
}

export function getLocalAssetLocatorKey(locator: {
  uploadId?: string;
  path?: string;
}): string | null {
  if (locator.uploadId) return `upload:${locator.uploadId}`;
  if (locator.path) {
    const normalized = normalizeRelativeAssetPath(locator.path);
    return normalized ? `path:${normalized}` : null;
  }
  return null;
}

function mockHydrateScene(
  draftIR: DraftIR,
  scene: DraftScene,
  isLastScene: boolean,
  contentHash: string,
  localPreviewMap?: LocalPreviewResolutionMap,
): FinalScene {
  const { meta } = draftIR;
  const parsed = parseNarration(scene.narration);

  const segmentTimings = parsed.segments.map((seg) => {
    const segVoice = resolveEffectiveSegmentVoice(meta, scene, seg.speakerId);
    const est = estimateSegmentTiming(
      seg.text,
      seg.index,
      seg.pauseAfterMs,
      segVoice.speechRate,
    );
    if (seg.speakerId) {
      return {
        ...est,
        speakerId: seg.speakerId,
        speakerName: meta.voices?.[seg.speakerId]?.name ?? seg.speakerId,
      };
    }
    return est;
  });

  const speechDurationMs = segmentTimings.reduce(
    (sum, s) => sum + s.durationMs + s.pauseAfterMs,
    0,
  );
  const durationMs = Math.max(400, parsed.leadingPauseMs + speechDurationMs);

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

  const resolvedAssets: Record<string, ResolvedAsset> = {};
  for (const asset of scene.assets ?? []) {
    const assetHash = computeAssetHashSync(meta, asset);
    const locatorKey =
      asset.kind === "local-upload" ? getLocalAssetLocatorKey(asset) : null;
    const localResolved = locatorKey
      ? localPreviewMap?.assets[locatorKey]
      : undefined;

    if (localResolved) {
      resolvedAssets[asset.id] = {
        id: asset.id,
        kind: asset.kind,
        assetHash,
        ...localResolved,
      };
    } else {
      resolvedAssets[asset.id] = {
        id: asset.id,
        kind: asset.kind,
        assetHash,
        status: "mock",
        url: null,
        ...(asset.mediaType ? { mediaType: asset.mediaType } : {}),
      };
    }
  }

  return {
    ...scene,
    hydrationState: "mock",
    contentHash,
    startFrame: 0,
    durationInFrames: metrics.durationInFrames,
    transitionDurationFrames: metrics.transitionDurationFrames,
    resolvedAssets,
    audio: {
      audioHash: computeAudioHashSync(meta, scene.narration, undefined, scene),
      url: null,
      durationMs,
      leadInFrames: metrics.leadInFrames,
      tailPaddingFrames: metrics.tailPaddingFrames,
      alignmentSource: "mock",
      captions,
    },
    cues,
  };
}

export function mockHydrate(
  draftIR: DraftIR,
  cachedRealScenes?: Record<string, FinalScene>,
  localPreviewMap?: LocalPreviewResolutionMap,
): FinalIR {
  const { meta, scenes } = draftIR;
  let effectiveMeta = meta;
  if (meta.brandKit && !meta.brandKit.logoUrl) {
    const logoKey = getLocalAssetLocatorKey({
      uploadId: meta.brandKit.logoUploadId,
      path: meta.brandKit.logoPath,
    });
    const resolvedLogoUrl = logoKey
      ? localPreviewMap?.brandKitLogos?.[logoKey]
      : undefined;
    if (resolvedLogoUrl) {
      effectiveMeta = {
        ...meta,
        brandKit: {
          ...meta.brandKit,
          logoUrl: resolvedLogoUrl,
        },
      };
    }
  }

  const hydratedScenes: FinalScene[] = scenes.map((scene, index) => {
    const contentHash = computeSceneContentHashSync(meta, scene);
    const cached = cachedRealScenes?.[scene.id];
    if (
      cached &&
      cached.hydrationState === "real" &&
      cached.contentHash === contentHash
    ) {
      return cached;
    }
    return mockHydrateScene(
      draftIR,
      scene,
      index === scenes.length - 1,
      contentHash,
      localPreviewMap,
    );
  });

  return computeDeckTimeline(effectiveMeta, hydratedScenes);
}

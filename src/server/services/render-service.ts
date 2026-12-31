import { mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import {
  makeCancelSignal,
  openBrowser,
  renderMedia,
  renderStill,
  selectComposition,
  type HeadlessBrowser,
} from "@remotion/renderer";
import type { ThumbnailCompositionProps } from "../../remotion/ThumbnailComposition";
import {
  THUMBNAIL_DIMENSIONS,
  type ThumbnailConfig,
} from "../../shared/ir/publish";
import {
  collectAllSceneShowAndMarkIds,
  type SceneBeat,
  type SceneBeatPlan,
} from "../../shared/export/beat-planner";
import type { BrandKitConfig, DraftScene, FinalIR, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import type { AppConfig } from "../config";
import { probeImageDimensions } from "../utils/image-probe";
import { serveSafeMediaRequest } from "../routes/static-media";
import { NonRetryableError } from "../utils/errors";
import { logger } from "../utils/logger";
import { resolvePackagePath } from "../utils/package-root";
import { postProcessVideo } from "./ffmpeg-post";
import {
  collectDegradedAssets,
  formatDegradedAssetError,
} from "./scene-hydrator";
import {
  sanitizeOutputProjectName,
  type WorkspaceService,
} from "./workspace-service";

async function collectDirFingerprints(
  rootDir: string,
  basePrefix: string,
  out: string[],
): Promise<void> {
  const entries = await readdir(rootDir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  for (const entry of entries) {
    const abs = path.join(rootDir, entry.name);
    const rel = `${basePrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      await collectDirFingerprints(abs, rel, out);
    } else if (entry.isFile()) {
      const st = await stat(abs);
      out.push(`${rel}:${st.size}:${Math.round(st.mtimeMs)}`);
    }
  }
}

export async function computeRemotionSourceFingerprint(
  remotionDir = resolvePackagePath("src", "remotion"),
  sharedDir = resolvePackagePath("src", "shared"),
): Promise<string> {
  const lines: string[] = [];
  await collectDirFingerprints(remotionDir, "src/remotion", lines);
  await collectDirFingerprints(sharedDir, "src/shared", lines);
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(lines.join("\n"));
  return hasher.digest("hex");
}

function toLoopbackAbsoluteUrl(
  url: string | null | undefined,
  baseUrl: string,
): string | null {
  if (!url) return null;
  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("data:")
  ) {
    return url;
  }
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  if (url.startsWith("/")) return `${normalizedBase}${url}`;
  return `${normalizedBase}/${url}`;
}

export function rewriteMediaUrlsForRender(
  finalIR: FinalIR,
  baseUrl: string,
): FinalIR {
  const toAbsolute = (url: string | null) =>
    toLoopbackAbsoluteUrl(url, baseUrl);

  const nextBrandKit = finalIR.meta.brandKit
    ? {
        ...finalIR.meta.brandKit,
        ...(finalIR.meta.brandKit.logoUrl
          ? {
              logoUrl:
                toAbsolute(finalIR.meta.brandKit.logoUrl) ?? undefined,
            }
          : {}),
      }
    : undefined;

  return {
    ...finalIR,
    meta: {
      ...finalIR.meta,
      ...(nextBrandKit ? { brandKit: nextBrandKit } : {}),
    },
    scenes: finalIR.scenes.map((scene) => {
      const nextAssets = Object.fromEntries(
        Object.entries(scene.resolvedAssets).map(([k, asset]) => [
          k,
          { ...asset, url: toAbsolute(asset.url) },
        ]),
      );
      return {
        ...scene,
        resolvedAssets: nextAssets,
        audio: {
          ...scene.audio,
          url: toAbsolute(scene.audio.url),
        },
      };
    }),
  };
}

export interface LayoutOverflowFinding {
  kind: "text-clipped" | "horizontal-overflow" | "vertical-overflow";
  textSnippet: string;
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface SceneLayoutIssue extends LayoutOverflowFinding {
  sceneId: string;
  sceneIndex: number;
}

const OVERFLOW_LOG_PREFIX = "__PPT2VID_OVERFLOW__:";

function parseOverflowLogLine(text: string): LayoutOverflowFinding[] | null {
  const idx = text.indexOf(OVERFLOW_LOG_PREFIX);
  if (idx < 0) return null;
  try {
    const parsed = JSON.parse(text.slice(idx + OVERFLOW_LOG_PREFIX.length)) as unknown;
    return Array.isArray(parsed) ? (parsed as LayoutOverflowFinding[]) : null;
  } catch {
    return null;
  }
}

export type PreviewFrameMode =
  | "start"
  | "mid"
  | "end"
  | `afterReveal:${number}`
  | `pct:${number}`
  | `progress:${number}`;

export class PreviewArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreviewArgumentError";
  }
}

export function parsePreviewFrameMode(
  raw: string | null | undefined,
): PreviewFrameMode {
  if (raw === undefined || raw === null || raw.trim() === "") {
    return "end";
  }
  const trimmed = raw.trim();
  if (trimmed === "start" || trimmed === "mid" || trimmed === "end") {
    return trimmed;
  }
  const revealMatch = /^afterReveal:(\d+)$/.exec(trimmed);
  if (revealMatch) {
    const idx = Number.parseInt(revealMatch[1]!, 10);
    if (Number.isSafeInteger(idx) && idx >= 0) {
      return `afterReveal:${idx}`;
    }
  }
  const pctMatch = /^pct:(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (pctMatch) {
    const pct = Number(pctMatch[1]!);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
      return `pct:${pct}`;
    }
  }
  const progressMatch = /^progress:(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (progressMatch) {
    const prog = Number(progressMatch[1]!);
    if (Number.isFinite(prog) && prog >= 0 && prog <= 1) {
      return `progress:${prog}`;
    }
  }
  throw new PreviewArgumentError(
    `Invalid frameMode "${raw}". Expected "start", "mid", "end", "afterReveal:<0-based-index>", "pct:<0..100>", or "progress:<0..1>"`,
  );
}

export function resolvePreviewLocalFrame(
  scene: FinalIR["scenes"][number],
  frameMode: PreviewFrameMode = "end",
  explicitFrame?: number,
  fps = 30,
): number {
  const maxLocalFrame = Math.max(0, scene.durationInFrames - 1);
  if (explicitFrame !== undefined && Number.isFinite(explicitFrame)) {
    return Math.max(0, Math.min(maxLocalFrame, Math.floor(explicitFrame)));
  }
  if (frameMode === "start") {
    return 0;
  }
  if (frameMode === "mid") {
    return Math.min(
      maxLocalFrame,
      Math.max(
        scene.audio.leadInFrames + 5,
        Math.floor(scene.durationInFrames * 0.55),
      ),
    );
  }
  if (frameMode.startsWith("afterReveal:")) {
    const k = Number.parseInt(frameMode.slice("afterReveal:".length), 10);
    if (!Number.isInteger(k) || k < 0 || k >= scene.cues.length) {
      throw new PreviewArgumentError(
        `Scene "${scene.id}" has ${scene.cues.length} cue(s); frameMode "${frameMode}" is out of range`,
      );
    }
    const cue = scene.cues[k]!;
    const nextLaterCue = scene.cues.find(
      (c, idx) => idx > k && c.frame > cue.frame,
    );
    const settleFrames = Math.max(1, Math.round(0.4 * Math.max(1, fps)));
    const activeEnd = Math.max(
      0,
      Math.min(
        maxLocalFrame,
        scene.durationInFrames - scene.audio.tailPaddingFrames - 1,
      ),
    );
    const upperBound = nextLaterCue
      ? Math.max(cue.frame, Math.min(maxLocalFrame, nextLaterCue.frame - 1))
      : Math.max(cue.frame, activeEnd);
    return Math.max(0, Math.min(upperBound, cue.frame + settleFrames));
  }
  if (frameMode.startsWith("pct:") || frameMode.startsWith("progress:")) {
    const rawVal = frameMode.startsWith("pct:")
      ? Number(frameMode.slice("pct:".length)) / 100
      : Number(frameMode.slice("progress:".length));
    const ratio = Math.max(0, Math.min(1, Number.isFinite(rawVal) ? rawVal : 1));
    const activeStart = Math.min(maxLocalFrame, scene.audio.leadInFrames);
    const activeEnd = Math.max(
      activeStart,
      Math.min(
        maxLocalFrame,
        scene.durationInFrames - scene.audio.tailPaddingFrames - 1,
      ),
    );
    return Math.round(activeStart + ratio * (activeEnd - activeStart));
  }
  // "end": right before tail padding / outgoing transition so all cues and charts are complete
  return Math.max(
    0,
    Math.min(
      maxLocalFrame,
      scene.durationInFrames - scene.audio.tailPaddingFrames - 1,
    ),
  );
}

export type PreviewClipScope =
  | "scene"
  | "transition"
  | "transition:in"
  | "transition:out"
  | `cue:${number}`;

export type PreviewClipFormat = "mp4" | "gif" | "filmstrip";

export function parsePreviewClipScope(
  raw: string | null | undefined,
): PreviewClipScope {
  if (raw === undefined || raw === null || raw.trim() === "") {
    return "scene";
  }
  const trimmed = raw.trim();
  if (
    trimmed === "scene" ||
    trimmed === "transition" ||
    trimmed === "transition:in" ||
    trimmed === "transition:out"
  ) {
    return trimmed;
  }
  const cueMatch = /^cue:(\d+)$/.exec(trimmed);
  if (cueMatch) {
    const idx = Number.parseInt(cueMatch[1]!, 10);
    if (Number.isSafeInteger(idx) && idx >= 0) {
      return `cue:${idx}`;
    }
  }
  throw new PreviewArgumentError(
    `Invalid clipScope "${raw}". Expected "scene", "transition", "transition:in", "transition:out", or "cue:<0-based-index>"`,
  );
}

function buildSingleScenePreviewIR(
  fullIR: FinalIR,
  scene: FinalIR["scenes"][number],
): FinalIR {
  return {
    ...fullIR,
    meta: {
      ...fullIR.meta,
      totalDurationInFrames: Math.max(1, scene.durationInFrames),
      isMock: scene.hydrationState === "mock",
    },
    scenes: [
      {
        ...scene,
        startFrame: 0,
        transitionDurationFrames: 0,
      },
    ],
  };
}

function resolveTargetSceneIndex(
  finalIR: FinalIR,
  sceneId?: string,
  sceneIndex?: number,
): number {
  let resolvedIndex =
    sceneIndex !== undefined && Number.isInteger(sceneIndex) ? sceneIndex : -1;
  if (sceneId) {
    resolvedIndex = finalIR.scenes.findIndex((s) => s.id === sceneId);
  } else if (resolvedIndex < 0 && finalIR.scenes.length > 0) {
    resolvedIndex = 0;
  }
  if (!finalIR.scenes[resolvedIndex]) {
    throw new Error(
      sceneId
        ? `Scene "${sceneId}" not found`
        : `Scene index ${sceneIndex ?? 0} out of bounds`,
    );
  }
  return resolvedIndex;
}

interface ClipPlan {
  clipIR: FinalIR;
  sceneId: string;
  sceneIndex: number;
  sceneIndexOverride: number;
  totalScenesOverride: number;
  frameRange: [number, number];
  hydrationState: "real" | "mock";
  hasAudio: boolean;
  transitionType?: string;
}

function resolveClipPlan(input: {
  finalIR: FinalIR;
  sceneId?: string;
  sceneIndex?: number;
  clipScope?: PreviewClipScope;
  startFrame?: number;
  endFrame?: number;
}): ClipPlan {
  const {
    finalIR,
    sceneId,
    sceneIndex,
    clipScope = "scene",
    startFrame,
    endFrame,
  } = input;
  const resolvedIndex = resolveTargetSceneIndex(finalIR, sceneId, sceneIndex);
  const targetScene = finalIR.scenes[resolvedIndex]!;
  const fps = Math.max(1, finalIR.meta.fps);

  let clipIR: FinalIR;
  let defaultStart = 0;
  let defaultEnd = 0;
  let sceneIndexOverride = resolvedIndex;
  let transitionType: string | undefined;

  if (
    clipScope === "transition" ||
    clipScope === "transition:in" ||
    clipScope === "transition:out"
  ) {
    if (finalIR.scenes.length < 2) {
      throw new PreviewArgumentError(
        "Transition preview requires at least 2 scenes",
      );
    }
    let prevIdx: number;
    let nextIdx: number;
    if (clipScope === "transition:out") {
      prevIdx = resolvedIndex;
      nextIdx = resolvedIndex + 1;
      if (nextIdx >= finalIR.scenes.length) {
        throw new PreviewArgumentError(
          `Scene "${targetScene.id}" is the last scene and has no outgoing transition`,
        );
      }
    } else if (clipScope === "transition:in") {
      if (resolvedIndex === 0) {
        throw new PreviewArgumentError(
          `Scene "${targetScene.id}" is the first scene and has no incoming transition`,
        );
      }
      prevIdx = resolvedIndex - 1;
      nextIdx = resolvedIndex;
    } else {
      // "transition": incoming transition for scenes >= 1, or first outgoing transition when targeting scene 0
      prevIdx = resolvedIndex > 0 ? resolvedIndex - 1 : 0;
      nextIdx = prevIdx + 1;
    }

    const prevScene = finalIR.scenes[prevIdx]!;
    const nextScene = finalIR.scenes[nextIdx]!;
    const transFrames =
      prevScene.transition !== "none" ? prevScene.transitionDurationFrames : 0;
    const nextStartFrame = Math.max(
      0,
      prevScene.durationInFrames - transFrames,
    );
    const totalDurationInFrames = Math.max(
      1,
      nextStartFrame + nextScene.durationInFrames,
    );

    clipIR = {
      ...finalIR,
      meta: {
        ...finalIR.meta,
        totalDurationInFrames,
        isMock:
          prevScene.hydrationState === "mock" ||
          nextScene.hydrationState === "mock",
      },
      scenes: [
        {
          ...prevScene,
          startFrame: 0,
        },
        {
          ...nextScene,
          startFrame: nextStartFrame,
          transitionDurationFrames: 0,
        },
      ],
    };
    sceneIndexOverride = prevIdx;
    transitionType = prevScene.transition;

    const padFrames = Math.max(6, Math.round(0.5 * fps));
    const transStart = nextStartFrame;
    const transEnd = Math.max(transStart, prevScene.durationInFrames - 1);
    defaultStart = Math.max(0, transStart - padFrames);
    defaultEnd = Math.min(totalDurationInFrames - 1, transEnd + padFrames);
  } else {
    clipIR = buildSingleScenePreviewIR(finalIR, targetScene);
    const maxFrame = Math.max(0, clipIR.meta.totalDurationInFrames - 1);
    if (clipScope.startsWith("cue:")) {
      const k = Number.parseInt(clipScope.slice("cue:".length), 10);
      if (!Number.isInteger(k) || k < 0 || k >= targetScene.cues.length) {
        throw new PreviewArgumentError(
          `Scene "${targetScene.id}" has ${targetScene.cues.length} cue(s); clipScope "${clipScope}" is out of range`,
        );
      }
      const cueFrame = targetScene.cues[k]!.frame;
      const preFrames = Math.max(2, Math.round(0.2 * fps));
      const postFrames = Math.max(6, Math.round(0.9 * fps));
      defaultStart = Math.max(0, cueFrame - preFrames);
      defaultEnd = Math.min(maxFrame, cueFrame + postFrames);
    } else {
      defaultStart = 0;
      defaultEnd = maxFrame;
    }
  }

  const maxClipFrame = Math.max(0, clipIR.meta.totalDurationInFrames - 1);
  let from = defaultStart;
  let to = defaultEnd;

  if (startFrame !== undefined && Number.isFinite(startFrame)) {
    const s = Math.floor(startFrame);
    if (s < 0 || s > maxClipFrame) {
      throw new PreviewArgumentError(
        `startFrame ${s} out of bounds [0, ${maxClipFrame}]`,
      );
    }
    from = s;
  }
  if (endFrame !== undefined && Number.isFinite(endFrame)) {
    const e = Math.floor(endFrame);
    if (e < 0 || e > maxClipFrame) {
      throw new PreviewArgumentError(
        `endFrame ${e} out of bounds [0, ${maxClipFrame}]`,
      );
    }
    to = e;
  }
  if (from > to) {
    throw new PreviewArgumentError(
      `Invalid frame range: startFrame (${from}) > endFrame (${to})`,
    );
  }

  const hasAudio = clipIR.scenes.some((s) => Boolean(s.audio.url));
  const hydrationState: "real" | "mock" = clipIR.scenes.every(
    (s) => s.hydrationState === "real",
  )
    ? "real"
    : "mock";

  return {
    clipIR,
    sceneId: targetScene.id,
    sceneIndex: resolvedIndex,
    sceneIndexOverride,
    totalScenesOverride: finalIR.scenes.length,
    frameRange: [from, to],
    hydrationState,
    hasAudio,
    ...(transitionType ? { transitionType } : {}),
  };
}

function resolvePreviewEveryNthFrame(
  sourceFps: number,
  targetFps?: number,
  explicitNth?: number,
): number {
  if (
    explicitNth !== undefined &&
    Number.isInteger(explicitNth) &&
    explicitNth >= 1
  ) {
    if (sourceFps % explicitNth === 0) {
      return explicitNth;
    }
    throw new PreviewArgumentError(
      `everyNthFrame (${explicitNth}) must evenly divide composition fps (${sourceFps})`,
    );
  }
  const desired =
    targetFps !== undefined && Number.isFinite(targetFps) && targetFps > 0
      ? targetFps
      : 15;
  if (desired >= sourceFps) return 1;
  const step = Math.max(1, Math.round(sourceFps / desired));
  for (let candidate = step; candidate >= 1; candidate--) {
    if (sourceFps % candidate === 0) {
      return candidate;
    }
  }
  return 1;
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

async function composeContactSheetWithFfmpeg(input: {
  tilePaths: string[];
  labels: string[];
  thumbWidth: number;
  thumbHeight: number;
  columns: number;
  outputPath: string;
}): Promise<{ width: number; height: number; rows: number }> {
  const { tilePaths, labels, thumbWidth, thumbHeight, columns, outputPath } =
    input;
  const count = tilePaths.length;
  const cols = Math.max(1, Math.min(columns, count));
  const rows = Math.ceil(count / cols);
  const padX = 8;
  const padY = 8;
  const headerH = Math.max(24, Math.min(34, Math.round(thumbWidth * 0.06)));
  const fontSize = Math.max(12, Math.min(18, Math.round(headerH * 0.56)));
  const cellW = thumbWidth + padX * 2;
  const cellH = thumbHeight + headerH + padY * 2;

  const runFfmpeg = async (withText: boolean) => {
    const args: string[] = ["-y"];
    for (const tp of tilePaths) {
      args.push("-i", tp);
    }

    const filterParts: string[] = [];
    for (let i = 0; i < count; i++) {
      const baseChain = `[${i}:v]scale=${thumbWidth}:${thumbHeight},pad=${cellW}:${cellH}:${padX}:${headerH + padY}:color=0x0b1220`;
      if (withText) {
        const safeLabel = escapeDrawtext(labels[i] ?? `#${i + 1}`);
        filterParts.push(
          `${baseChain},drawtext=text='${safeLabel}':fontcolor=0xe2e8f0:fontsize=${fontSize}:x=${padX + 4}:y=${padY + 4}[c${i}]`,
        );
      } else {
        filterParts.push(`${baseChain}[c${i}]`);
      }
    }

    if (count === 1) {
      filterParts.push("[c0]null[out]");
    } else {
      const inputs = Array.from({ length: count }, (_, i) => `[c${i}]`).join("");
      const layout = Array.from({ length: count }, (_, i) => {
        const c = i % cols;
        const r = Math.floor(i / cols);
        return `${c * cellW}_${r * cellH}`;
      }).join("|");
      filterParts.push(
        `${inputs}xstack=inputs=${count}:layout=${layout}:fill=0x0b1220[out]`,
      );
    }

    args.push(
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      "[out]",
      "-frames:v",
      "1",
      outputPath,
    );

    const proc = Bun.spawn(["ffmpeg", ...args], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stderr, exitCode] = await Promise.all([
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (exitCode !== 0) {
      throw new Error(`ffmpeg contact sheet failed (${exitCode}): ${stderr}`);
    }
  };

  try {
    await runFfmpeg(true);
  } catch {
    await runFfmpeg(false);
  }

  return {
    width: cols * cellW,
    height: rows * cellH,
    rows,
  };
}

export interface RenderChunkPlan {
  ranges: Array<[number, number]>;
  perChunkConcurrency: number;
}

export function resolveRenderChunkPlan(input: {
  totalFrames: number;
  configuredChunks: number;
  frameConcurrency: number;
  minFramesPerChunk: number;
  maxCpus: number;
}): RenderChunkPlan {
  const safeCpus = Math.max(1, Math.floor(input.maxCpus));
  const safeTotal = Math.max(1, Math.floor(input.totalFrames));
  const safeFrameConc = Math.max(
    1,
    Math.min(safeCpus, Math.floor(input.frameConcurrency)),
  );
  const safeConfigured = Math.max(1, Math.floor(input.configuredChunks));
  const safeMinFrames = Math.max(1, Math.floor(input.minFramesPerChunk));

  const maxUsefulChunks = Math.max(1, Math.floor(safeTotal / safeMinFrames));
  const effectiveChunks = Math.min(safeConfigured, maxUsefulChunks, safeTotal);

  if (effectiveChunks <= 1) {
    return {
      ranges: [[0, safeTotal - 1]],
      perChunkConcurrency: safeFrameConc,
    };
  }

  const base = Math.floor(safeTotal / effectiveChunks);
  const remainder = safeTotal % effectiveChunks;
  const ranges: Array<[number, number]> = [];
  let cursor = 0;
  for (let i = 0; i < effectiveChunks; i++) {
    const len = base + (i < remainder ? 1 : 0);
    ranges.push([cursor, cursor + len - 1]);
    cursor += len;
  }

  const perChunkConcurrency = Math.max(
    1,
    Math.min(safeFrameConc, Math.min(8, Math.floor(safeCpus / effectiveChunks))),
  );

  return { ranges, perChunkConcurrency };
}

function escapeFfmpegConcatPath(filePath: string): string {
  return filePath.replace(/'/g, "'\\''");
}

async function concatStreamCopyShards(input: {
  filePaths: string[];
  outputPath: string;
  listFilePath: string;
  codecFlag: "-c:v" | "-c:a";
}): Promise<void> {
  const listText = input.filePaths
    .map((p) => `file '${escapeFfmpegConcatPath(p)}'`)
    .join("\n");
  await Bun.write(input.listFilePath, listText);

  const dropOtherStreamFlag = input.codecFlag === "-c:v" ? "-an" : "-vn";
  const proc = Bun.spawn(
    [
      "ffmpeg",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      input.listFilePath,
      dropOtherStreamFlag,
      input.codecFlag,
      "copy",
      input.outputPath,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );

  const [stderr, exitCode] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(
      `ffmpeg stream-copy concat (${input.codecFlag}) failed (${exitCode}): ${stderr}`,
    );
  }
}

async function concatVideoAndAudioShards(input: {
  videoPaths: string[];
  audioPaths: string[];
  outputPath: string;
  workDir: string;
}): Promise<void> {
  const videoListPath = path.join(input.workDir, "video-list.txt");
  const audioListPath = path.join(input.workDir, "audio-list.txt");
  const videoListText = input.videoPaths
    .map((p) => `file '${escapeFfmpegConcatPath(p)}'`)
    .join("\n");
  const audioListText = input.audioPaths
    .map((p) => `file '${escapeFfmpegConcatPath(p)}'`)
    .join("\n");

  await Promise.all([
    Bun.write(videoListPath, videoListText),
    Bun.write(audioListPath, audioListText),
  ]);

  const proc = Bun.spawn(
    [
      "ffmpeg",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      videoListPath,
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      audioListPath,
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "320k",
      "-ar",
      "48000",
      "-ac",
      "2",
      input.outputPath,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );

  const [stderr, exitCode] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`ffmpeg shard concat failed (${exitCode}): ${stderr}`);
  }
}

export function buildSyntheticCuesForBeat(
  scene: DraftScene,
  beat: SceneBeat,
  hiddenFrame: number,
): VisualCue[] {
  const { showIds } = collectAllSceneShowAndMarkIds(scene);
  const shownSet = new Set(beat.cumulativeShowIds);
  const newMarksSet = new Set(beat.markIds);
  const cues: VisualCue[] = [];

  for (const id of beat.cumulativeShowIds) {
    cues.push({ action: "show", targetId: id, frame: 0 });
  }
  for (const id of showIds) {
    if (!shownSet.has(id)) {
      cues.push({ action: "show", targetId: id, frame: hiddenFrame });
    }
  }
  for (const id of beat.cumulativeMarkIds) {
    // Give newly triggered marks frame=2 so CodeScene/TableScene/MediaScene focus on the latest beat
    cues.push({
      action: "mark",
      targetId: id,
      frame: newMarksSet.has(id) ? 2 : 0,
    });
  }

  return cues;
}

export interface RenderedSceneBeatStills {
  sceneId: string;
  sceneIndex: number;
  beats: Array<{
    beatIndex: number;
    pngBytes: Uint8Array;
    width: number;
    height: number;
  }>;
}

export class RenderService {
  private bundleLock: Promise<string> | null = null;
  private browserLock: Promise<HeadlessBrowser> | null = null;
  private cachedBrowser: HeadlessBrowser | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly workspace: WorkspaceService,
  ) {}

  private async getOrCreateBrowser(): Promise<HeadlessBrowser> {
    if (this.cachedBrowser) return this.cachedBrowser;
    if (this.browserLock) return this.browserLock;

    const launch = async () => {
      const browser = await openBrowser("chrome");
      this.cachedBrowser = browser;
      return browser;
    };

    this.browserLock = launch().finally(() => {
      this.browserLock = null;
    });
    return this.browserLock;
  }

  private async resetBrowser(): Promise<void> {
    const prev = this.cachedBrowser;
    this.cachedBrowser = null;
    if (prev) {
      await prev.close({ silent: true }).catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    if (this.browserLock) {
      await this.browserLock.catch(() => undefined);
    }
    await this.resetBrowser();
  }

  private startLoopbackMediaServer() {
    return Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: async (req) => {
        const url = new URL(req.url);
        if (url.pathname.startsWith("/api/media/")) {
          const relPath = url.pathname.slice("/api/media/".length);
          return serveSafeMediaRequest(this.workspace, relPath, req, {
            cacheControl: "private, max-age=3600",
          });
        }
        return new Response("Not found", { status: 404 });
      },
    });
  }

  async ensureRemotionBundle(): Promise<string> {
    if (this.bundleLock) return this.bundleLock;

    const run = async (): Promise<string> => {
      const bundleDir = this.workspace.remotionBundleDir;
      await mkdir(bundleDir, { recursive: true });
      const fpFile = path.join(bundleDir, ".fingerprint");
      const indexFile = path.join(bundleDir, "index.html");
      const currentFp = await computeRemotionSourceFingerprint();

      if (
        (await Bun.file(fpFile).exists()) &&
        (await Bun.file(indexFile).exists())
      ) {
        const cachedFp = (await Bun.file(fpFile).text()).trim();
        if (cachedFp === currentFp) {
          return bundleDir;
        }
      }

      // Clear stale chunks from previous builds so old code-split assets do not accumulate.
      await rm(bundleDir, { recursive: true, force: true });
      await mkdir(bundleDir, { recursive: true });

      const outUrl = await bundle({
        entryPoint: resolvePackagePath("src", "remotion", "index.ts"),
        outDir: bundleDir,
      });
      await this.workspace.atomicWriteText(fpFile, currentFp);
      return outUrl;
    };

    this.bundleLock = run().finally(() => {
      this.bundleLock = null;
    });
    return this.bundleLock;
  }

  async renderSceneStill(input: {
    finalIR: FinalIR;
    sceneId?: string;
    sceneIndex?: number;
    frameMode?: PreviewFrameMode;
    frame?: number;
    previewShowCaptions?: boolean;
    checkLayoutOverflow?: boolean;
  }): Promise<{
    pngBytes: Uint8Array;
    sceneId: string;
    sceneIndex: number;
    frame: number;
    durationInFrames: number;
    width: number;
    height: number;
    hydrationState: "real" | "mock";
    layoutIssues?: SceneLayoutIssue[];
  }> {
    const { finalIR, sceneId, sceneIndex, frameMode = "end", frame } = input;

    let resolvedIndex =
      sceneIndex !== undefined && Number.isInteger(sceneIndex)
        ? sceneIndex
        : -1;
    if (sceneId) {
      resolvedIndex = finalIR.scenes.findIndex((s) => s.id === sceneId);
    } else if (resolvedIndex < 0 && finalIR.scenes.length > 0) {
      resolvedIndex = 0;
    }

    const targetScene = finalIR.scenes[resolvedIndex];
    if (!targetScene) {
      throw new Error(
        sceneId
          ? `Scene "${sceneId}" not found`
          : `Scene index ${sceneIndex ?? 0} out of bounds`,
      );
    }

    const localFrame = resolvePreviewLocalFrame(
      targetScene,
      frameMode,
      frame,
      finalIR.meta.fps,
    );
    const previewShowCaptions =
      input.previewShowCaptions ?? finalIR.meta.burnCaptions;

    const singleSceneIR: FinalIR = {
      ...finalIR,
      meta: {
        ...finalIR.meta,
        totalDurationInFrames: Math.max(1, targetScene.durationInFrames),
        isMock: targetScene.hydrationState === "mock",
      },
      scenes: [
        {
          ...targetScene,
          startFrame: 0,
          transitionDurationFrames: 0,
        },
      ],
    };

    const serveUrl = await this.ensureRemotionBundle();
    const loopbackServer = this.startLoopbackMediaServer();

    const tmpOut = path.join(
      os.tmpdir(),
      `ppt2vid-still-${crypto.randomUUID()}.png`,
    );

    try {
      const renderIR = rewriteMediaUrlsForRender(
        singleSceneIR,
        `http://127.0.0.1:${loopbackServer.port}`,
      );
      const inputProps = {
        ir: renderIR,
        previewShowCaptions,
        sceneIndexOverride: resolvedIndex,
        totalScenesOverride: finalIR.scenes.length,
        ...(input.checkLayoutOverflow ? { reportLayoutOverflow: true } : {}),
      };

      let layoutFindings: LayoutOverflowFinding[] = [];
      const runWithBrowser = async () => {
        layoutFindings = [];
        const browser = await this.getOrCreateBrowser();
        const composition = await selectComposition({
          serveUrl,
          id: "DeckVideo",
          inputProps,
          puppeteerInstance: browser,
        });
        await renderStill({
          composition,
          serveUrl,
          output: tmpOut,
          frame: localFrame,
          imageFormat: "png",
          inputProps,
          puppeteerInstance: browser,
          ...(input.checkLayoutOverflow
            ? {
                onBrowserLog: (log) => {
                  const parsed = parseOverflowLogLine(log.text);
                  if (parsed) layoutFindings = parsed;
                },
              }
            : {}),
        });
      };

      try {
        await runWithBrowser();
      } catch (err) {
        // Retry once if cached Chromium instance was closed or disconnected
        await this.resetBrowser();
        await runWithBrowser().catch(() => {
          throw err;
        });
      }

      const pngBytes = new Uint8Array(await Bun.file(tmpOut).arrayBuffer());
      const layoutIssues: SceneLayoutIssue[] | undefined = input.checkLayoutOverflow
        ? layoutFindings.map((f) => ({
            ...f,
            sceneId: targetScene.id,
            sceneIndex: resolvedIndex,
          }))
        : undefined;
      return {
        pngBytes,
        sceneId: targetScene.id,
        sceneIndex: resolvedIndex,
        frame: localFrame,
        durationInFrames: targetScene.durationInFrames,
        width: finalIR.meta.width,
        height: finalIR.meta.height,
        hydrationState: targetScene.hydrationState,
        ...(layoutIssues ? { layoutIssues } : {}),
      };
    } finally {
      loopbackServer.stop(true);
      await rm(tmpOut, { force: true }).catch(() => undefined);
    }
  }

  async renderThumbnailStill(input: {
    config: ThumbnailConfig;
    brandKit?: BrandKitConfig;
    backgroundImageUrl?: string | null;
  }): Promise<{
    pngBytes: Uint8Array;
    width: number;
    height: number;
  }> {
    const { width, height } = THUMBNAIL_DIMENSIONS[input.config.aspectRatio];
    const serveUrl = await this.ensureRemotionBundle();
    const loopbackServer = this.startLoopbackMediaServer();
    const tmpOut = path.join(
      os.tmpdir(),
      `ppt2vid-thumb-${crypto.randomUUID()}.png`,
    );

    try {
      const baseUrl = `http://127.0.0.1:${loopbackServer.port}`;
      const rewrittenBrandKit = input.brandKit
        ? {
            ...input.brandKit,
            ...(input.brandKit.logoUrl
              ? {
                  logoUrl:
                    toLoopbackAbsoluteUrl(input.brandKit.logoUrl, baseUrl) ??
                    undefined,
                }
              : {}),
          }
        : undefined;
      const inputProps: ThumbnailCompositionProps = {
        config: input.config,
        width,
        height,
        ...(rewrittenBrandKit ? { brandKit: rewrittenBrandKit } : {}),
        backgroundImageUrl: toLoopbackAbsoluteUrl(
          input.backgroundImageUrl,
          baseUrl,
        ),
      };

      const runWithBrowser = async () => {
        const browser = await this.getOrCreateBrowser();
        const composition = await selectComposition({
          serveUrl,
          id: "ThumbnailCard",
          inputProps,
          puppeteerInstance: browser,
        });
        await renderStill({
          composition,
          serveUrl,
          output: tmpOut,
          frame: 0,
          imageFormat: "png",
          inputProps,
          puppeteerInstance: browser,
        });
      };

      try {
        await runWithBrowser();
      } catch (err) {
        await this.resetBrowser();
        await runWithBrowser().catch(() => {
          throw err;
        });
      }

      const pngBytes = new Uint8Array(await Bun.file(tmpOut).arrayBuffer());
      return { pngBytes, width, height };
    } finally {
      loopbackServer.stop(true);
      await rm(tmpOut, { force: true }).catch(() => undefined);
    }
  }

  async renderDeckPreview(input: {
    finalIR: FinalIR;
    frameMode?: PreviewFrameMode;
    frame?: number;
    previewShowCaptions?: boolean;
    thumbWidth?: number;
    columns?: number;
    includeSheet?: boolean;
    checkLayoutOverflow?: boolean;
  }): Promise<{
    thumbnails: Array<{
      pngBytes: Uint8Array;
      sceneId: string;
      sceneIndex: number;
      type: string;
      frame: number;
      durationInFrames: number;
      durationSec: number;
      width: number;
      height: number;
      hydrationState: "real" | "mock";
      layoutIssues?: SceneLayoutIssue[];
    }>;
    sheetPngBytes?: Uint8Array;
    sheetWidth?: number;
    sheetHeight?: number;
    columns: number;
    rows: number;
    layoutIssues?: SceneLayoutIssue[];
  }> {
    const {
      finalIR,
      frameMode = "end",
      frame,
      thumbWidth = 480,
      includeSheet = true,
    } = input;

    const clampedThumbWidth = Math.max(
      160,
      Math.min(finalIR.meta.width, Math.floor(thumbWidth)),
    );
    const scale = Math.max(
      0.1,
      Math.min(1, clampedThumbWidth / Math.max(1, finalIR.meta.width)),
    );
    const actualThumbW = Math.max(1, Math.round(finalIR.meta.width * scale));
    const actualThumbH = Math.max(1, Math.round(finalIR.meta.height * scale));
    const columns = Math.max(
      1,
      Math.min(
        8,
        Math.floor(input.columns ?? Math.min(4, Math.max(1, finalIR.scenes.length))),
      ),
    );
    const previewShowCaptions =
      input.previewShowCaptions ?? finalIR.meta.burnCaptions;

    // Resolve all target frames upfront so any out-of-range afterReveal fails fast before browser work
    const resolvedFrames = finalIR.scenes.map((scene) =>
      resolvePreviewLocalFrame(scene, frameMode, frame, finalIR.meta.fps),
    );

    const serveUrl = await this.ensureRemotionBundle();
    const loopbackServer = this.startLoopbackMediaServer();

    const tmpDir = path.join(os.tmpdir(), `ppt2vid-sheet-${crypto.randomUUID()}`);
    await mkdir(tmpDir, { recursive: true });

    try {
      const baseUrl = `http://127.0.0.1:${loopbackServer.port}`;
      const renderFullIR = rewriteMediaUrlsForRender(finalIR, baseUrl);
      const tilePaths: string[] = [];
      const labels: string[] = [];
      const thumbnails: Array<{
        pngBytes: Uint8Array;
        sceneId: string;
        sceneIndex: number;
        type: string;
        frame: number;
        durationInFrames: number;
        durationSec: number;
        width: number;
        height: number;
        hydrationState: "real" | "mock";
        layoutIssues?: SceneLayoutIssue[];
      }> = [];
      const allLayoutIssues: SceneLayoutIssue[] = [];

      const renderSceneTile = async (idx: number) => {
        const scene = renderFullIR.scenes[idx]!;
        const localFrame = resolvedFrames[idx]!;
        const singleSceneIR: FinalIR = {
          ...renderFullIR,
          meta: {
            ...renderFullIR.meta,
            totalDurationInFrames: Math.max(1, scene.durationInFrames),
            isMock: scene.hydrationState === "mock",
          },
          scenes: [
            {
              ...scene,
              startFrame: 0,
              transitionDurationFrames: 0,
            },
          ],
        };
        const inputProps = {
          ir: singleSceneIR,
          previewShowCaptions,
          sceneIndexOverride: idx,
          totalScenesOverride: renderFullIR.scenes.length,
          ...(input.checkLayoutOverflow ? { reportLayoutOverflow: true } : {}),
        };
        const outPath = path.join(
          tmpDir,
          `tile_${String(idx).padStart(3, "0")}.png`,
        );

        let tileFindings: LayoutOverflowFinding[] = [];
        const attempt = async () => {
          tileFindings = [];
          const browser = await this.getOrCreateBrowser();
          const composition = await selectComposition({
            serveUrl,
            id: "DeckVideo",
            inputProps,
            puppeteerInstance: browser,
          });
          await renderStill({
            composition,
            serveUrl,
            output: outPath,
            frame: localFrame,
            scale,
            imageFormat: "png",
            inputProps,
            puppeteerInstance: browser,
            ...(input.checkLayoutOverflow
              ? {
                  onBrowserLog: (log) => {
                    const parsed = parseOverflowLogLine(log.text);
                    if (parsed) tileFindings = parsed;
                  },
                }
              : {}),
          });
        };

        try {
          await attempt();
        } catch (err) {
          await this.resetBrowser();
          await attempt().catch(() => {
            throw err;
          });
        }

        const pngBytes = new Uint8Array(await Bun.file(outPath).arrayBuffer());
        const durationSec =
          Math.round((scene.durationInFrames / Math.max(1, renderFullIR.meta.fps)) * 10) /
          10;

        const sceneLayoutIssues: SceneLayoutIssue[] | undefined = input.checkLayoutOverflow
          ? tileFindings.map((f) => ({
              ...f,
              sceneId: scene.id,
              sceneIndex: idx,
            }))
          : undefined;
        if (sceneLayoutIssues && sceneLayoutIssues.length > 0) {
          allLayoutIssues.push(...sceneLayoutIssues);
        }

        tilePaths[idx] = outPath;
        const overflowBadge =
          sceneLayoutIssues && sceneLayoutIssues.length > 0
            ? ` [!OVERFLOW:${sceneLayoutIssues.length}]`
            : "";
        labels[idx] = `#${String(idx + 1).padStart(2, "0")} ${scene.id} · ${scene.type} · ${durationSec}s${overflowBadge}`;
        thumbnails[idx] = {
          pngBytes,
          sceneId: scene.id,
          sceneIndex: idx,
          type: scene.type,
          frame: localFrame,
          durationInFrames: scene.durationInFrames,
          durationSec,
          width: actualThumbW,
          height: actualThumbH,
          hydrationState: scene.hydrationState,
          ...(sceneLayoutIssues ? { layoutIssues: sceneLayoutIssues } : {}),
        };
      };

      for (let i = 0; i < renderFullIR.scenes.length; i++) {
        await renderSceneTile(i);
      }

      if (!includeSheet) {
        return {
          thumbnails,
          columns,
          rows: Math.ceil(thumbnails.length / columns),
          ...(input.checkLayoutOverflow ? { layoutIssues: allLayoutIssues } : {}),
        };
      }

      const sheetOut = path.join(tmpDir, "contact-sheet.png");
      const sheetInfo = await composeContactSheetWithFfmpeg({
        tilePaths,
        labels,
        thumbWidth: actualThumbW,
        thumbHeight: actualThumbH,
        columns,
        outputPath: sheetOut,
      });
      const sheetPngBytes = new Uint8Array(
        await Bun.file(sheetOut).arrayBuffer(),
      );

      return {
        thumbnails,
        sheetPngBytes,
        sheetWidth: sheetInfo.width,
        sheetHeight: sheetInfo.height,
        columns,
        rows: sheetInfo.rows,
        ...(input.checkLayoutOverflow ? { layoutIssues: allLayoutIssues } : {}),
      };
    } finally {
      loopbackServer.stop(true);
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private readonly mermaidPngCache = new Map<
    string,
    { pngBytes: Uint8Array; width: number; height: number }
  >();

  async renderMermaidPng(input: {
    source: string;
    theme: ThemeTokens;
    maxWidth?: number;
    maxHeight?: number;
  }): Promise<{ pngBytes: Uint8Array; width: number; height: number }> {
    const hasher = new Bun.CryptoHasher("sha256");
    hasher.update(`${input.theme.id}\0${input.theme.mermaidTheme}\0${input.source}`);
    const cacheKey = hasher.digest("hex");
    const cached = this.mermaidPngCache.get(cacheKey);
    if (cached) return cached;

    const mermaidScriptPath = resolvePackagePath(
      "node_modules",
      "mermaid",
      "dist",
      "mermaid.min.js",
    );
    const maxW = Math.max(400, Math.min(2400, Math.round(input.maxWidth ?? 1400)));
    const maxH = Math.max(300, Math.min(1800, Math.round(input.maxHeight ?? 900)));

    const browser = await this.getOrCreateBrowser();
    const mmdServer = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (req) => {
        const reqPath = new URL(req.url).pathname;
        if (reqPath === "/mermaid.min.js") {
          return new Response(Bun.file(mermaidScriptPath), {
            headers: { "Content-Type": "application/javascript; charset=utf-8" },
          });
        }
        return new Response(
          `<!doctype html><html><head><meta charset="utf-8"/><style>html,body{margin:0;padding:16px;background:transparent;}#mmd-host{display:inline-block;}#mmd-host svg{display:block;max-width:none;height:auto;}</style><script src="/mermaid.min.js"></script></head><body><div id="mmd-host"></div></body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
      },
    });
    const page = await browser.newPage({
      context: {
        getSourceMap: () => undefined,
        getSourceMapLocation: () => undefined,
      } as never,
      logLevel: "error",
      indent: false,
      pageIndex: 0,
      onBrowserLog: null,
      onLog: () => undefined,
    });
    try {
      await page.setViewport({
        width: maxW,
        height: maxH,
        deviceScaleFactor: 2,
      });
      await page.goto({
        url: `http://127.0.0.1:${mmdServer.port}/`,
        timeout: 15_000,
      });

      const box = await page.evaluate(
        async (args: {
          source: string;
          mermaidTheme: string;
          themeVariables: Record<string, string>;
        }) => {
          const w = window as unknown as {
            mermaid?: {
              initialize: (cfg: Record<string, unknown>) => void;
              render: (id: string, text: string) => Promise<{ svg: string }>;
            };
          };
          if (!w.mermaid) throw new Error("mermaid failed to load");
          w.mermaid.initialize({
            startOnLoad: false,
            securityLevel: "loose",
            theme: args.mermaidTheme,
            flowchart: {
              htmlLabels: true,
              wrappingWidth: 320,
              nodeSpacing: 44,
              rankSpacing: 52,
            },
            themeVariables: args.themeVariables,
          });
          const res = await w.mermaid.render("mmd_export", args.source);
          const host = document.getElementById("mmd-host");
          if (!host) throw new Error("missing mermaid host");
          host.innerHTML = res.svg;
          const svg = host.querySelector("svg");
          if (!svg) throw new Error("Mermaid SVG element not found after render");
          const rect = svg.getBoundingClientRect();
          return {
            x: Math.max(0, Math.floor(rect.left) - 12),
            y: Math.max(0, Math.floor(rect.top) - 12),
            width: Math.max(10, Math.ceil(rect.width) + 24),
            height: Math.max(10, Math.ceil(rect.height) + 24),
          };
        },
        {
          source: input.source,
          mermaidTheme: input.theme.mermaidTheme,
          themeVariables: {
            fontSize: "20px",
            primaryColor: input.theme.bgElevated,
            primaryTextColor: input.theme.textPrimary,
            primaryBorderColor: input.theme.accentPrimary,
            lineColor: input.theme.textSecondary,
            secondaryColor: input.theme.bgSurface,
            tertiaryColor: input.theme.bgCanvas,
          },
        },
      );

      const client = page._client();
      await client.send("Emulation.setDefaultBackgroundColorOverride", {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
      const shot = await client.send("Page.captureScreenshot", {
        format: "png",
        clip: {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          scale: 2,
        },
        captureBeyondViewport: true,
      });

      const pngBytes = new Uint8Array(Buffer.from(shot.value.data, "base64"));
      const dims = probeImageDimensions(pngBytes, "image/png");
      const entry = {
        pngBytes,
        width: dims?.width ?? box.width * 2,
        height: dims?.height ?? box.height * 2,
      };
      if (this.mermaidPngCache.size >= 64) {
        const oldest = this.mermaidPngCache.keys().next().value;
        if (oldest !== undefined) this.mermaidPngCache.delete(oldest);
      }
      this.mermaidPngCache.set(cacheKey, entry);
      return entry;
    } finally {
      await page.close().catch(() => undefined);
      mmdServer.stop(true);
    }
  }

  async renderBeatStills(input: {
    finalIR: FinalIR;
    plans: SceneBeatPlan[];
    renderWidth?: number;
  }): Promise<RenderedSceneBeatStills[]> {
    const { finalIR, plans } = input;
    const requestedWidth = input.renderWidth ?? finalIR.meta.width;
    const clampedWidth = Math.max(
      320,
      Math.min(finalIR.meta.width, Math.floor(requestedWidth)),
    );
    const scale = Math.max(
      0.1,
      Math.min(1, clampedWidth / Math.max(1, finalIR.meta.width)),
    );
    const actualW = Math.max(1, Math.round(finalIR.meta.width * scale));
    const actualH = Math.max(1, Math.round(finalIR.meta.height * scale));
    const fps = Math.max(1, finalIR.meta.fps || 30);

    const serveUrl = await this.ensureRemotionBundle();
    const loopbackServer = this.startLoopbackMediaServer();
    const tmpDir = path.join(os.tmpdir(), `ppt2vid-beats-${crypto.randomUUID()}`);
    await mkdir(tmpDir, { recursive: true });

    try {
      const baseUrl = `http://127.0.0.1:${loopbackServer.port}`;
      const renderFullIR = rewriteMediaUrlsForRender(finalIR, baseUrl);
      const results: RenderedSceneBeatStills[] = [];

      for (let idx = 0; idx < renderFullIR.scenes.length; idx++) {
        const scene = renderFullIR.scenes[idx]!;
        const plan = plans[idx];
        const beats = plan?.beats ?? [];
        const settleMs =
          scene.type === "chart"
            ? Math.max(3600, scene.content.drawDurationMs ?? 0)
            : 1500;
        const renderFrame = Math.ceil((settleMs / 1000) * fps) + 20;
        const durationInFrames = renderFrame + 30;
        const hiddenFrame = durationInFrames + 10_000;

        const renderedBeats: RenderedSceneBeatStills["beats"] = [];
        for (const beat of beats) {
          const cues = buildSyntheticCuesForBeat(scene, beat, hiddenFrame);
          const singleSceneIR: FinalIR = {
            ...renderFullIR,
            meta: {
              ...renderFullIR.meta,
              burnCaptions: false,
              totalDurationInFrames: durationInFrames,
              isMock: scene.hydrationState === "mock",
            },
            scenes: [
              {
                ...scene,
                startFrame: 0,
                durationInFrames,
                transitionDurationFrames: 0,
                cues,
                audio: {
                  ...scene.audio,
                  captions: [],
                },
              },
            ],
          };

          const inputProps = {
            ir: singleSceneIR,
            previewShowCaptions: false,
            sceneIndexOverride: idx,
            totalScenesOverride: renderFullIR.scenes.length,
          };
          const outPath = path.join(
            tmpDir,
            `s${String(idx).padStart(3, "0")}_b${String(beat.beatIndex).padStart(2, "0")}.png`,
          );

          const attempt = async () => {
            const browser = await this.getOrCreateBrowser();
            const composition = await selectComposition({
              serveUrl,
              id: "DeckVideo",
              inputProps,
              puppeteerInstance: browser,
            });
            await renderStill({
              composition,
              serveUrl,
              output: outPath,
              frame: renderFrame,
              scale,
              imageFormat: "png",
              inputProps,
              puppeteerInstance: browser,
            });
          };

          try {
            await attempt();
          } catch (err) {
            await this.resetBrowser();
            await attempt().catch(() => {
              throw err;
            });
          }

          renderedBeats.push({
            beatIndex: beat.beatIndex,
            pngBytes: new Uint8Array(await Bun.file(outPath).arrayBuffer()),
            width: actualW,
            height: actualH,
          });
        }

        results.push({
          sceneId: scene.id,
          sceneIndex: idx,
          beats: renderedBeats,
        });
      }

      return results;
    } finally {
      loopbackServer.stop(true);
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async renderPreviewClip(input: {
    finalIR: FinalIR;
    sceneId?: string;
    sceneIndex?: number;
    clipScope?: PreviewClipScope;
    startFrame?: number;
    endFrame?: number;
    format: "mp4" | "gif";
    previewShowCaptions?: boolean;
    targetWidth?: number;
    clipFps?: number;
    everyNthFrame?: number;
    crf?: number;
    checkLayoutOverflow?: boolean;
  }): Promise<{
    bytes: Uint8Array;
    mimeType: "video/mp4" | "image/gif";
    sceneId: string;
    sceneIndex: number;
    clipScope: PreviewClipScope;
    frameRange: [number, number];
    clipFps: number;
    durationSec: number;
    width: number;
    height: number;
    hydrationState: "real" | "mock";
    transitionType?: string;
    layoutIssues?: SceneLayoutIssue[];
  }> {
    const {
      finalIR,
      sceneId,
      sceneIndex,
      clipScope = "scene",
      startFrame,
      endFrame,
      format,
      targetWidth = 640,
      clipFps,
      everyNthFrame: requestedNth,
      crf = 30,
    } = input;

    const plan = resolveClipPlan({
      finalIR,
      sceneId,
      sceneIndex,
      clipScope,
      startFrame,
      endFrame,
    });

    const sourceFps = Math.max(1, finalIR.meta.fps);
    const everyNthFrame = resolvePreviewEveryNthFrame(
      sourceFps,
      clipFps,
      requestedNth,
    );
    const actualClipFps = sourceFps / everyNthFrame;

    const clampedWidth = Math.max(
      240,
      Math.min(Math.min(1280, finalIR.meta.width), Math.floor(targetWidth)),
    );
    const evenTargetW = Math.max(240, Math.floor(clampedWidth / 2) * 2);
    const scale = Math.max(
      0.1,
      Math.min(1, evenTargetW / Math.max(1, finalIR.meta.width)),
    );
    const actualW = Math.max(2, Math.floor((finalIR.meta.width * scale) / 2) * 2);
    const actualH = Math.max(2, Math.floor((finalIR.meta.height * scale) / 2) * 2);
    const clampedCrf = Math.max(18, Math.min(40, Math.floor(crf)));
    const previewShowCaptions =
      input.previewShowCaptions ?? finalIR.meta.burnCaptions;

    const serveUrl = await this.ensureRemotionBundle();
    const loopbackServer = this.startLoopbackMediaServer();
    const ext = format === "gif" ? "gif" : "mp4";
    const tmpOut = path.join(
      os.tmpdir(),
      `ppt2vid-clip-${crypto.randomUUID()}.${ext}`,
    );

    try {
      const renderIR = rewriteMediaUrlsForRender(
        plan.clipIR,
        `http://127.0.0.1:${loopbackServer.port}`,
      );
      const inputProps = {
        ir: renderIR,
        previewShowCaptions,
        sceneIndexOverride: plan.sceneIndexOverride,
        totalScenesOverride: plan.totalScenesOverride,
        ...(input.checkLayoutOverflow ? { reportLayoutOverflow: true } : {}),
      };

      let layoutFindings: LayoutOverflowFinding[] = [];
      const runWithBrowser = async () => {
        layoutFindings = [];
        const browser = await this.getOrCreateBrowser();
        const composition = await selectComposition({
          serveUrl,
          id: "DeckVideo",
          inputProps,
          puppeteerInstance: browser,
        });
        await renderMedia({
          composition,
          serveUrl,
          codec: format === "gif" ? "gif" : "h264",
          ...(format === "mp4"
            ? {
                pixelFormat: "yuv420p" as const,
                x264Preset: "ultrafast" as const,
                crf: clampedCrf,
                ...(plan.hasAudio
                  ? { audioCodec: "aac" as const, sampleRate: 48000 }
                  : { muted: true }),
              }
            : {}),
          enforceAudioTrack: false,
          frameRange: plan.frameRange,
          everyNthFrame,
          scale,
          concurrency: this.config.renderFrameConcurrency,
          outputLocation: tmpOut,
          overwrite: true,
          inputProps,
          puppeteerInstance: browser,
          ...(input.checkLayoutOverflow
            ? {
                onBrowserLog: (log) => {
                  const parsed = parseOverflowLogLine(log.text);
                  if (parsed) layoutFindings = parsed;
                },
              }
            : {}),
        });
      };

      try {
        await runWithBrowser();
      } catch (err) {
        await this.resetBrowser();
        await runWithBrowser().catch(() => {
          throw err;
        });
      }

      const bytes = new Uint8Array(await Bun.file(tmpOut).arrayBuffer());
      const frameSpan = plan.frameRange[1] - plan.frameRange[0] + 1;
      const durationSec = Math.round((frameSpan / sourceFps) * 100) / 100;
      const layoutIssues: SceneLayoutIssue[] | undefined = input.checkLayoutOverflow
        ? layoutFindings.map((f) => ({
            ...f,
            sceneId: plan.sceneId,
            sceneIndex: plan.sceneIndex,
          }))
        : undefined;

      return {
        bytes,
        mimeType: format === "gif" ? "image/gif" : "video/mp4",
        sceneId: plan.sceneId,
        sceneIndex: plan.sceneIndex,
        clipScope,
        frameRange: plan.frameRange,
        clipFps: actualClipFps,
        durationSec,
        width: actualW,
        height: actualH,
        hydrationState: plan.hydrationState,
        ...(plan.transitionType ? { transitionType: plan.transitionType } : {}),
        ...(layoutIssues ? { layoutIssues } : {}),
      };
    } finally {
      loopbackServer.stop(true);
      await rm(tmpOut, { force: true }).catch(() => undefined);
    }
  }

  async renderPreviewFilmstrip(input: {
    finalIR: FinalIR;
    sceneId?: string;
    sceneIndex?: number;
    clipScope?: PreviewClipScope;
    startFrame?: number;
    endFrame?: number;
    previewShowCaptions?: boolean;
    thumbWidth?: number;
    columns?: number;
    filmstripFrames?: number;
    checkLayoutOverflow?: boolean;
  }): Promise<{
    pngBytes: Uint8Array;
    sceneId: string;
    sceneIndex: number;
    clipScope: PreviewClipScope;
    frameRange: [number, number];
    sampledFrames: number[];
    durationSec: number;
    width: number;
    height: number;
    columns: number;
    rows: number;
    hydrationState: "real" | "mock";
    transitionType?: string;
    layoutIssues?: SceneLayoutIssue[];
  }> {
    const {
      finalIR,
      sceneId,
      sceneIndex,
      clipScope = "scene",
      startFrame,
      endFrame,
      thumbWidth = 360,
      filmstripFrames = 9,
    } = input;

    const plan = resolveClipPlan({
      finalIR,
      sceneId,
      sceneIndex,
      clipScope,
      startFrame,
      endFrame,
    });

    const sourceFps = Math.max(1, finalIR.meta.fps);
    const [from, to] = plan.frameRange;
    const totalSpan = Math.max(1, to - from + 1);
    const targetCount = Math.max(
      2,
      Math.min(16, Math.min(totalSpan, Math.floor(filmstripFrames))),
    );

    const sampledSet = new Set<number>();
    for (let i = 0; i < targetCount; i++) {
      const ratio = targetCount === 1 ? 0 : i / (targetCount - 1);
      sampledSet.add(Math.round(from + ratio * (to - from)));
    }
    const sampledFrames = Array.from(sampledSet).sort((a, b) => a - b);

    const clampedThumbWidth = Math.max(
      160,
      Math.min(finalIR.meta.width, Math.floor(thumbWidth)),
    );
    const scale = Math.max(
      0.1,
      Math.min(1, clampedThumbWidth / Math.max(1, finalIR.meta.width)),
    );
    const actualThumbW = Math.max(1, Math.round(finalIR.meta.width * scale));
    const actualThumbH = Math.max(1, Math.round(finalIR.meta.height * scale));
    const columns = Math.max(
      1,
      Math.min(
        8,
        Math.floor(input.columns ?? Math.min(3, Math.max(1, sampledFrames.length))),
      ),
    );
    const previewShowCaptions =
      input.previewShowCaptions ?? finalIR.meta.burnCaptions;

    const serveUrl = await this.ensureRemotionBundle();
    const loopbackServer = this.startLoopbackMediaServer();
    const tmpDir = path.join(
      os.tmpdir(),
      `ppt2vid-strip-${crypto.randomUUID()}`,
    );
    await mkdir(tmpDir, { recursive: true });

    try {
      const renderIR = rewriteMediaUrlsForRender(
        plan.clipIR,
        `http://127.0.0.1:${loopbackServer.port}`,
      );
      const inputProps = {
        ir: renderIR,
        previewShowCaptions,
        sceneIndexOverride: plan.sceneIndexOverride,
        totalScenesOverride: plan.totalScenesOverride,
        ...(input.checkLayoutOverflow ? { reportLayoutOverflow: true } : {}),
      };

      const tilePaths: string[] = [];
      const labels: string[] = [];
      let latestFindings: LayoutOverflowFinding[] = [];

      for (let i = 0; i < sampledFrames.length; i++) {
        const frameNum = sampledFrames[i]!;
        const outPath = path.join(
          tmpDir,
          `frame_${String(i).padStart(3, "0")}.png`,
        );

        let frameFindings: LayoutOverflowFinding[] = [];
        const attempt = async () => {
          frameFindings = [];
          const browser = await this.getOrCreateBrowser();
          const composition = await selectComposition({
            serveUrl,
            id: "DeckVideo",
            inputProps,
            puppeteerInstance: browser,
          });
          await renderStill({
            composition,
            serveUrl,
            output: outPath,
            frame: frameNum,
            scale,
            imageFormat: "png",
            inputProps,
            puppeteerInstance: browser,
            ...(input.checkLayoutOverflow
              ? {
                  onBrowserLog: (log) => {
                    const parsed = parseOverflowLogLine(log.text);
                    if (parsed) frameFindings = parsed;
                  },
                }
              : {}),
          });
        };

        try {
          await attempt();
        } catch (err) {
          await this.resetBrowser();
          await attempt().catch(() => {
            throw err;
          });
        }

        if (frameFindings.length > 0) {
          latestFindings = frameFindings;
        }
        tilePaths.push(outPath);
        const sec = ((frameNum - from) / sourceFps).toFixed(2);
        const overflowTag =
          i === sampledFrames.length - 1 && latestFindings.length > 0
            ? ` [!OVERFLOW:${latestFindings.length}]`
            : "";
        labels.push(`#f${frameNum} (+${sec}s)${overflowTag}`);
      }

      const sheetOut = path.join(tmpDir, "filmstrip.png");
      const sheetInfo = await composeContactSheetWithFfmpeg({
        tilePaths,
        labels,
        thumbWidth: actualThumbW,
        thumbHeight: actualThumbH,
        columns,
        outputPath: sheetOut,
      });
      const pngBytes = new Uint8Array(await Bun.file(sheetOut).arrayBuffer());
      const layoutIssues: SceneLayoutIssue[] | undefined = input.checkLayoutOverflow
        ? latestFindings.map((f) => ({
            ...f,
            sceneId: plan.sceneId,
            sceneIndex: plan.sceneIndex,
          }))
        : undefined;

      return {
        pngBytes,
        sceneId: plan.sceneId,
        sceneIndex: plan.sceneIndex,
        clipScope,
        frameRange: plan.frameRange,
        sampledFrames,
        durationSec: Math.round((totalSpan / sourceFps) * 100) / 100,
        width: sheetInfo.width,
        height: sheetInfo.height,
        columns,
        rows: sheetInfo.rows,
        hydrationState: plan.hydrationState,
        ...(plan.transitionType ? { transitionType: plan.transitionType } : {}),
        ...(layoutIssues ? { layoutIssues } : {}),
      };
    } finally {
      loopbackServer.stop(true);
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async renderRawVideo(input: {
    finalIR: FinalIR;
    rawMp4Path: string;
    rawAudioPath?: string;
    allowDegraded?: boolean;
    onProgress?: (progress: number, stageMessage: string) => void;
  }): Promise<{ rawMp4Path: string; rawAudioPath?: string }> {
    const { finalIR, rawMp4Path, rawAudioPath, allowDegraded, onProgress } = input;

    const mockScene = finalIR.scenes.find((s) => s.hydrationState !== "real");
    if (mockScene) {
      throw new Error(
        `Cannot render video: scene "${mockScene.id}" is still in "${mockScene.hydrationState}" state`,
      );
    }

    if (!allowDegraded) {
      const degraded = collectDegradedAssets(finalIR.scenes);
      if (degraded.length > 0) {
        throw new NonRetryableError(formatDegradedAssetError(degraded));
      }
    }

    await mkdir(path.dirname(rawMp4Path), { recursive: true });
    if (rawAudioPath) {
      await mkdir(path.dirname(rawAudioPath), { recursive: true });
    }
    onProgress?.(2, "remotion:bundling");
    const serveUrl = await this.ensureRemotionBundle();

    // Ephemeral loopback media server so Chromium fetches local audio/assets reliably
    const loopbackServer = this.startLoopbackMediaServer();

    try {
      const renderIR = rewriteMediaUrlsForRender(
        finalIR,
        `http://127.0.0.1:${loopbackServer.port}`,
      );

      onProgress?.(5, "remotion:selecting");
      const composition = await selectComposition({
        serveUrl,
        id: "DeckVideo",
        inputProps: {
          ir: renderIR,
          previewShowCaptions: false,
        },
      });

      const totalFrames = composition.durationInFrames;
      const chunkPlan = resolveRenderChunkPlan({
        totalFrames,
        configuredChunks: this.config.renderChunkCount,
        frameConcurrency: this.config.renderFrameConcurrency,
        minFramesPerChunk: this.config.renderMinFramesPerChunk,
        maxCpus: Math.max(1, os.availableParallelism()),
      });

      const renderStartMs = Date.now();
      logger.info("renderRawVideo started", {
        stage: "render",
        chunks: chunkPlan.ranges.length,
        concurrency: chunkPlan.perChunkConcurrency,
        x264Preset: this.config.renderX264Preset,
        totalFrames,
      });

      let concatDurationMs: number | undefined;

      if (chunkPlan.ranges.length <= 1) {
        await renderMedia({
          composition,
          serveUrl,
          codec: "h264",
          pixelFormat: "yuv420p",
          x264Preset: this.config.renderX264Preset,
          audioCodec: rawAudioPath ? "pcm-16" : "aac",
          sampleRate: 48000,
          enforceAudioTrack: true,
          concurrency: chunkPlan.perChunkConcurrency,
          outputLocation: rawMp4Path,
          ...(rawAudioPath ? { separateAudioTo: rawAudioPath } : {}),
          overwrite: true,
          inputProps: {
            ir: renderIR,
            previewShowCaptions: false,
          },
          onProgress: ({ progress }) => {
            const mapped = Math.min(85, Math.max(5, Math.round(5 + progress * 80)));
            onProgress?.(mapped, `remotion:${Math.round(progress * 100)}%`);
          },
        });
      } else {
        const shardsDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-shards-"));
        try {
          const { cancelSignal, cancel } = makeCancelSignal();
          const chunkLengths = chunkPlan.ranges.map(([s, e]) => e - s + 1);
          const chunkProgress = chunkPlan.ranges.map(() => 0);
          let lastMapped = 5;

          const videoPaths: string[] = [];
          const audioPaths: string[] = [];

          await Promise.all(
            chunkPlan.ranges.map(async (range, idx) => {
              const suffix = String(idx).padStart(3, "0");
              const chunkMp4Path = path.join(shardsDir, `chunk_${suffix}.mp4`);
              const chunkWavPath = path.join(shardsDir, `chunk_${suffix}.wav`);
              videoPaths[idx] = chunkMp4Path;
              audioPaths[idx] = chunkWavPath;

              try {
                await renderMedia({
                  composition,
                  serveUrl,
                  codec: "h264",
                  pixelFormat: "yuv420p",
                  x264Preset: this.config.renderX264Preset,
                  audioCodec: "pcm-16",
                  sampleRate: 48000,
                  enforceAudioTrack: true,
                  frameRange: range,
                  concurrency: chunkPlan.perChunkConcurrency,
                  outputLocation: chunkMp4Path,
                  separateAudioTo: chunkWavPath,
                  overwrite: true,
                  inputProps: {
                    ir: renderIR,
                    previewShowCaptions: false,
                  },
                  cancelSignal,
                  onProgress: ({ progress }) => {
                    chunkProgress[idx] = progress;
                    let completedWeighted = 0;
                    for (let j = 0; j < chunkPlan.ranges.length; j++) {
                      completedWeighted += chunkProgress[j]! * chunkLengths[j]!;
                    }
                    const agg = Math.max(
                      0,
                      Math.min(1, completedWeighted / Math.max(1, totalFrames)),
                    );
                    const mapped = Math.min(
                      83,
                      Math.max(5, Math.round(5 + agg * 78)),
                    );
                    if (mapped > lastMapped) {
                      lastMapped = mapped;
                      onProgress?.(mapped, `remotion:${Math.round(agg * 100)}%`);
                    }
                  },
                });
              } catch (err) {
                cancel();
                throw err;
              }
            }),
          );

          onProgress?.(84, "remotion:concat");
          const concatStartMs = Date.now();
          if (rawAudioPath) {
            await Promise.all([
              concatStreamCopyShards({
                filePaths: videoPaths,
                outputPath: rawMp4Path,
                listFilePath: path.join(shardsDir, "video-list.txt"),
                codecFlag: "-c:v",
              }),
              concatStreamCopyShards({
                filePaths: audioPaths,
                outputPath: rawAudioPath,
                listFilePath: path.join(shardsDir, "audio-list.txt"),
                codecFlag: "-c:a",
              }),
            ]);
          } else {
            await concatVideoAndAudioShards({
              videoPaths,
              audioPaths,
              outputPath: rawMp4Path,
              workDir: shardsDir,
            });
          }
          concatDurationMs = Date.now() - concatStartMs;
          onProgress?.(85, "remotion:100%");
        } finally {
          await rm(shardsDir, { recursive: true, force: true }).catch(
            () => undefined,
          );
        }
      }

      logger.info("renderRawVideo completed", {
        stage: "render",
        chunks: chunkPlan.ranges.length,
        concurrency: chunkPlan.perChunkConcurrency,
        x264Preset: this.config.renderX264Preset,
        totalFrames,
        durationMs: Date.now() - renderStartMs,
        ...(concatDurationMs !== undefined ? { concatDurationMs } : {}),
        ...(rawAudioPath ? { separateRawAudio: true } : {}),
      });

      return rawAudioPath ? { rawMp4Path, rawAudioPath } : { rawMp4Path };
    } finally {
      loopbackServer.stop(true);
    }
  }

  async renderProject(input: {
    projectSlug: string;
    finalIR: FinalIR;
    projectTitle?: string;
    version?: number;
    outputMp4Path?: string;
    outputSrtPath?: string;
    allowDegraded?: boolean;
    onProgress?: (progress: number, stageMessage: string) => void;
  }): Promise<{
    outputMp4Path: string;
    outputSrtPath: string;
    usedBgm: boolean;
    version: number;
  }> {
    const version =
      input.version !== undefined
        ? Math.max(1, Math.floor(input.version))
        : (await this.workspace.getMaxOutputVersion(input.projectSlug)) + 1;

    const versionedPaths = this.workspace.getVersionedOutputPaths(
      input.projectSlug,
      {
        title:
          input.finalIR.meta.title || input.projectTitle || input.projectSlug,
        version,
        width: input.finalIR.meta.width,
        height: input.finalIR.meta.height,
      },
    );

    const outputMp4Path = input.outputMp4Path ?? versionedPaths.outputMp4;
    const outputSrtPath =
      input.outputSrtPath ??
      (input.outputMp4Path
        ? input.outputMp4Path.replace(/\.mp4$/i, "") + ".srt"
        : versionedPaths.outputSrt);

    const rawId = crypto.randomUUID();
    const rawMp4Path = path.join(
      path.dirname(outputMp4Path),
      `.raw.${rawId}.mp4`,
    );
    const rawAudioPath = path.join(
      path.dirname(outputMp4Path),
      `.raw.${rawId}.wav`,
    );

    let raw: { rawMp4Path: string; rawAudioPath?: string };
    try {
      raw = await this.renderRawVideo({
        finalIR: input.finalIR,
        rawMp4Path,
        rawAudioPath,
        allowDegraded: input.allowDegraded,
        onProgress: input.onProgress,
      });
    } catch (err) {
      await rm(rawMp4Path, { force: true }).catch(() => undefined);
      await rm(rawAudioPath, { force: true }).catch(() => undefined);
      throw err;
    }

    const subPaths = this.workspace.getProjectSubPaths(input.projectSlug);
    const safeDigestTitle = sanitizeOutputProjectName(
      input.finalIR.meta.title || input.projectTitle || input.projectSlug,
    );
    const outputDigestPath = path.join(subPaths.outputDir, `${safeDigestTitle}.md`);
    const post = await postProcessVideo({
      finalIR: input.finalIR,
      rawMp4Path: raw.rawMp4Path,
      rawAudioPath: raw.rawAudioPath,
      outputMp4Path,
      outputSrtPath,
      outputDigestPath,
      workspace: this.workspace,
      onProgress: input.onProgress,
    });

    return {
      ...post,
      version,
    };
  }
}

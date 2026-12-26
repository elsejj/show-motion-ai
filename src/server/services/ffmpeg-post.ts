import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { FinalIR } from "../../shared/ir/types";
import { generateSRT } from "../../shared/narration/srt";
import { logger } from "../utils/logger";
import { resolvePackagePath } from "../utils/package-root";
import type { WorkspaceService } from "./workspace-service";

export interface MediaProbeInfo {
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  pixelFormat?: string;
  audioCodec?: string;
  audioSampleRate?: number;
  audioChannels?: number;
}

export async function checkFfmpegAvailable(): Promise<{
  available: boolean;
  version?: string;
}> {
  try {
    const proc = Bun.spawn(["ffmpeg", "-version"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      proc.exited,
    ]);
    if (exitCode !== 0) return { available: false };
    return {
      available: true,
      version: stdout.split(/\r?\n/)[0]?.trim(),
    };
  } catch {
    return { available: false };
  }
}

export async function probeMediaInfo(filePath: string): Promise<MediaProbeInfo> {
  const proc = Bun.spawn(
    [
      "ffprobe",
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`ffprobe failed (${exitCode}): ${stderr.trim()}`);
  }

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      pix_fmt?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      sample_rate?: string;
      channels?: number;
      duration?: string;
    }>;
  };

  const vStream = parsed.streams?.find((s) => s.codec_type === "video");
  const aStream = parsed.streams?.find((s) => s.codec_type === "audio");

  let fps: number | undefined;
  const rateStr = vStream?.avg_frame_rate ?? vStream?.r_frame_rate;
  if (rateStr && rateStr.includes("/")) {
    const [numStr, denStr] = rateStr.split("/");
    const num = Number(numStr);
    const den = Number(denStr);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      fps = Math.round((num / den) * 100) / 100;
    }
  }

  const durationSec = Number(
    parsed.format?.duration ?? vStream?.duration ?? aStream?.duration ?? 0,
  );

  return {
    durationSec: Number.isFinite(durationSec) ? durationSec : 0,
    hasVideo: Boolean(vStream),
    hasAudio: Boolean(aStream),
    width: vStream?.width,
    height: vStream?.height,
    fps,
    videoCodec: vStream?.codec_name,
    pixelFormat: vStream?.pix_fmt,
    audioCodec: aStream?.codec_name,
    audioSampleRate: aStream?.sample_rate
      ? Number.parseInt(aStream.sample_rate, 10)
      : undefined,
    audioChannels: aStream?.channels,
  };
}

export async function resolveBgmFilePath(
  bgmTrack: string | undefined,
  workspace: WorkspaceService,
  assetsBgmDir = resolvePackagePath("assets", "bgm"),
): Promise<string | null> {
  if (!bgmTrack || bgmTrack.trim() === "") return null;
  const trimmed = bgmTrack.trim();
  if (trimmed.includes("\0") || trimmed.split(/[/\\]+/).includes("..")) {
    logger.warn("Rejected unsafe bgmTrack path, degrading to voice-only mix", {
      stage: "ffmpeg-post",
      bgmTrack: trimmed,
    });
    return null;
  }

  const candidates: string[] = [];
  const bgmRoot = path.resolve(assetsBgmDir);
  const inAssets = path.resolve(bgmRoot, trimmed);
  if (inAssets === bgmRoot || inAssets.startsWith(bgmRoot + path.sep)) {
    candidates.push(inAssets);
  }
  try {
    candidates.push(await workspace.resolveSafeWorkspacePath(trimmed));
  } catch {
    // Not a workspace-relative path
  }

  for (const candidate of candidates) {
    const f = Bun.file(candidate);
    if (!(await f.exists())) continue;
    try {
      const info = await probeMediaInfo(candidate);
      if (info.hasAudio && info.durationSec > 0) {
        return candidate;
      }
    } catch {
      // Corrupt BGM file; try next candidate or degrade
    }
  }

  logger.warn("BGM file missing or unreadable, degrading to voice-only mix", {
    stage: "ffmpeg-post",
    bgmTrack: trimmed,
  });
  return null;
}

export interface BgmTimelineSegment {
  track: string | null;
  startSec: number;
  endSec: number;
  volumeDb: number;
}

function normalizeBgmTrackName(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "none") return null;
  return trimmed;
}

function clampBgmVolumeDb(raw: number | undefined): number {
  const val = raw ?? -18;
  return Number.isFinite(val) ? Math.max(-36, Math.min(-6, val)) : -18;
}

export function planBgmSegments(
  finalIR: FinalIR,
  totalDurationSec?: number,
): BgmTimelineSegment[] {
  const fps = Math.max(1, finalIR.meta.fps || 30);
  const derivedTotal =
    totalDurationSec ?? finalIR.meta.totalDurationInFrames / fps;
  const safeTotal = Math.max(0.1, derivedTotal);

  if (finalIR.scenes.length === 0) {
    const track = normalizeBgmTrackName(finalIR.meta.bgmTrack);
    return [
      {
        track,
        startSec: 0,
        endSec: safeTotal,
        volumeDb: clampBgmVolumeDb(finalIR.meta.bgmVolumeDb),
      },
    ];
  }

  let currentTrack = normalizeBgmTrackName(finalIR.meta.bgmTrack);
  let currentVolDb = clampBgmVolumeDb(finalIR.meta.bgmVolumeDb);
  const segments: BgmTimelineSegment[] = [];

  for (let i = 0; i < finalIR.scenes.length; i++) {
    const scene = finalIR.scenes[i]!;
    if (scene.bgmTrack !== undefined) {
      currentTrack = normalizeBgmTrackName(scene.bgmTrack);
    }
    if (scene.bgmVolumeDb !== undefined) {
      currentVolDb = clampBgmVolumeDb(scene.bgmVolumeDb);
    }

    const startSec = i === 0 ? 0 : Math.max(0, scene.startFrame / fps);
    const endSec =
      i === finalIR.scenes.length - 1
        ? safeTotal
        : Math.min(safeTotal, (scene.startFrame + scene.durationInFrames) / fps);

    const prev = segments.at(-1);
    if (prev && prev.track === currentTrack && prev.volumeDb === currentVolDb) {
      prev.endSec = Math.max(prev.endSec, endSec);
    } else if (endSec > startSec) {
      if (prev && prev.endSec > startSec) {
        prev.endSec = startSec;
      }
      segments.push({
        track: currentTrack,
        startSec,
        endSec,
        volumeDb: currentVolDb,
      });
    }
  }

  return segments;
}

export interface PostProcessInput {
  finalIR: FinalIR;
  rawMp4Path: string;
  rawAudioPath?: string;
  outputMp4Path: string;
  outputSrtPath: string;
  workspace: WorkspaceService;
  assetsBgmDir?: string;
  onProgress?: (progress: number, stageMessage: string) => void;
}

export async function postProcessVideo(
  input: PostProcessInput,
): Promise<{ outputMp4Path: string; outputSrtPath: string; usedBgm: boolean }> {
  const {
    finalIR,
    rawMp4Path,
    rawAudioPath,
    outputMp4Path,
    outputSrtPath,
    workspace,
    assetsBgmDir,
    onProgress,
  } = input;

  await mkdir(path.dirname(outputMp4Path), { recursive: true });
  await mkdir(path.dirname(outputSrtPath), { recursive: true });

  const tmpFinalMp4 = path.join(
    path.dirname(outputMp4Path),
    `.final.${crypto.randomUUID()}.mp4`,
  );

  try {
    onProgress?.(88, "ffmpeg:mixing");

    const rawInfo = await probeMediaInfo(rawMp4Path);
    const audioInfo = rawAudioPath
      ? await probeMediaInfo(rawAudioPath)
      : undefined;
    const hasAudio = rawAudioPath ? Boolean(audioInfo?.hasAudio) : rawInfo.hasAudio;
    const durationSec = Math.max(
      0.5,
      rawInfo.durationSec ||
        audioInfo?.durationSec ||
        finalIR.meta.totalDurationInFrames / Math.max(1, finalIR.meta.fps),
    );

    const plannedSegments = planBgmSegments(finalIR, durationSec);
    const resolvedPathCache = new Map<string, string | null>();
    const activeSegments: Array<{
      bgmPath: string;
      startSec: number;
      endSec: number;
      volumeDb: number;
    }> = [];

    for (const seg of plannedSegments) {
      if (!seg.track || seg.endSec - seg.startSec < 0.05) continue;
      let resolved = resolvedPathCache.get(seg.track);
      if (resolved === undefined) {
        resolved = await resolveBgmFilePath(seg.track, workspace, assetsBgmDir);
        resolvedPathCache.set(seg.track, resolved);
      }
      if (resolved) {
        activeSegments.push({
          bgmPath: resolved,
          startSec: seg.startSec,
          endSec: seg.endSec,
          volumeDb: seg.volumeDb,
        });
      }
    }

    let usedBgm = false;
    let ffmpegArgs: string[];

    if (activeSegments.length > 0 && hasAudio) {
      usedBgm = true;
      const voiceInputIdx = rawAudioPath ? 1 : 0;
      const firstBgmInputIdx = rawAudioPath ? 2 : 1;

      const singleFullTrack =
        activeSegments.length === 1 &&
        activeSegments[0]!.startSec <= 0.05 &&
        activeSegments[0]!.endSec >= durationSec - 0.15;

      if (singleFullTrack) {
        const only = activeSegments[0]!;
        const bgmVolDb = only.volumeDb;
        const fadeIn = Math.min(1.0, durationSec / 3);
        const fadeOut = Math.min(2.0, durationSec / 2);
        const fadeOutStart = Math.max(0, durationSec - fadeOut);

        const filterComplex = [
          `[${voiceInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit=2[voice_sc][voice_mix]`,
          `[${firstBgmInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${bgmVolDb}dB,afade=t=in:st=0:d=${fadeIn.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}[bgm_pre]`,
          "[bgm_pre][voice_sc]sidechaincompress=threshold=0.02:ratio=6:attack=80:release=450[bgm_ducked]",
          "[voice_mix][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
        ].join(";");

        ffmpegArgs = [
          "ffmpeg",
          "-y",
          "-i",
          rawMp4Path,
          ...(rawAudioPath ? ["-i", rawAudioPath] : []),
          "-stream_loop",
          "-1",
          "-i",
          only.bgmPath,
          "-filter_complex",
          filterComplex,
          "-map",
          "0:v",
          "-map",
          "[aout]",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-movflags",
          "+faststart",
          tmpFinalMp4,
        ];
      } else {
        // Multi-segment or partial BGM with smooth crossfades and exact timeline alignment
        const uniquePaths: string[] = [];
        const pathToInputIdx = new Map<string, number>();
        const inputUseCounts = new Map<number, number>();
        const segInputIdx: number[] = [];

        for (const seg of activeSegments) {
          let inIdx = pathToInputIdx.get(seg.bgmPath);
          if (inIdx === undefined) {
            inIdx = firstBgmInputIdx + uniquePaths.length;
            uniquePaths.push(seg.bgmPath);
            pathToInputIdx.set(seg.bgmPath, inIdx);
          }
          segInputIdx.push(inIdx);
          inputUseCounts.set(inIdx, (inputUseCounts.get(inIdx) ?? 0) + 1);
        }

        const filterParts: string[] = [
          `[${voiceInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit=2[voice_sc][voice_mix]`,
        ];

        const inputSplitCounters = new Map<number, number>();
        for (const [inIdx, count] of inputUseCounts.entries()) {
          if (count > 1) {
            const splitLabels = Array.from(
              { length: count },
              (_, k) => `[bin${inIdx}_${k}]`,
            ).join("");
            filterParts.push(`[${inIdx}:a]asplit=${count}${splitLabels}`);
            inputSplitCounters.set(inIdx, 0);
          }
        }

        const segLabels: string[] = [];
        for (let k = 0; k < activeSegments.length; k++) {
          const seg = activeSegments[k]!;
          const inIdx = segInputIdx[k]!;
          const totalUses = inputUseCounts.get(inIdx) ?? 1;
          let srcLabel: string;
          if (totalUses > 1) {
            const useIdx = inputSplitCounters.get(inIdx) ?? 0;
            inputSplitCounters.set(inIdx, useIdx + 1);
            srcLabel = `[bin${inIdx}_${useIdx}]`;
          } else {
            srcLabel = `[${inIdx}:a]`;
          }

          const prev = k > 0 ? activeSegments[k - 1] : undefined;
          const next = k < activeSegments.length - 1 ? activeSegments[k + 1] : undefined;
          const overlapIn = prev && Math.abs(prev.endSec - seg.startSec) < 0.05 ? 0.6 : 0;
          const overlapOut = next && Math.abs(next.startSec - seg.endSec) < 0.05 ? 0.6 : 0;

          const extStart = Math.max(0, seg.startSec - overlapIn);
          const extEnd = Math.min(durationSec, seg.endSec + overlapOut);
          const segDur = Math.max(0.1, extEnd - extStart);
          const fadeIn = Math.min(1.2, segDur / 3);
          const fadeOut = Math.min(1.5, segDur / 3);
          const fadeOutStart = Math.max(0, segDur - fadeOut);
          const delayMs = Math.round(extStart * 1000);
          const outLabel = `[bseg${k}]`;
          segLabels.push(outLabel);

          const chain = [
            `${srcLabel}aformat=sample_rates=48000:channel_layouts=stereo`,
            `atrim=0:${segDur.toFixed(3)}`,
            "asetpts=PTS-STARTPTS",
            `volume=${seg.volumeDb}dB`,
            `afade=t=in:st=0:d=${fadeIn.toFixed(3)}`,
            `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}`,
            ...(delayMs > 0 ? [`adelay=${delayMs}|${delayMs}`] : []),
          ].join(",");
          filterParts.push(`${chain}${outLabel}`);
        }

        if (segLabels.length === 1) {
          filterParts.push(
            `${segLabels[0]}atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS[bgm_pre]`,
          );
        } else {
          filterParts.push(
            `${segLabels.join("")}amix=inputs=${segLabels.length}:duration=longest:dropout_transition=0:normalize=0,atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS[bgm_pre]`,
          );
        }

        filterParts.push(
          "[bgm_pre][voice_sc]sidechaincompress=threshold=0.02:ratio=6:attack=80:release=450[bgm_ducked]",
          "[voice_mix][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
        );

        ffmpegArgs = [
          "ffmpeg",
          "-y",
          "-i",
          rawMp4Path,
          ...(rawAudioPath ? ["-i", rawAudioPath] : []),
          ...uniquePaths.flatMap((p) => ["-stream_loop", "-1", "-i", p]),
          "-filter_complex",
          filterParts.join(";"),
          "-map",
          "0:v",
          "-map",
          "[aout]",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-movflags",
          "+faststart",
          tmpFinalMp4,
        ];
      }
    } else if (hasAudio) {
      if (rawAudioPath) {
        ffmpegArgs = [
          "ffmpeg",
          "-y",
          "-i",
          rawMp4Path,
          "-i",
          rawAudioPath,
          "-filter_complex",
          "[1:a]aformat=sample_rates=48000:channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11[aout]",
          "-map",
          "0:v",
          "-map",
          "[aout]",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-movflags",
          "+faststart",
          tmpFinalMp4,
        ];
      } else {
        ffmpegArgs = [
          "ffmpeg",
          "-y",
          "-i",
          rawMp4Path,
          "-af",
          "aformat=sample_rates=48000:channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-ar",
          "48000",
          "-ac",
          "2",
          "-movflags",
          "+faststart",
          tmpFinalMp4,
        ];
      }
    } else {
      ffmpegArgs = [
        "ffmpeg",
        "-y",
        "-i",
        rawMp4Path,
        "-c:v",
        "copy",
        "-movflags",
        "+faststart",
        tmpFinalMp4,
      ];
    }

    const proc = Bun.spawn(ffmpegArgs, {
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stderr, exitCode] = await Promise.all([
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    if (exitCode !== 0) {
      throw new Error(`ffmpeg post-processing failed (${exitCode}): ${stderr}`);
    }

    await rename(tmpFinalMp4, outputMp4Path);

    onProgress?.(96, "ffmpeg:srt");
    const srtContent = generateSRT(finalIR);
    await workspace.atomicWriteText(outputSrtPath, srtContent);

    onProgress?.(100, "completed");
    return {
      outputMp4Path,
      outputSrtPath,
      usedBgm,
    };
  } finally {
    await rm(tmpFinalMp4, { force: true }).catch(() => undefined);
    await rm(rawMp4Path, { force: true }).catch(() => undefined);
    if (rawAudioPath) {
      await rm(rawAudioPath, { force: true }).catch(() => undefined);
    }
  }
}

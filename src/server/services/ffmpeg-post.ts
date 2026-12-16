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

    const bgmPath = await resolveBgmFilePath(
      finalIR.meta.bgmTrack,
      workspace,
      assetsBgmDir,
    );

    let ffmpegArgs: string[];
    if (bgmPath && hasAudio) {
      const bgmVolDb = Math.max(
        -36,
        Math.min(-6, finalIR.meta.bgmVolumeDb ?? -18),
      );
      const fadeIn = Math.min(1.0, durationSec / 3);
      const fadeOut = Math.min(2.0, durationSec / 2);
      const fadeOutStart = Math.max(0, durationSec - fadeOut);

      const voiceInputIdx = rawAudioPath ? 1 : 0;
      const bgmInputIdx = rawAudioPath ? 2 : 1;

      const filterComplex = [
        `[${voiceInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit=2[voice_sc][voice_mix]`,
        `[${bgmInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${bgmVolDb}dB,afade=t=in:st=0:d=${fadeIn.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}[bgm_pre]`,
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
        bgmPath,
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
      usedBgm: Boolean(bgmPath && hasAudio),
    };
  } finally {
    await rm(tmpFinalMp4, { force: true }).catch(() => undefined);
    await rm(rawMp4Path, { force: true }).catch(() => undefined);
    if (rawAudioPath) {
      await rm(rawAudioPath, { force: true }).catch(() => undefined);
    }
  }
}

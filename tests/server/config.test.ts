import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  computeDefaultRenderChunkCount,
  computeDefaultRenderFrameConcurrency,
  loadConfig,
} from "../../src/server/config";
import { serveSafeMediaRequest } from "../../src/server/routes/static-media";
import {
  postProcessVideo,
  probeMediaInfo,
} from "../../src/server/services/ffmpeg-post";
import { resolveRenderChunkPlan } from "../../src/server/services/render-service";
import { WorkspaceService } from "../../src/server/services/workspace-service";
import { mockHydrate } from "../../src/shared/hydration/mock-hydrator";
import { createDefaultMeta, createDefaultScene } from "../../src/shared/ir/defaults";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

describe("render config & static media caching", () => {
  test("computeDefaultRenderFrameConcurrency scales with CPU count and caps at 12", () => {
    expect(computeDefaultRenderFrameConcurrency(1)).toBe(1);
    expect(computeDefaultRenderFrameConcurrency(2)).toBe(2);
    expect(computeDefaultRenderFrameConcurrency(4)).toBe(2);
    expect(computeDefaultRenderFrameConcurrency(8)).toBe(4);
    expect(computeDefaultRenderFrameConcurrency(16)).toBe(8);
    expect(computeDefaultRenderFrameConcurrency(24)).toBe(12);
    expect(computeDefaultRenderFrameConcurrency(64)).toBe(12);
  });

  test("loadConfig resolves renderFrameConcurrency and renderX264Preset with clamping and fallback", () => {
    const maxCpus = Math.max(1, os.availableParallelism());

    const defaults = loadConfig({});
    expect(defaults.renderFrameConcurrency).toBe(
      computeDefaultRenderFrameConcurrency(maxCpus),
    );
    expect(defaults.renderX264Preset).toBe("faster");

    const explicit = loadConfig({
      RENDER_FRAME_CONCURRENCY: "1",
      RENDER_X264_PRESET: "veryfast",
    });
    expect(explicit.renderFrameConcurrency).toBe(1);
    expect(explicit.renderX264Preset).toBe("veryfast");

    const medium = loadConfig({
      RENDER_X264_PRESET: "medium",
    });
    expect(medium.renderX264Preset).toBe("medium");

    const oversized = loadConfig({
      RENDER_FRAME_CONCURRENCY: "9999",
      RENDER_X264_PRESET: "not-a-preset",
    });
    expect(oversized.renderFrameConcurrency).toBe(maxCpus);
    expect(oversized.renderX264Preset).toBe("faster");
    expect(defaults.renderChunkCount).toBe(
      computeDefaultRenderChunkCount(maxCpus),
    );
    expect(defaults.renderMinFramesPerChunk).toBe(300);

    const chunkOverrides = loadConfig({
      RENDER_CHUNK_COUNT: "99",
      RENDER_MIN_FRAMES_PER_CHUNK: "500",
    });
    expect(chunkOverrides.renderChunkCount).toBe(Math.min(8, maxCpus));
    expect(chunkOverrides.renderMinFramesPerChunk).toBe(500);
  });

  test("computeDefaultRenderChunkCount scales cleanly across CPU tiers", () => {
    expect(computeDefaultRenderChunkCount(1)).toBe(1);
    expect(computeDefaultRenderChunkCount(4)).toBe(1);
    expect(computeDefaultRenderChunkCount(7)).toBe(1);
    expect(computeDefaultRenderChunkCount(8)).toBe(2);
    expect(computeDefaultRenderChunkCount(15)).toBe(2);
    expect(computeDefaultRenderChunkCount(16)).toBe(3);
    expect(computeDefaultRenderChunkCount(23)).toBe(3);
    expect(computeDefaultRenderChunkCount(24)).toBe(4);
    expect(computeDefaultRenderChunkCount(64)).toBe(4);
  });

  test("resolveRenderChunkPlan partitions long videos evenly and collapses short videos", () => {
    const singleConfigured = resolveRenderChunkPlan({
      totalFrames: 8018,
      configuredChunks: 1,
      frameConcurrency: 12,
      minFramesPerChunk: 300,
      maxCpus: 24,
    });
    expect(singleConfigured).toEqual({
      ranges: [[0, 8017]],
      perChunkConcurrency: 12,
    });

    const shortCollapsed = resolveRenderChunkPlan({
      totalFrames: 450,
      configuredChunks: 4,
      frameConcurrency: 12,
      minFramesPerChunk: 300,
      maxCpus: 24,
    });
    expect(shortCollapsed).toEqual({
      ranges: [[0, 449]],
      perChunkConcurrency: 12,
    });

    const fourChunks = resolveRenderChunkPlan({
      totalFrames: 8018,
      configuredChunks: 4,
      frameConcurrency: 12,
      minFramesPerChunk: 300,
      maxCpus: 24,
    });
    expect(fourChunks).toEqual({
      ranges: [
        [0, 2004],
        [2005, 4009],
        [4010, 6013],
        [6014, 8017],
      ],
      perChunkConcurrency: 6,
    });

    const lowFrameConc = resolveRenderChunkPlan({
      totalFrames: 8018,
      configuredChunks: 4,
      frameConcurrency: 2,
      minFramesPerChunk: 300,
      maxCpus: 24,
    });
    expect(lowFrameConc.ranges).toHaveLength(4);
    expect(lowFrameConc.perChunkConcurrency).toBe(2);
  });

  test("serveSafeMediaRequest defaults to no-store and supports cacheControl override", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-media-cache-"));
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }));

    const workspace = new WorkspaceService(tmpDir);
    await workspace.ensureInitialized();
    const targetFile = path.join(workspace.projectsDir, "sample.txt");
    await workspace.atomicWriteText(targetFile, "hello-remotion-media");

    const defaultRes = await serveSafeMediaRequest(
      workspace,
      "projects/sample.txt",
      new Request("http://127.0.0.1/api/media/projects/sample.txt"),
    );
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.headers.get("Cache-Control")).toBe("no-store");

    const cachedRes = await serveSafeMediaRequest(
      workspace,
      "projects/sample.txt",
      new Request("http://127.0.0.1/api/media/projects/sample.txt"),
      { cacheControl: "private, max-age=3600" },
    );
    expect(cachedRes.status).toBe(200);
    expect(cachedRes.headers.get("Cache-Control")).toBe("private, max-age=3600");

    const rangeRes = await serveSafeMediaRequest(
      workspace,
      "projects/sample.txt",
      new Request("http://127.0.0.1/api/media/projects/sample.txt", {
        headers: { range: "bytes=0-4" },
      }),
      { cacheControl: "private, max-age=3600" },
    );
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("Cache-Control")).toBe("private, max-age=3600");
  });

  test("postProcessVideo supports separate lossless rawAudioPath with BGM and voice-only fallback, cleaning up temp inputs", async () => {
    const createTinyVideoAndWav = async (dir: string, tag: string) => {
      const videoPath = path.join(dir, `${tag}.mp4`);
      const wavPath = path.join(dir, `${tag}.wav`);
      const vProc = Bun.spawn(
        [
          "ffmpeg",
          "-y",
          "-f",
          "lavfi",
          "-i",
          "color=c=#0f172a:s=160x90:r=30:d=0.5",
          "-an",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          videoPath,
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      const aProc = Bun.spawn(
        [
          "ffmpeg",
          "-y",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:sample_rate=48000:duration=0.5",
          "-ac",
          "2",
          "-c:a",
          "pcm_s16le",
          wavPath,
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      expect(await vProc.exited).toBe(0);
      expect(await aProc.exited).toBe(0);
      return { videoPath, wavPath };
    };

    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-raw-audio-"));
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }));
    const workspace = new WorkspaceService(tmpDir);
    await workspace.ensureInitialized();

    const withBgmIR = mockHydrate({
      schemaVersion: "1.0",
      meta: createDefaultMeta({
        title: "Separate Audio With BGM",
        bgmTrack: "ambient-tech.mp3",
      }),
      scenes: [createDefaultScene("cover", "s1")],
    });
    const bgmInputs = await createTinyVideoAndWav(tmpDir, "with-bgm");
    const outBgmMp4 = path.join(tmpDir, "out-bgm.mp4");
    const outBgmSrt = path.join(tmpDir, "out-bgm.srt");

    const bgmRes = await postProcessVideo({
      finalIR: withBgmIR,
      rawMp4Path: bgmInputs.videoPath,
      rawAudioPath: bgmInputs.wavPath,
      outputMp4Path: outBgmMp4,
      outputSrtPath: outBgmSrt,
      workspace,
    });
    expect(bgmRes.usedBgm).toBe(true);
    expect(await Bun.file(bgmInputs.videoPath).exists()).toBe(false);
    expect(await Bun.file(bgmInputs.wavPath).exists()).toBe(false);
    const bgmInfo = await probeMediaInfo(outBgmMp4);
    expect(bgmInfo.hasVideo).toBe(true);
    expect(bgmInfo.hasAudio).toBe(true);
    expect(bgmInfo.audioCodec).toBe("aac");
    expect(bgmInfo.audioSampleRate).toBe(48000);
    expect(bgmInfo.audioChannels).toBe(2);

    const noBgmIR = mockHydrate({
      schemaVersion: "1.0",
      meta: createDefaultMeta({
        title: "Separate Audio Voice Only",
        bgmTrack: "missing-bgm-file.mp3",
      }),
      scenes: [createDefaultScene("cover", "s1")],
    });
    const voiceInputs = await createTinyVideoAndWav(tmpDir, "voice-only");
    const outVoiceMp4 = path.join(tmpDir, "out-voice.mp4");
    const outVoiceSrt = path.join(tmpDir, "out-voice.srt");

    const voiceRes = await postProcessVideo({
      finalIR: noBgmIR,
      rawMp4Path: voiceInputs.videoPath,
      rawAudioPath: voiceInputs.wavPath,
      outputMp4Path: outVoiceMp4,
      outputSrtPath: outVoiceSrt,
      workspace,
    });
    expect(voiceRes.usedBgm).toBe(false);
    expect(await Bun.file(voiceInputs.videoPath).exists()).toBe(false);
    expect(await Bun.file(voiceInputs.wavPath).exists()).toBe(false);
    const voiceInfo = await probeMediaInfo(outVoiceMp4);
    expect(voiceInfo.hasVideo).toBe(true);
    expect(voiceInfo.hasAudio).toBe(true);
    expect(voiceInfo.audioCodec).toBe("aac");
    expect(voiceInfo.audioSampleRate).toBe(48000);
    expect(voiceInfo.audioChannels).toBe(2);
  });
});

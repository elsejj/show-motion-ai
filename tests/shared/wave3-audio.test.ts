import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  planBgmSegments,
  postProcessVideo,
  probeMediaInfo,
} from "../../src/server/services/ffmpeg-post";
import { WorkspaceService } from "../../src/server/services/workspace-service";
import {
  createSilencePcm16,
  encodePcm16ToWav,
  normalizePcm16Rms,
  resamplePcm16Mono,
} from "../../src/server/utils/wav";
import { mockHydrate } from "../../src/shared/hydration/mock-hydrator";
import { createDefaultMeta, createDefaultScene } from "../../src/shared/ir/defaults";

function makeSinePcm16(freq: number, sr: number, durationSec: number, amp: number): Uint8Array {
  const n = Math.round(sr * durationSec);
  const out = new Uint8Array(n * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < n; i++) {
    const s = Math.sin((2 * Math.PI * freq * i) / sr) * amp;
    view.setInt16(i * 2, Math.round(s * 32767), true);
  }
  return out;
}

function measureRms(pcm: Uint8Array): number {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const n = Math.floor(pcm.byteLength / 2);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const s = view.getInt16(i * 2, true) / 32768;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / Math.max(1, n));
}

describe("WAV loudness normalization and resampling", () => {
  test("normalizePcm16Rms equalizes quiet and loud speakers safely while keeping silence untouched", () => {
    const quiet = makeSinePcm16(440, 48000, 0.2, 0.05);
    const loud = makeSinePcm16(440, 48000, 0.2, 0.85);
    const silence = createSilencePcm16(100, 48000, 1);

    const nQuiet = normalizePcm16Rms(quiet);
    const nLoud = normalizePcm16Rms(loud);
    const nSilence = normalizePcm16Rms(silence);

    expect(Math.abs(measureRms(nQuiet) - measureRms(nLoud))).toBeLessThan(0.02);
    expect(measureRms(nSilence)).toBe(0);
  });

  test("resamplePcm16Mono converts sample rate preserving duration", () => {
    const src = makeSinePcm16(440, 24000, 0.5, 0.4);
    const dst = resamplePcm16Mono(src, 24000, 48000);
    expect(dst.byteLength).toBe(src.byteLength * 2);
  });
});

describe("Per-scene BGM planning and FFmpeg multi-segment mixing", () => {
  test("planBgmSegments inherits previous act, handles 'none' mute, and merges consecutive segments", () => {
    const s1 = createDefaultScene("cover", "s1");
    const s2 = createDefaultScene("statement", "s2");
    const s3 = createDefaultScene("metrics", "s3");
    const s4 = createDefaultScene("cards", "s4");
    s2.bgmTrack = "tense-pulse.mp3";
    s2.bgmVolumeDb = -20;
    // s3 inherits s2
    s4.bgmTrack = "none";

    const finalIR = mockHydrate({
      schemaVersion: "1.0",
      meta: createDefaultMeta({ bgmTrack: "ambient-tech.mp3", bgmVolumeDb: -18 }),
      scenes: [s1, s2, s3, s4],
    });

    const segs = planBgmSegments(finalIR);
    expect(segs).toHaveLength(3);
    expect(segs[0]?.track).toBe("ambient-tech.mp3");
    expect(segs[0]?.volumeDb).toBe(-18);
    expect(segs[1]?.track).toBe("tense-pulse.mp3");
    expect(segs[1]?.volumeDb).toBe(-20);
    expect(segs[2]?.track).toBeNull();
    expect(segs[0]!.startSec).toBe(0);
    expect(segs[2]!.endSec).toBeCloseTo(finalIR.meta.totalDurationInFrames / finalIR.meta.fps, 2);
  });

  test("postProcessVideo mixes multiple crossfaded BGM acts cleanly with FFmpeg", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-w3-bgm-"));
    try {
      const workspace = new WorkspaceService(tmpDir);
      await workspace.ensureInitialized();

      const rawMp4 = path.join(tmpDir, "raw.mp4");
      const rawWav = path.join(tmpDir, "voice.wav");
      const outMp4 = path.join(tmpDir, "out.mp4");
      const outSrt = path.join(tmpDir, "out.srt");

      // Create a 4s silent black video + 4s voice WAV
      const genVid = Bun.spawn(
        [
          "ffmpeg", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x180:r=30:d=4",
          "-c:v", "libx264", "-pix_fmt", "yuv420p", rawMp4,
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      expect(await genVid.exited).toBe(0);
      await Bun.write(rawWav, encodePcm16ToWav(makeSinePcm16(300, 48000, 4, 0.15), 48000, 1));

      const s1 = createDefaultScene("cover", "a1");
      const s2 = createDefaultScene("statement", "a2");
      s1.bgmTrack = "tense-pulse.mp3";
      s2.bgmTrack = "epic-rise.mp3";

      const baseIR = mockHydrate({
        schemaVersion: "1.0",
        meta: createDefaultMeta({ fps: 30, bgmTrack: "ambient-tech.mp3" }),
        scenes: [s1, s2],
      });
      // Force exact 2s + 2s = 4s timeline
      baseIR.meta.totalDurationInFrames = 120;
      baseIR.scenes[0]!.startFrame = 0;
      baseIR.scenes[0]!.durationInFrames = 60;
      baseIR.scenes[1]!.startFrame = 60;
      baseIR.scenes[1]!.durationInFrames = 60;

      const res = await postProcessVideo({
        finalIR: baseIR,
        rawMp4Path: rawMp4,
        rawAudioPath: rawWav,
        outputMp4Path: outMp4,
        outputSrtPath: outSrt,
        workspace,
      });

      expect(res.usedBgm).toBe(true);
      const info = await probeMediaInfo(outMp4);
      expect(info.hasVideo).toBe(true);
      expect(info.hasAudio).toBe(true);
      expect(info.durationSec).toBeGreaterThan(3.5);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  }, 30_000);
});

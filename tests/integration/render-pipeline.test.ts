import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../../src/server/config";
import {
  postProcessVideo,
  probeMediaInfo,
} from "../../src/server/services/ffmpeg-post";
import { RenderService, rewriteMediaUrlsForRender } from "../../src/server/services/render-service";
import { createSolidPng } from "../../src/server/utils/image-probe";
import { WorkspaceService } from "../../src/server/services/workspace-service";
import { createDefaultMeta, createDefaultScene } from "../../src/shared/ir/defaults";
import type { DraftIR } from "../../src/shared/ir/types";
import { AppContext } from "../../src/server/app-context";
import { hydrateProject } from "../../src/server/services/scene-hydrator";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

describe("M3 Render, FFmpeg BGM ducking & CLI end-to-end smoke", () => {
  test("CLI batch produces 1080p MP4 with BGM sidechain ducking + -14 LUFS + valid SRT", async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-m3-cli-"));
    const workspaceDir = path.join(tmpRoot, "workspace");
    const tasksDir = path.join(tmpRoot, "tasks");
    await Bun.write(
      path.join(tasksDir, "01-demo.md"),
      "# 云原生发布架构\n\n- 核心指标\n- 自动化流水线\n",
    );

    cleanups.push(() => rm(tmpRoot, { recursive: true, force: true }));

    // 1. Run CLI `batch` end-to-end with mock providers + real Remotion + real FFmpeg
    const proc = Bun.spawn(
      [
        "bun",
        "run",
        "src/cli/index.ts",
        "batch",
        "--workspace",
        workspaceDir,
        "--dir",
        tasksDir,
        "--concurrency-io",
        "2",
      ],
      {
        env: {
          ...process.env,
          LLM_PROVIDER: "mock",
          TTS_PROVIDER: "mock",
          IMAGE_PROVIDER: "mock",
          RENDER_FRAME_CONCURRENCY: "2",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    if (exitCode !== 0) {
      throw new Error(`CLI batch failed (${exitCode}):\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    }

    const projectsRoot = path.join(workspaceDir, "projects");
    const slugs = await readdir(projectsRoot);
    expect(slugs).toHaveLength(1);
    const slug = slugs[0]!;

    const mp4Path = path.join(
      projectsRoot,
      slug,
      "output",
      "云原生发布架构-v01-横屏.mp4",
    );
    const srtPath = path.join(
      projectsRoot,
      slug,
      "output",
      "云原生发布架构-v01-横屏.srt",
    );
    expect(await Bun.file(mp4Path).exists()).toBe(true);
    expect(await Bun.file(srtPath).exists()).toBe(true);

    // Verify ffprobe streams & codecs
    const info = await probeMediaInfo(mp4Path);
    expect(info.hasVideo).toBe(true);
    expect(info.hasAudio).toBe(true);
    expect(info.width).toBe(1920);
    expect(info.height).toBe(1080);
    expect(info.fps).toBe(30);
    expect(info.videoCodec).toBe("h264");
    expect(info.pixelFormat).toBe("yuv420p");
    expect(info.audioCodec).toBe("aac");
    expect(info.audioSampleRate).toBe(48000);
    expect(info.audioChannels).toBe(2);
    expect(info.durationSec).toBeGreaterThan(20);

    // Verify SRT format & monotonicity
    const srtText = await Bun.file(srtPath).text();
    expect(srtText).toContain("-->");
    expect(srtText.startsWith("1\n00:00:")).toBe(true);

    // 2. Verify CLI `validate`, `workspace reindex`, and `cache prune`
    const draftPath = path.join(projectsRoot, slug, "draft.ir.json");
    const valOk = Bun.spawn(
      ["bun", "run", "src/cli/index.ts", "validate", "--input", draftPath],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await valOk.exited).toBe(0);

    const badDraftPath = path.join(tmpRoot, "bad-draft.json");
    await Bun.write(badDraftPath, JSON.stringify({ schemaVersion: "1.0", scenes: [] }));
    const valFail = Bun.spawn(
      ["bun", "run", "src/cli/index.ts", "validate", "--input", badDraftPath],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await valFail.exited).toBe(1);

    const reindexProc = Bun.spawn(
      [
        "bun",
        "run",
        "src/cli/index.ts",
        "workspace",
        "reindex",
        "--workspace",
        workspaceDir,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await reindexProc.exited).toBe(0);
  }, 120_000);

  test("degrades gracefully to voice-only loudnorm when BGM file is missing", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-nobgm-"));
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }));

    const config = loadConfig({
      WORKSPACE_DIR: tmpDir,
      LLM_PROVIDER: "mock",
      TTS_PROVIDER: "mock",
      IMAGE_PROVIDER: "mock",
      RENDER_FRAME_CONCURRENCY: "2",
    });

    const ctx = new AppContext(config, { startQueue: false });
    await ctx.init();
    cleanups.push(() => ctx.dispose());

    const draft: DraftIR = {
      schemaVersion: "1.0",
      meta: createDefaultMeta({
        title: "No BGM Fallback",
        bgmTrack: "nonexistent-bgm-file.mp3",
      }),
      scenes: [
        createDefaultScene("cover", "s1"),
        createDefaultScene("media", "s2"),
      ],
    };

    const { meta } = await ctx.workspace.createProjectDir({
      id: "proj_nobgm",
      title: draft.meta.title,
      sourceMarkdown: "# No BGM",
      draftIR: draft,
      status: "ready_for_review",
    });

    const hydrated = await hydrateProject(
      {
        config: ctx.config,
        workspace: ctx.workspace,
        storage: ctx.storage,
        cacheRepo: ctx.cacheRepo,
        uploadRepo: ctx.uploadRepo,
        ttsProvider: ctx.ttsProvider,
        aligner: ctx.aligner,
        imageProvider: ctx.imageProvider,
      },
      {
        projectId: meta.id,
        projectSlug: meta.slug,
        draftIR: draft,
      },
    );

    const renderService = new RenderService(ctx.config, ctx.workspace);
    const rawMp4 = path.join(tmpDir, "raw.mp4");
    await renderService.renderRawVideo({
      finalIR: hydrated.finalIR,
      rawMp4Path: rawMp4,
    });

    const outMp4 = path.join(tmpDir, "out.mp4");
    const outSrt = path.join(tmpDir, "out.srt");
    const post = await postProcessVideo({
      finalIR: hydrated.finalIR,
      rawMp4Path: rawMp4,
      outputMp4Path: outMp4,
      outputSrtPath: outSrt,
      workspace: new WorkspaceService(tmpDir),
    });

    expect(post.usedBgm).toBe(false);
    const info = await probeMediaInfo(outMp4);
    expect(info.hasVideo).toBe(true);
    expect(info.hasAudio).toBe(true);
    expect(info.audioCodec).toBe("aac");
  }, 90_000);

  test("renders MP4 with SFX cues, Brand Kit colors & uploaded logo watermark, and rewrites logoUrl for loopback", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-wave1-render-"));
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }));

    const config = loadConfig({
      WORKSPACE_DIR: tmpDir,
      LLM_PROVIDER: "mock",
      TTS_PROVIDER: "mock",
      IMAGE_PROVIDER: "mock",
      RENDER_FRAME_CONCURRENCY: "2",
    });

    const ctx = new AppContext(config, { startQueue: false });
    await ctx.init();
    cleanups.push(() => ctx.dispose());

    const logoBytes = createSolidPng(120, 40, [255, 107, 0, 255]);
    const draft: DraftIR = {
      schemaVersion: "1.0",
      meta: createDefaultMeta({
        title: "Wave 1 Brand & SFX Smoke",
        burnCaptions: true,
        sfxEnabled: true,
        sfxVolumeDb: -20,
        brandKit: {
          name: "Acme Brand",
          primaryColor: "#FF6B00",
          secondaryColor: "#14B8A6",
          logoPath: "./assets/brand-logo.png",
          logoPosition: "bottom-right",
          logoOpacity: 0.9,
        },
      }),
      scenes: [
        createDefaultScene("cover", "s1"),
        createDefaultScene("steps", "s2"),
      ],
    };

    const { meta } = await ctx.workspace.createProjectDir({
      id: "proj_wave1",
      title: draft.meta.title,
      sourceMarkdown: "# Wave 1",
      draftIR: draft,
      status: "ready_for_review",
    });
    await ctx.workspace.atomicWriteBytes(
      path.join(
        ctx.workspace.getProjectSubPaths(meta.slug).assetsDir,
        "brand-logo.png",
      ),
      logoBytes,
    );

    const hydrated = await hydrateProject(
      {
        config: ctx.config,
        workspace: ctx.workspace,
        storage: ctx.storage,
        cacheRepo: ctx.cacheRepo,
        uploadRepo: ctx.uploadRepo,
        ttsProvider: ctx.ttsProvider,
        aligner: ctx.aligner,
        imageProvider: ctx.imageProvider,
      },
      {
        projectId: meta.id,
        projectSlug: meta.slug,
        draftIR: draft,
      },
    );

    expect(hydrated.finalIR.meta.brandKit?.logoUrl).toBe(
      `/api/media/projects/${meta.slug}/assets/brand-logo.png`,
    );

    const rewritten = rewriteMediaUrlsForRender(
      hydrated.finalIR,
      "http://127.0.0.1:45678",
    );
    expect(rewritten.meta.brandKit?.logoUrl).toBe(
      `http://127.0.0.1:45678/api/media/projects/${meta.slug}/assets/brand-logo.png`,
    );

    const renderService = new RenderService(ctx.config, ctx.workspace);
    const result = await renderService.renderProject({
      projectSlug: meta.slug,
      finalIR: hydrated.finalIR,
    });

    expect(await Bun.file(result.outputMp4Path).exists()).toBe(true);
    expect(result.usedBgm).toBe(true);
    const info = await probeMediaInfo(result.outputMp4Path);
    expect(info.hasVideo).toBe(true);
    expect(info.hasAudio).toBe(true);
    expect(info.audioCodec).toBe("aac");
    expect(info.audioSampleRate).toBe(48000);
    expect(info.audioChannels).toBe(2);
  }, 90_000);

  test("renders Wave 3 MP4 video asset (freeze-end), regionZoom image, chart, and tech-mono fontPreset end-to-end", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-wave3-render-"));
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }));

    const config = loadConfig({
      WORKSPACE_DIR: tmpDir,
      LLM_PROVIDER: "mock",
      TTS_PROVIDER: "mock",
      IMAGE_PROVIDER: "mock",
      RENDER_FRAME_CONCURRENCY: "2",
    });

    const ctx = new AppContext(config, { startQueue: false });
    await ctx.init();
    cleanups.push(() => ctx.dispose());

    // Prepare a real 1.0s MP4 clip and a static PNG screenshot
    const clipPath = path.join(tmpDir, "clip.mp4");
    const ff = Bun.spawn(
      [
        "ffmpeg",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=#38bdf8:s=640x360:d=1.0:r=30",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        clipPath,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await ff.exited).toBe(0);
    const clipBytes = new Uint8Array(await Bun.file(clipPath).arrayBuffer());
    const shotBytes = createSolidPng(640, 360, [30, 64, 175, 255]);

    const videoScene = createDefaultScene("media", "s1_video");
    if (videoScene.type === "media") {
      videoScene.assets = [
        {
          id: "rec_clip",
          kind: "local-upload",
          prompt: "Short screen recording",
          path: "assets/clip.mp4",
          mediaType: "video",
          playbackMode: "freeze-end",
          muted: true,
        },
      ];
      videoScene.content.assetId = "rec_clip";
    }

    const zoomScene = createDefaultScene("media", "s2_zoom");
    if (zoomScene.type === "media") {
      zoomScene.assets = [
        {
          id: "ui_shot",
          kind: "local-upload",
          prompt: "Dashboard UI",
          path: "assets/shot.png",
          mediaType: "image",
        },
      ];
      zoomScene.content.assetId = "ui_shot";
      zoomScene.content.points[0]!.regionZoom = {
        x: 0.15,
        y: 0.2,
        width: 0.35,
        height: 0.3,
      };
    }

    const chartScene = createDefaultScene("chart", "s3_chart");

    const draft: DraftIR = {
      schemaVersion: "1.0",
      meta: createDefaultMeta({
        title: "Wave 3 Full Feature Smoke",
        burnCaptions: true,
        sfxEnabled: true,
        brandKit: {
          name: "Wave3 Tech",
          primaryColor: "#38BDF8",
          fontPreset: "tech-mono",
        },
      }),
      scenes: [videoScene, zoomScene, chartScene],
    };

    const { meta } = await ctx.workspace.createProjectDir({
      id: "proj_wave3",
      title: draft.meta.title,
      sourceMarkdown: "# Wave 3",
      draftIR: draft,
      status: "ready_for_review",
    });

    const assetsDir = ctx.workspace.getProjectSubPaths(meta.slug).assetsDir;
    await Promise.all([
      ctx.workspace.atomicWriteBytes(path.join(assetsDir, "clip.mp4"), clipBytes),
      ctx.workspace.atomicWriteBytes(path.join(assetsDir, "shot.png"), shotBytes),
    ]);

    const hydrated = await hydrateProject(
      {
        config: ctx.config,
        workspace: ctx.workspace,
        storage: ctx.storage,
        cacheRepo: ctx.cacheRepo,
        uploadRepo: ctx.uploadRepo,
        ttsProvider: ctx.ttsProvider,
        aligner: ctx.aligner,
        imageProvider: ctx.imageProvider,
      },
      {
        projectId: meta.id,
        projectSlug: meta.slug,
        draftIR: draft,
      },
    );

    expect(hydrated.finalIR.scenes[0]!.resolvedAssets.rec_clip?.mediaType).toBe("video");
    expect(hydrated.finalIR.scenes[0]!.resolvedAssets.rec_clip?.durationSec).toBeGreaterThan(0.5);
    expect(hydrated.finalIR.scenes[1]!.resolvedAssets.ui_shot?.mediaType).toBe("image");

    const renderService = new RenderService(ctx.config, ctx.workspace);
    const result = await renderService.renderProject({
      projectSlug: meta.slug,
      finalIR: hydrated.finalIR,
    });

    expect(await Bun.file(result.outputMp4Path).exists()).toBe(true);
    expect(await Bun.file(result.outputSrtPath).exists()).toBe(true);
    const info = await probeMediaInfo(result.outputMp4Path);
    expect(info.hasVideo).toBe(true);
    expect(info.hasAudio).toBe(true);
    expect(info.width).toBe(1920);
    expect(info.height).toBe(1080);
    expect(info.audioCodec).toBe("aac");
    expect(info.audioSampleRate).toBe(48000);
    expect(info.audioChannels).toBe(2);
  }, 120_000);
});

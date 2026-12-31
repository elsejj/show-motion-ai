import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../../src/server/config";
import { postProcessVideo } from "../../src/server/services/ffmpeg-post";
import { WorkspaceService } from "../../src/server/services/workspace-service";
import { startServer } from "../../src/server/server";
import { createSolidPng } from "../../src/server/utils/image-probe";
import { parseZipEntries } from "../../src/server/utils/zip";
import { mockHydrate } from "../../src/shared/hydration/mock-hydrator";
import type { DraftIR, FinalIR } from "../../src/shared/ir/types";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function startTestServer() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-m1-"));
  const config = loadConfig({
    WORKSPACE_DIR: dir,
    LLM_PROVIDER: "mock",
    TTS_PROVIDER: "mock",
    IMAGE_PROVIDER: "mock",
  });
  const srv = await startServer({
    config,
    port: 0,
    hostname: "127.0.0.1",
  });
  cleanups.push(async () => {
    await srv.stop();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, srv };
}

describe("M1 Export APIs (/digest, /export/handoff, /export)", () => {
  test("exports digest.md and handoff-bundle.zip with mermaid + local upload assets", async () => {
    const { srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    const draft: DraftIR = {
      schemaVersion: "1.0",
      meta: {
        title: "M1 多态交付验证",
        theme: "clean-light",
        fps: 30,
        width: 1920,
        height: 1080,
        language: "zh",
        voice: "multi_male_taocheng_v3_uranus_bigtts",
        burnCaptions: false,
      },
      scenes: [
        {
          id: "s1_cover",
          chapter: "总览",
          type: "cover",
          transition: "fade",
          content: {
            title: "M1 多态交付",
            subtitle: "AI 友好与会议友好并重",
            badgeId: "b1",
          },
          narration: "大家好，[show:b1]今天演示 M1 多态交付。",
        },
        {
          id: "s2_media",
          chapter: "架构",
          type: "media",
          transition: "fade",
          assets: [
            {
              id: "diag_1",
              kind: "mermaid",
              prompt: "flowchart LR\n  A[IR] --> B[Digest]\n  A --> C[Handoff]",
            },
          ],
          content: {
            title: "交付架构",
            layout: "hero-media",
            assetId: "diag_1",
            points: [{ id: "p1", text: "统一源头" }],
          },
          narration: "这是架构图，[show:p1]所有产物同源生成。",
        },
        {
          id: "s3_table",
          chapter: "对比",
          type: "table",
          transition: "fade",
          content: {
            title: "模式对比",
            columns: [
              { id: "c1", label: "模式" },
              { id: "c2", label: "特点" },
            ],
            rows: [
              { id: "r1", cells: ["Digest", "极速喂给 AI"] },
              { id: "r2", cells: ["Handoff", "对接 ppt-master"] },
            ],
            highlights: [],
          },
          narration: "对比[show:c1]不同模式和[show:c2]各自特点。",
        },
      ],
    };

    const createRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftIR: draft }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      project: { id: string; slug: string };
    };
    const projectId = created.project.id;

    // Upload a local PNG and attach it to a new media scene
    const pngBytes = createSolidPng(8, 8, [37, 99, 235, 255]);
    const form = new FormData();
    form.append("file", new File([new Uint8Array(pngBytes)], "logo.png", { type: "image/png" }));
    const uploadRes = await fetch(`${base}/api/projects/${projectId}/uploads`, {
      method: "POST",
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as {
      uploadId: string;
    };

    const patchSceneRes = await fetch(
      `${base}/api/projects/${projectId}/scenes`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "s4_upload",
          chapter: "素材",
          type: "media",
          transition: "fade",
          assets: [
            {
              id: "up_logo",
              kind: "local-upload",
              prompt: "Local logo",
              uploadId: uploaded.uploadId,
            },
          ],
          content: {
            title: "本地图片",
            layout: "hero-media",
            assetId: "up_logo",
            points: [],
          },
          narration: "这一页展示本地上传的示例图片素材。",
        }),
      },
    );
    expect(patchSceneRes.status).toBe(201);

    // 1. GET /digest (JSON)
    const digestJsonRes = await fetch(`${base}/api/projects/${projectId}/digest`);
    expect(digestJsonRes.status).toBe(200);
    const digestJson = (await digestJsonRes.json()) as {
      digest: {
        markdown: string;
        sceneCount: number;
        file: { name: string; url: string; mimeType: string };
      };
    };
    expect(digestJson.digest.file.name).toBe("M1-多态交付验证.md");
    expect(digestJson.digest.sceneCount).toBe(4);
    expect(digestJson.digest.markdown).toContain("flowchart LR");
    expect(digestJson.digest.markdown).toContain("| Digest | 极速喂给 AI |");

    // GET /digest?format=md
    const digestMdRes = await fetch(
      `${base}/api/projects/${projectId}/digest?format=md`,
    );
    expect(digestMdRes.status).toBe(200);
    expect(digestMdRes.headers.get("content-type")).toContain("text/markdown");
    expect(await digestMdRes.text()).toBe(digestJson.digest.markdown);

    // 2. POST /export/handoff (JSON)
    const handoffRes = await fetch(
      `${base}/api/projects/${projectId}/export/handoff`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepMode: "progressive" }),
      },
    );
    expect(handoffRes.status).toBe(201);
    const handoffJson = (await handoffRes.json()) as {
      handoff: {
        file: { name: string; url: string };
        includedFiles: string[];
        slideCount: number;
      };
    };
    expect(handoffJson.handoff.file.name).toBe("M1-多态交付验证.zip");
    expect(handoffJson.handoff.slideCount).toBe(4);
    expect(handoffJson.handoff.includedFiles).toContain("deck.md");
    expect(handoffJson.handoff.includedFiles).toContain("digest.md");
    expect(handoffJson.handoff.includedFiles).toContain("notes/total.md");
    expect(handoffJson.handoff.includedFiles).toContain("draft.ir.json");
    expect(handoffJson.handoff.includedFiles).toContain("assets/diag_1.mmd");
    expect(handoffJson.handoff.includedFiles).toContain("assets/up_logo.png");

    // 3. POST /export/handoff?download=true (ZIP stream)
    const zipRes = await fetch(
      `${base}/api/projects/${projectId}/export/handoff?download=true`,
      { method: "POST" },
    );
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get("content-type")).toBe("application/zip");
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    const entries = parseZipEntries(zipBytes);
    const byPath = new Map(entries.map((e) => [e.path, e.bytes]));
    expect(byPath.has("deck.md")).toBe(true);
    expect(byPath.has("notes/total.md")).toBe(true);
    expect(byPath.has("assets/diag_1.mmd")).toBe(true);
    expect(byPath.has("assets/up_logo.png")).toBe(true);
    const decoder = new TextDecoder();
    expect(decoder.decode(byPath.get("assets/diag_1.mmd")!)).toContain(
      "flowchart LR",
    );

    // 4. GET /export manifest includes digest & handoffBundle
    const manifestRes = await fetch(`${base}/api/projects/${projectId}/export`);
    expect(manifestRes.status).toBe(200);
    const manifest = (await manifestRes.json()) as {
      artifacts: {
        digest: { url: string } | null;
        handoffBundle: { url: string } | null;
        pptx: unknown[];
      };
    };
    expect(manifest.artifacts.digest?.url).toBe(digestJson.digest.file.url);
    expect(manifest.artifacts.handoffBundle?.url).toBe(
      handoffJson.handoff.file.url,
    );
    expect(Array.isArray(manifest.artifacts.pptx)).toBe(true);

    const dlDigest = await fetch(`${base}${manifest.artifacts.digest!.url}`);
    expect(dlDigest.status).toBe(200);
    const dlHandoff = await fetch(
      `${base}${manifest.artifacts.handoffBundle!.url}`,
    );
    expect(dlHandoff.status).toBe(200);
  });
});

describe("MP4 AI-friendly muxing (mov_text, chapters, show_motion_digest)", () => {
  test("embeds subtitle track, chapter markers, and custom metadata verified by ffprobe", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-ffmeta-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const workspace = new WorkspaceService(dir);
    await workspace.ensureInitialized();

    const rawMp4 = path.join(dir, "raw.mp4");
    const gen = Bun.spawn(
      [
        "ffmpeg",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=320x180:r=30:d=4",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=4",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        rawMp4,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const genExit = await gen.exited;
    expect(genExit).toBe(0);

    const draft: DraftIR = {
      schemaVersion: "1.0",
      meta: {
        title: "FFmpeg 元数据测试",
        theme: "tech-dark",
        fps: 30,
        width: 320,
        height: 180,
        language: "zh",
        voice: "multi_male_taocheng_v3_uranus_bigtts",
        burnCaptions: false,
      },
      scenes: [
        {
          id: "s1",
          chapter: "第一章",
          type: "cover",
          transition: "fade",
          content: { title: "开场封面" },
          narration: "你好，这是第一段字幕。",
        },
        {
          id: "s2",
          chapter: "第二章",
          type: "statement",
          transition: "fade",
          content: { statement: { id: "st", text: "AI 友好视频容器" } },
          narration: "这是第二段包含中文的字幕内容。",
        },
      ],
    };

    const baseFinal: FinalIR = mockHydrate(draft);
    const finalIR: FinalIR = {
      ...baseFinal,
      meta: { ...baseFinal.meta, totalDurationInFrames: 120 },
      scenes: [
        {
          ...baseFinal.scenes[0]!,
          startFrame: 0,
          durationInFrames: 60,
          audio: {
            ...baseFinal.scenes[0]!.audio,
            captions: [{ text: "你好，这是第一段字幕。", startFrame: 0, endFrame: 50 }],
          },
        },
        {
          ...baseFinal.scenes[1]!,
          startFrame: 60,
          durationInFrames: 60,
          audio: {
            ...baseFinal.scenes[1]!.audio,
            captions: [{ text: "这是第二段包含中文的字幕。", startFrame: 0, endFrame: 50 }],
          },
        },
      ],
    };

    const outMp4 = path.join(dir, "out.mp4");
    const outSrt = path.join(dir, "out.srt");
    const outDigest = path.join(dir, "digest.md");

    const res = await postProcessVideo({
      finalIR,
      rawMp4Path: rawMp4,
      outputMp4Path: outMp4,
      outputSrtPath: outSrt,
      outputDigestPath: outDigest,
      workspace,
    });

    expect(res.embeddedSubtitles).toBe(true);
    expect(await Bun.file(outDigest).exists()).toBe(true);

    const probe = Bun.spawn(
      [
        "ffprobe",
        "-v",
        "error",
        "-show_format",
        "-show_streams",
        "-show_chapters",
        "-of",
        "json",
        outMp4,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, exitCode] = await Promise.all([
      new Response(probe.stdout).text(),
      probe.exited,
    ]);
    expect(exitCode).toBe(0);

    const info = JSON.parse(stdout) as {
      format: { tags?: Record<string, string> };
      streams: Array<{ codec_type: string; codec_name: string }>;
      chapters: Array<{ tags?: Record<string, string> }>;
    };

    expect(info.streams.some((s) => s.codec_type === "video")).toBe(true);
    expect(info.streams.some((s) => s.codec_type === "audio")).toBe(true);
    expect(
      info.streams.some(
        (s) => s.codec_type === "subtitle" && s.codec_name === "mov_text",
      ),
    ).toBe(true);
    expect(info.chapters).toHaveLength(2);
    expect(info.chapters[0]?.tags?.title).toContain("第一章");
    expect(info.format.tags?.title).toBe("FFmpeg 元数据测试");
    expect(info.format.tags?.show_motion_digest).toContain("AI 友好视频容器");

    // Empty subtitles case should also succeed cleanly
    const rawMp4NoSub = path.join(dir, "raw2.mp4");
    const gen2 = Bun.spawn(
      [
        "ffmpeg",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=320x180:r=30:d=2",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        rawMp4NoSub,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await gen2.exited).toBe(0);

    const noSubIR: FinalIR = {
      ...finalIR,
      scenes: finalIR.scenes.map((s) => ({
        ...s,
        audio: { ...s.audio, captions: [] },
      })),
    };
    const outMp4NoSub = path.join(dir, "out-nosub.mp4");
    const res2 = await postProcessVideo({
      finalIR: noSubIR,
      rawMp4Path: rawMp4NoSub,
      outputMp4Path: outMp4NoSub,
      outputSrtPath: path.join(dir, "out-nosub.srt"),
      workspace,
    });
    expect(res2.embeddedSubtitles).toBe(false);
    expect(await Bun.file(outMp4NoSub).exists()).toBe(true);
  });
});

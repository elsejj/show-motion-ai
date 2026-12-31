import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../../src/server/config";
import { startServer } from "../../src/server/server";
import { probeImageDimensions } from "../../src/server/utils/image-probe";
import { parseZipEntries } from "../../src/server/utils/zip";
import type { DraftIR } from "../../src/shared/ir/types";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function startTestServer() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-m2-"));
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

describe("M2 Snapshot PPTX API (POST /api/projects/:id/export/pptx)", () => {
  test("exports progressive (stacked) and final snapshot PPTX without TTS hydration", async () => {
    const { srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    const draft: DraftIR = {
      schemaVersion: "1.0",
      meta: {
        title: "M2 会议分享测试",
        theme: "tech-dark",
        fps: 30,
        width: 1920,
        height: 1080,
        language: "zh",
        voice: "multi_male_taocheng_v3_uranus_bigtts",
        burnCaptions: true, // Verify PPTX ignores burnCaptions and reclaims full height
      },
      scenes: [
        {
          id: "s1_cover",
          chapter: "开场",
          type: "cover",
          transition: "fade",
          content: {
            badge: "MEETING DECK",
            title: "高保真会议快照",
            subtitle: "1 场景 = 1 页同页递进动画",
            badgeId: "cb1",
          },
          narration: "欢迎大家，[show:cb1]这是用于会议讨论的 PPTX 版本。",
        },
        {
          id: "s2_compare",
          chapter: "对比",
          type: "compare",
          transition: "slide-left",
          content: {
            title: "视频 vs 会议",
            slots: {
              left: {
                id: "left_col",
                title: "异步视频",
                items: [{ id: "li1", text: "线性播放适合自学" }],
              },
              right: {
                id: "right_col",
                title: "同步 PPTX",
                items: [{ id: "ri1", text: "随时打断回退讨论" }],
              },
            },
          },
          narration: "[show:left_col]视频适合异步看。[show:right_col]会议适合手控翻页。",
        },
        {
          id: "s3_table",
          chapter: "总结",
          type: "table",
          transition: "iris",
          content: {
            title: "核心能力",
            columns: [
              { id: "c1", label: "能力" },
              { id: "c2", label: "状态" },
            ],
            rows: [
              { id: "r1", cells: ["跳过 TTS", "已支持"] },
              { id: "r2", cells: ["同页叠层动画", "已支持"] },
            ],
            highlights: [
              { id: "th1", scope: "row", rowId: "r1", label: "零音频费用" },
              { id: "th2", scope: "row", rowId: "r2", label: "缩略图终态" },
            ],
          },
          narration:
            "[show:c1]查看能力[show:c2]状态，[show:r1]跳过 TTS，[show:r2]同页叠层。[mark:th1]省钱快速，[mark:th2]回退顺手。",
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
      project: { id: string };
    };
    const projectId = created.project.id;

    // 1. Progressive snapshot (JSON metadata)
    const progRes = await fetch(`${base}/api/projects/${projectId}/export/pptx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "snapshot",
        stepMode: "progressive",
        width: 960,
      }),
    });
    expect(progRes.status).toBe(201);
    const progJson = (await progRes.json()) as {
      pptx: {
        file: { url: string; name: string };
        mode: string;
        stepMode: string;
        slideCount: number;
        totalBeats: number;
      };
    };
    expect(progJson.pptx.mode).toBe("snapshot");
    expect(progJson.pptx.stepMode).toBe("progressive");
    expect(progJson.pptx.slideCount).toBe(3);
    expect(progJson.pptx.totalBeats).toBe(6);

    // Download generated progressive PPTX and verify real rendered PNG beats differ!
    const progFileRes = await fetch(`${base}${progJson.pptx.file.url}`);
    expect(progFileRes.status).toBe(200);
    const progBytes = new Uint8Array(await progFileRes.arrayBuffer());
    const progEntries = parseZipEntries(progBytes);
    const mediaPngs = progEntries
      .filter((e) => e.path.startsWith("ppt/media/") && e.path.endsWith(".png"))
      .sort((a, b) => a.path.localeCompare(b.path));
    expect(mediaPngs).toHaveLength(6);

    for (const img of mediaPngs) {
      expect(probeImageDimensions(img.bytes, "image/png")).toEqual({
        width: 960,
        height: 540,
      });
    }
    // Distinct beats of compare/table scenes must render visually distinct frames
    const uniqueHashes = new Set(
      mediaPngs.map((img) => new Bun.CryptoHasher("sha256").update(img.bytes).digest("hex")),
    );
    expect(uniqueHashes.size).toBe(6);

    // 2. Final snapshot (?download=true returns binary PPTX)
    const finalRes = await fetch(
      `${base}/api/projects/${projectId}/export/pptx?download=true`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "snapshot",
          stepMode: "final",
          width: 960,
        }),
      },
    );
    expect(finalRes.status).toBe(200);
    expect(finalRes.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    );
    expect(finalRes.headers.get("x-pptx-slide-count")).toBe("3");
    expect(finalRes.headers.get("x-pptx-total-beats")).toBe("3");
    const finalBytes = new Uint8Array(await finalRes.arrayBuffer());
    const finalEntries = parseZipEntries(finalBytes);
    const finalPngs = finalEntries.filter(
      (e) => e.path.startsWith("ppt/media/") && e.path.endsWith(".png"),
    );
    expect(finalPngs).toHaveLength(3);

    // 3. Native mode exports editable PPTX with native tables & text
    const nativeRes = await fetch(`${base}/api/projects/${projectId}/export/pptx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "native", stepMode: "progressive" }),
    });
    expect(nativeRes.status).toBe(201);
    const nativeJson = (await nativeRes.json()) as {
      pptx: { file: { name: string; url: string }; mode: string; slideCount: number };
    };
    expect(nativeJson.pptx.mode).toBe("native");
    expect(nativeJson.pptx.slideCount).toBe(3);

    const nativeFileRes = await fetch(`${base}${nativeJson.pptx.file.url}`);
    expect(nativeFileRes.status).toBe(200);
    const nativeEntries = parseZipEntries(new Uint8Array(await nativeFileRes.arrayBuffer()));
    const nativeSlide3 = new TextDecoder().decode(
      nativeEntries.find((e) => e.path === "ppt/slides/slide3.xml")!.bytes,
    );
    expect(nativeSlide3).toContain("<a:tbl>");
    expect(nativeSlide3).toContain("同页叠层动画");

    // 4. GET /export manifest lists all generated PPTX files
    const manifestRes = await fetch(`${base}/api/projects/${projectId}/export`);
    expect(manifestRes.status).toBe(200);
    const manifest = (await manifestRes.json()) as {
      artifacts: { pptx: Array<{ name: string; url: string }> };
    };
    const names = manifest.artifacts.pptx.map((f) => f.name);
    expect(names).toContain("deck.snapshot.progressive.pptx");
    expect(names).toContain("deck.snapshot.final.pptx");
    expect(names).toContain("deck.native.progressive.pptx");
  }, 60_000);
});

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../../src/server/config";
import { startServer } from "../../src/server/server";
import {
  createSolidPng,
  probeImageDimensions,
} from "../../src/server/utils/image-probe";
import { createSampleDeckDraftIR } from "../../src/shared/ir";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function startTestServer() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-pub-"));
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

describe("Publish & Export API (/thumbnail, /summary, /export)", () => {
  test("manages thumbnail rendering/patching/custom upload, summary CRUD, and export URL manifest", async () => {
    const { srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    // Create a project with a CJK title to also exercise UTF-8 URL encoding in /api/media/
    const draft = createSampleDeckDraftIR({
      title: "演动AI 发布归档测试",
    });
    const createRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "演动AI 发布归档测试",
        draftIR: draft,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      project: { id: string; slug: string };
    };
    const projectId = created.project.id;

    // 1. Thumbnail GET before creation -> 404
    const thumbMissing = await fetch(`${base}/api/projects/${projectId}/thumbnail`);
    expect(thumbMissing.status).toBe(404);

    // 2. Thumbnail POST -> renders 1920x1080 PNG
    const thumbPostRes = await fetch(
      `${base}/api/projects/${projectId}/thumbnail`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "声明式视频引擎",
          highlightText: "零帧漂移同步",
          badge: "TECH DEMO",
          metricValue: "< 33 ms",
          metricLabel: "SYNC DRIFT",
          style: "split-card",
        }),
      },
    );
    expect(thumbPostRes.status).toBe(201);
    const thumbPostBody = (await thumbPostRes.json()) as {
      thumbnail: {
        width: number;
        height: number;
        source: string;
        url: string;
        absoluteUrl: string;
        config: { title: string; highlightText?: string; aspectRatio: string };
      };
    };
    expect(thumbPostBody.thumbnail.width).toBe(1920);
    expect(thumbPostBody.thumbnail.height).toBe(1080);
    expect(thumbPostBody.thumbnail.source).toBe("rendered");
    expect(thumbPostBody.thumbnail.config.aspectRatio).toBe("16:9");

    const mediaThumbRes = await fetch(`${base}${thumbPostBody.thumbnail.url}`);
    expect(mediaThumbRes.status).toBe(200);
    const mediaThumbBytes = new Uint8Array(await mediaThumbRes.arrayBuffer());
    expect(probeImageDimensions(mediaThumbBytes, "image/png")).toEqual({
      width: 1920,
      height: 1080,
    });

    // GET ?format=png returns raw PNG
    const rawThumbRes = await fetch(
      `${base}/api/projects/${projectId}/thumbnail?format=png`,
    );
    expect(rawThumbRes.status).toBe(200);
    expect(rawThumbRes.headers.get("content-type")).toBe("image/png");
    const rawThumbBytes = new Uint8Array(await rawThumbRes.arrayBuffer());
    expect(rawThumbBytes.byteLength).toBe(mediaThumbBytes.byteLength);

    // 3. Thumbnail PATCH JSON -> updates aspectRatio to 4:3 (1440x1080) & clears highlightText
    const thumbPatchRes = await fetch(
      `${base}/api/projects/${projectId}/thumbnail`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "四比三高对比封面",
          highlightText: null,
          aspectRatio: "4:3",
          style: "editorial-punch",
        }),
      },
    );
    expect(thumbPatchRes.status).toBe(200);
    const thumbPatchBody = (await thumbPatchRes.json()) as {
      thumbnail: {
        width: number;
        height: number;
        config: { title: string; highlightText?: string; aspectRatio: string };
      };
    };
    expect(thumbPatchBody.thumbnail.width).toBe(1440);
    expect(thumbPatchBody.thumbnail.height).toBe(1080);
    expect(thumbPatchBody.thumbnail.config.title).toBe("四比三高对比封面");
    expect(thumbPatchBody.thumbnail.config.highlightText).toBeUndefined();

    // 4. Thumbnail PATCH multipart/form-data -> rejects invalid file, accepts custom PNG
    const badForm = new FormData();
    badForm.append(
      "file",
      new File([new TextEncoder().encode("not an image")], "bad.txt", {
        type: "text/plain",
      }),
    );
    const badUploadRes = await fetch(
      `${base}/api/projects/${projectId}/thumbnail`,
      { method: "PATCH", body: badForm },
    );
    expect(badUploadRes.status).toBe(400);

    const customPng = createSolidPng(640, 360, [14, 165, 233, 255]);
    const customForm = new FormData();
    customForm.append(
      "file",
      new File([new Uint8Array(customPng)], "custom-cover.png", {
        type: "image/png",
      }),
    );
    const customUploadRes = await fetch(
      `${base}/api/projects/${projectId}/thumbnail`,
      { method: "PATCH", body: customForm },
    );
    expect(customUploadRes.status).toBe(200);
    const customUploadBody = (await customUploadRes.json()) as {
      thumbnail: { width: number; height: number; source: string; url: string };
    };
    expect(customUploadBody.thumbnail.source).toBe("uploaded");
    expect(customUploadBody.thumbnail.width).toBe(640);
    expect(customUploadBody.thumbnail.height).toBe(360);

    // 5. Summary GET -> 404, POST -> 201 (<= 200 chars), PATCH -> 200 & 400 on overflow
    const sumMissing = await fetch(`${base}/api/projects/${projectId}/summary`);
    expect(sumMissing.status).toBe(404);

    const sumPostRes = await fetch(`${base}/api/projects/${projectId}/summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxChars: 200, platform: "bilibili" }),
    });
    expect(sumPostRes.status).toBe(201);
    const sumPostBody = (await sumPostRes.json()) as {
      summary: string;
      tags: string[];
      charCount: number;
      maxChars: number;
      platform: string;
      source: string;
      url: string;
    };
    expect(sumPostBody.charCount).toBeLessThanOrEqual(200);
    expect(Array.from(sumPostBody.summary).length).toBe(sumPostBody.charCount);
    expect(sumPostBody.tags.length).toBeGreaterThan(0);
    expect(sumPostBody.platform).toBe("bilibili");
    expect(sumPostBody.source).toBe("deterministic");

    const sumOverRes = await fetch(`${base}/api/projects/${projectId}/summary`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ summary: "字".repeat(201) }),
    });
    expect(sumOverRes.status).toBe(400);
    const sumOverBody = (await sumOverRes.json()) as {
      charCount: number;
      maxChars: number;
    };
    expect(sumOverBody.charCount).toBe(201);
    expect(sumOverBody.maxChars).toBe(200);

    const sumPatchRes = await fetch(`${base}/api/projects/${projectId}/summary`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        summary: "这是一份手工修订后的发布简介，重点介绍声明式音画同步引擎与工程化渲染流水线。",
        tags: ["#演动AI", "Remotion", "演动AI"],
      }),
    });
    expect(sumPatchRes.status).toBe(200);
    const sumPatchBody = (await sumPatchRes.json()) as {
      summary: string;
      tags: string[];
      source: string;
    };
    expect(sumPatchBody.source).toBe("manual");
    expect(sumPatchBody.tags).toEqual(["演动AI", "Remotion"]);

    // 6. Export manifest before full render
    const preExportRes = await fetch(`${base}/api/projects/${projectId}/export`);
    expect(preExportRes.status).toBe(200);
    const preManifest = (await preExportRes.json()) as {
      artifacts: {
        video: unknown;
        srt: unknown;
        thumbnail: { url: string; width: number; height: number; source: string } | null;
        summary: { url: string; text: string; tags: string[] } | null;
        draftIR: { url: string } | null;
        sourceMarkdown: { url: string } | null;
      };
      files: Array<{ url: string; absoluteUrl: string; sizeBytes: number }>;
    };
    expect(preManifest.artifacts.video).toBeNull();
    expect(preManifest.artifacts.srt).toBeNull();
    expect(preManifest.artifacts.thumbnail?.width).toBe(640);
    expect(preManifest.artifacts.thumbnail?.source).toBe("uploaded");
    expect(preManifest.artifacts.summary?.text).toContain("手工修订后");
    expect(preManifest.artifacts.draftIR?.url).toContain("/api/media/");
    expect(preManifest.artifacts.sourceMarkdown?.url).toContain("/api/media/");

    // 7. Run hydrate + autoRender and wait for project status to reach "completed"
    const hydrateRes = await fetch(`${base}/api/projects/${projectId}/hydrate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoRender: true }),
    });
    expect(hydrateRes.status).toBe(202);
    const { jobId } = (await hydrateRes.json()) as { jobId: string };

    let projectStatus = "hydrating";
    for (let i = 0; i < 240; i++) {
      const pr = await fetch(`${base}/api/projects/${projectId}`);
      const pb = (await pr.json()) as {
        project: { status: string; error_message?: string | null };
        jobs: Array<{ id: string; status: string; error_message?: string | null }>;
      };
      projectStatus = pb.project.status;
      if (projectStatus === "completed") {
        break;
      }
      if (projectStatus === "failed") {
        throw new Error(`Project failed: ${pb.project.error_message ?? "unknown"}`);
      }
      const hydrateJob = pb.jobs.find((j) => j.id === jobId);
      if (hydrateJob?.status === "failed") {
        throw new Error(`Hydrate job failed: ${hydrateJob.error_message ?? "unknown"}`);
      }
      await Bun.sleep(500);
    }
    expect(projectStatus).toBe("completed");

    const postExportRes = await fetch(`${base}/api/projects/${projectId}/export`);
    expect(postExportRes.status).toBe(200);
    const postManifest = (await postExportRes.json()) as {
      project: { status: string; renderVersion: number };
      artifacts: {
        video: { url: string; width?: number; height?: number; durationSec?: number } | null;
        srt: { url: string } | null;
        thumbnail: { url: string } | null;
        summary: { url: string } | null;
        draftIR: { url: string } | null;
        finalIR: { url: string } | null;
        sourceMarkdown: { url: string } | null;
      };
      files: Array<{ name: string; url: string; absoluteUrl: string; sizeBytes: number }>;
    };

    expect(postManifest.project.status).toBe("completed");
    expect(postManifest.artifacts.video).not.toBeNull();
    expect(postManifest.artifacts.video?.width).toBe(1920);
    expect(postManifest.artifacts.video?.height).toBe(1080);
    expect(postManifest.artifacts.video?.durationSec).toBeGreaterThan(0);
    expect(postManifest.artifacts.srt).not.toBeNull();
    expect(postManifest.artifacts.finalIR).not.toBeNull();

    // Every file URL listed in manifest must be directly downloadable (HTTP 200)
    expect(postManifest.files.length).toBeGreaterThanOrEqual(7);
    for (const fileRef of postManifest.files) {
      const res = await fetch(fileRef.absoluteUrl);
      expect(res.status).toBe(200);
      const bytes = await res.arrayBuffer();
      expect(bytes.byteLength).toBe(fileRef.sizeBytes);
    }
  }, 120_000);
});

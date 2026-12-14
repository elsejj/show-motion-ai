import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import pkg from "../../package.json";
import {
  DEFAULT_PORT,
  DEFAULT_PORT_MAX,
  loadConfig,
} from "../../src/server/config";
import {
  parsePreviewFrameMode,
  resolvePreviewLocalFrame,
} from "../../src/server/services/render-service";
import { startServer } from "../../src/server/server";
import { createSolidPng, probeImageDimensions } from "../../src/server/utils/image-probe";
import { createZipArchive } from "../../src/server/utils/zip";
import { mockHydrate } from "../../src/shared/hydration/mock-hydrator";
import {
  createDefaultMeta,
  createDefaultScene,
  createSampleDeckDraftIR,
} from "../../src/shared/ir";
import type { DraftIR } from "../../src/shared/ir/types";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function startTestServer(
  extraEnv: Record<string, string> = {},
  options: { idleTimeout?: number } = {},
) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-api-"));
  const config = loadConfig({
    WORKSPACE_DIR: dir,
    LLM_PROVIDER: "mock",
    TTS_PROVIDER: "mock",
    IMAGE_PROVIDER: "mock",
    ...extraEnv,
  });
  const srv = await startServer({
    config,
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: options.idleTimeout,
  });
  cleanups.push(async () => {
    await srv.stop();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, srv };
}

describe("HTTP REST / SSE API & media proxy security", () => {
  test("covers health, workspace, project CRUD, draft patch, uploads, Range media & traversal 403", async () => {
    const { dir, srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    // 1. Health & Workspace & BGM
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    expect(health.ok).toBe(true);
    expect(health.name).toBe(`show-motion, v${pkg.version}`);
    expect(health.ffmpeg).toBe(true);
    expect(health.providers.llm).toBe("mock");

    const ws = await fetch(`${base}/api/workspace`).then((r) => r.json());
    expect(ws.workspaceDir).toBe(path.resolve(dir));
    expect(ws.projectCount).toBe(0);

    const bgms = (await fetch(`${base}/api/bgm`).then((r) => r.json())) as Array<{
      id: string;
      durationSec: number;
    }>;
    expect(bgms.some((b) => b.id === "ambient-tech.mp3")).toBe(true);

    // 2. Create project & patch DraftIR
    const createRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "API Demo Deck",
        sourceInput: "# API Demo Deck\n- Point 1",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      project: { id: string; slug: string };
    };
    const pid = created.project.id;
    const slug = created.project.slug;

    const draft = createSampleDeckDraftIR({ title: "API Demo Deck" });
    const patchRes = await fetch(`${base}/api/projects/${pid}/draft`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftIR: draft }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      valid: boolean;
      sceneHashes: Record<string, string>;
    };
    expect(patched.valid).toBe(true);
    expect(Object.keys(patched.sceneHashes)).toHaveLength(7);

    // 3. Files manifest with SHA-256
    const files = (await fetch(`${base}/api/projects/${pid}/files`).then((r) =>
      r.json(),
    )) as Array<{ path: string; sha256: string; size: number }>;
    expect(files.some((f) => f.path === "draft.ir.json" && f.sha256.length === 64)).toBe(
      true,
    );

    // 4. Upload PNG asset & test Range requests + traversal rejection
    const pngBytes = createSolidPng(120, 80);
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array(pngBytes)], "diagram.png", { type: "image/png" }),
    );
    const upRes = await fetch(`${base}/api/projects/${pid}/uploads`, {
      method: "POST",
      body: form,
    });
    expect(upRes.status).toBe(201);
    const uploaded = (await upRes.json()) as {
      uploadId: string;
      url: string;
      width: number;
      height: number;
    };
    expect(uploaded.width).toBe(120);
    expect(uploaded.height).toBe(80);

    // Reject unsupported upload MIME
    const badForm = new FormData();
    badForm.append("file", new File(["hello"], "evil.txt", { type: "text/plain" }));
    const badUpRes = await fetch(`${base}/api/projects/${pid}/uploads`, {
      method: "POST",
      body: badForm,
    });
    expect(badUpRes.status).toBe(400);

    // HTTP Range 206 Partial Content
    const rangeRes = await fetch(`${base}${uploaded.url}`, {
      headers: { Range: "bytes=0-15" },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("content-range")).toMatch(/^bytes 0-15\/\d+$/);
    expect((await rangeRes.arrayBuffer()).byteLength).toBe(16);

    // Traversal & sensitive file rejections (note: use raw strings / %2e%2e so URL normalization doesn't strip before router)
    const trav1 = await fetch(`${base}/api/media/..%2F..%2Fetc%2Fpasswd`);
    expect(trav1.status).toBe(403);

    const trav2 = await fetch(`${base}/api/media/.ppt2vid/index.db`);
    expect(trav2.status).toBe(403);

    // Symlink escape outside workspace
    const outsideFile = path.join(os.tmpdir(), "ppt2vid-outside-secret.txt");
    await Bun.write(outsideFile, "secret");
    cleanups.push(() => rm(outsideFile, { force: true }));
    const linkPath = path.join(dir, "projects", slug, "assets", "escape.txt");
    await symlink(outsideFile, linkPath);
    const trav3 = await fetch(
      `${base}/api/media/projects/${slug}/assets/escape.txt`,
    );
    expect(trav3.status).toBe(403);

    // 5. Reindex & Delete project
    const reindex = await fetch(`${base}/api/workspace/reindex`, {
      method: "POST",
    }).then((r) => r.json());
    expect(reindex.indexedCount).toBe(1);

    const delRes = await fetch(`${base}/api/projects/${pid}`, {
      method: "DELETE",
    });
    expect(delRes.status).toBe(204);
    expect((await fetch(`${base}/api/projects/${pid}`)).status).toBe(404);
  });

  test("enforces optional API_AUTH_TOKEN and streams batch SSE job events", async () => {
    const { srv } = await startTestServer({ API_AUTH_TOKEN: "secret-token" });
    const base = srv.url.replace(/\/+$/, "");

    expect((await fetch(`${base}/api/workspace`)).status).toBe(401);
    expect(
      (
        await fetch(`${base}/api/workspace`, {
          headers: { Authorization: "Bearer secret-token" },
        })
      ).status,
    ).toBe(200);

    // Connect SSE stream
    const ac = new AbortController();
    const sseRes = await fetch(`${base}/api/events`, {
      headers: { Authorization: "Bearer secret-token" },
      signal: ac.signal,
    });
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    // Submit batch with autoRender: false (tests generate -> hydrate_all pipeline)
    const batchRes = await fetch(`${base}/api/batches`, {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "API Batch Test",
        autoRender: false,
        items: [
          {
            title: "Batch Deck One",
            sourceInput: "# Batch Deck One\nContent",
          },
        ],
      }),
    });
    expect(batchRes.status).toBe(202);
    const batch = (await batchRes.json()) as {
      batchId: string;
      projectIds: string[];
      jobIds: string[];
    };

    // Wait for batch completion
    for (let i = 0; i < 60; i++) {
      const detail = await fetch(`${base}/api/batches/${batch.batchId}`, {
        headers: { Authorization: "Bearer secret-token" },
      }).then((r) => r.json());
      if (detail.completedCount === 1) break;
      await Bun.sleep(100);
    }

    const finalDetail = await fetch(`${base}/api/batches/${batch.batchId}`, {
      headers: { Authorization: "Bearer secret-token" },
    }).then((r) => r.json());
    expect(finalDetail.completedCount).toBe(1);
    expect(finalDetail.progress).toBe(100);

    // Verify SSE emitted connected + job events
    let sseText = "";
    for (let i = 0; i < 10; i++) {
      const chunk = await Promise.race([
        reader.read(),
        Bun.sleep(100).then(() => ({ value: undefined, done: true })),
      ]);
      if (chunk.value) {
        sseText += decoder.decode(chunk.value);
      }
      if (sseText.includes("job:succeeded")) break;
    }
    ac.abort();
    expect(sseText).toContain("event: connected");
    expect(sseText).toContain("event: job:");
  });

  test("keeps SSE /api/events alive past Bun idleTimeout without disconnecting", async () => {
    const { srv } = await startTestServer({}, { idleTimeout: 1 });
    const base = srv.url.replace(/\/+$/, "");

    const ac = new AbortController();
    const sseRes = await fetch(`${base}/api/events`, { signal: ac.signal });
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    const firstChunk = await reader.read();
    expect(firstChunk.done).toBe(false);
    expect(decoder.decode(firstChunk.value)).toContain("event: connected");

    // Wait longer than idleTimeout (1s) to ensure server.timeout(req, 0) keeps SSE open
    await Bun.sleep(1300);

    const createRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "SSE Idle Test",
        draftIR: createSampleDeckDraftIR({ title: "SSE Idle Test" }),
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { project: { id: string } };

    const hydrateRes = await fetch(
      `${base}/api/projects/${created.project.id}/hydrate`,
      { method: "POST" },
    );
    expect(hydrateRes.status).toBe(202);

    let sseText = "";
    for (let i = 0; i < 20; i++) {
      const chunk = await Promise.race([
        reader.read(),
        Bun.sleep(200).then(() => ({ value: undefined, done: false })),
      ]);
      expect(chunk.done).toBe(false);
      if (chunk.value) {
        sseText += decoder.decode(chunk.value);
      }
      if (sseText.includes("event: job:")) break;
    }

    ac.abort();
    expect(sseText).toContain("event: job:");
  });

  test("retries a failed generate project via POST /api/projects/:id/retry and returns 409 when active", async () => {
    const { srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    const createRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Retryable Deck",
        sourceInput: "# Retryable Deck\n- Point A\n- Point B",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      project: { id: string; slug: string };
    };
    const pid = created.project.id;

    // Seed a failed generate job and failed project status
    const now = Date.now();
    srv.ctx.projectRepo.updateStatus(pid, "failed", "Simulated LLM 400 error");
    srv.ctx.jobRepo.insert({
      id: "job_failed_seed",
      project_id: pid,
      batch_id: null,
      pool: "io",
      type: "generate",
      payload_json: JSON.stringify({
        outline: "# Retryable Deck\n- Point A\n- Point B",
        metaOverrides: { theme: "tech-dark" },
        autoHydrate: false,
        autoRender: false,
      }),
      status: "failed",
      progress: 15,
      stage_message: "failed",
      attempts: 1,
      max_attempts: 3,
      run_after: now,
      worker_id: null,
      heartbeat_at: null,
      error_message: "Simulated LLM 400 error",
      created_at: now,
      updated_at: now,
    });

    const retryRes = await fetch(`${base}/api/projects/${pid}/retry`, {
      method: "POST",
    });
    expect(retryRes.status).toBe(202);
    const retried = (await retryRes.json()) as {
      jobId: string;
      jobType: string;
      pool: string;
    };
    expect(retried.jobType).toBe("generate");
    expect(retried.pool).toBe("io");

    // Wait for the retried generate job to complete
    let detail: {
      project: { status: string; error_message: string | null };
      draftIR: unknown;
    } | null = null;
    for (let i = 0; i < 40; i++) {
      detail = await fetch(`${base}/api/projects/${pid}`).then((r) => r.json());
      if (detail?.project.status === "ready_for_review") break;
      await Bun.sleep(50);
    }

    expect(detail?.project.status).toBe("ready_for_review");
    expect(detail?.project.error_message).toBeNull();
    expect(detail?.draftIR).toBeTruthy();

    // Seed an active queued job and assert 409 conflict
    const future = Date.now() + 60_000;
    srv.ctx.jobRepo.insert({
      id: "job_active_seed",
      project_id: pid,
      batch_id: null,
      pool: "io",
      type: "hydrate_all",
      payload_json: "{}",
      status: "queued",
      progress: 0,
      stage_message: "queued",
      attempts: 0,
      max_attempts: 3,
      run_after: future,
      worker_id: null,
      heartbeat_at: null,
      error_message: null,
      created_at: future,
      updated_at: future,
    });

    const conflictRes = await fetch(`${base}/api/projects/${pid}/retry`, {
      method: "POST",
    });
    expect(conflictRes.status).toBe(409);
  });

  test("supports direct DraftIR creation and generate with materials + uploadedAssets", async () => {
    const { dir, srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    // 1. Direct DraftIR submission
    const sampleDraft = createSampleDeckDraftIR({ title: "Direct DraftIR Deck" });
    const directRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Direct DraftIR Deck",
        draftIR: sampleDraft,
      }),
    });
    expect(directRes.status).toBe(201);
    const directData = (await directRes.json()) as {
      project: { id: string; status: string };
      validation: { valid: boolean };
    };
    expect(directData.project.status).toBe("ready_for_review");
    expect(directData.validation.valid).toBe(true);

    // 2. Create project + upload image + generate with text materials and uploadedAssets
    const createRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Materials Deck" }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      project: { id: string; slug: string };
    };

    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array(createSolidPng(160, 90))], "arch.png", {
        type: "image/png",
      }),
    );
    const upRes = await fetch(
      `${base}/api/projects/${created.project.id}/uploads`,
      { method: "POST", body: form },
    );
    expect(upRes.status).toBe(201);
    const uploaded = (await upRes.json()) as {
      uploadId: string;
      width: number;
      height: number;
      mimeType: string;
    };

    const genRes = await fetch(
      `${base}/api/projects/${created.project.id}/generate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          outline: "# Materials Deck\n- Use attached docs",
          materials: [
            { name: "../unsafe/notes.md", content: "# Notes\nKey metric 99.9%" },
          ],
          uploadedAssets: [
            {
              uploadId: uploaded.uploadId,
              originalName: "arch.png",
              width: uploaded.width,
              height: uploaded.height,
              mimeType: uploaded.mimeType,
            },
          ],
        }),
      },
    );
    expect(genRes.status).toBe(202);

    // Verify sanitized material file persisted inside project materials dir
    const savedMaterial = Bun.file(
      path.join(dir, "projects", created.project.slug, "materials", "notes.md"),
    );
    expect(await savedMaterial.exists()).toBe(true);
    expect(await savedMaterial.text()).toContain("Key metric 99.9%");

    // Wait for generate job completion
    let status = "";
    for (let i = 0; i < 40; i++) {
      const detail = (await fetch(
        `${base}/api/projects/${created.project.id}`,
      ).then((r) => r.json())) as { project: { status: string } };
      status = detail.project.status;
      if (status === "ready_for_review") break;
      await Bun.sleep(50);
    }
    expect(status).toBe("ready_for_review");
  });

  test("validates show motion schema via POST /api/validate and creates projects directly from schema", async () => {
    const { srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    const sampleDraft = createSampleDeckDraftIR({ title: "Schema API Deck" });

    // 1. Raw DraftIR validation -> valid
    const rawValRes = await fetch(`${base}/api/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sampleDraft),
    });
    expect(rawValRes.status).toBe(200);
    const rawVal = (await rawValRes.json()) as { valid: boolean; issues: unknown[] };
    expect(rawVal.valid).toBe(true);
    expect(rawVal.issues).toEqual([]);

    // 2. Wrapped { draftIR } validation -> valid
    const wrappedValRes = await fetch(`${base}/api/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftIR: sampleDraft }),
    });
    expect(wrappedValRes.status).toBe(200);
    expect((await wrappedValRes.json()).valid).toBe(true);

    // 3. Invalid schema -> 200 with valid: false & issues
    const invalidRes = await fetch(`${base}/api/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...sampleDraft,
        extraProp: true,
      }),
    });
    expect(invalidRes.status).toBe(200);
    const invalid = (await invalidRes.json()) as {
      valid: boolean;
      issues: Array<{ code: string }>;
    };
    expect(invalid.valid).toBe(false);
    expect(invalid.issues.length).toBeGreaterThan(0);

    // 4. Malformed JSON -> 400
    const badJsonRes = await fetch(`${base}/api/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    expect(badJsonRes.status).toBe(400);

    // 5. Create project with { draftIR } omitting top-level title
    const createWrappedRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftIR: sampleDraft }),
    });
    expect(createWrappedRes.status).toBe(201);
    const createdWrapped = (await createWrappedRes.json()) as {
      project: { title: string; status: string };
      validation: { valid: boolean };
    };
    expect(createdWrapped.project.title).toBe("Schema API Deck");
    expect(createdWrapped.project.status).toBe("ready_for_review");
    expect(createdWrapped.validation.valid).toBe(true);

    // 6. Create project directly with raw DraftIR
    const rawDraft = createSampleDeckDraftIR({ title: "Raw Schema Direct Deck" });
    const createRawRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(rawDraft),
    });
    expect(createRawRes.status).toBe(201);
    const createdRaw = (await createRawRes.json()) as {
      project: { title: string; status: string };
      validation: { valid: boolean };
    };
    expect(createdRaw.project.title).toBe("Raw Schema Direct Deck");
    expect(createdRaw.project.status).toBe("ready_for_review");
    expect(createdRaw.validation.valid).toBe(true);
  });

  test("uses default port 23230 and falls back sequentially when port is occupied", async () => {
    expect(DEFAULT_PORT).toBe(23230);
    expect(DEFAULT_PORT_MAX).toBe(23240);
    expect(loadConfig({}).port).toBe(23230);

    const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-port-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    // Bind an ephemeral port to simulate port occupancy
    const blocker = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => new Response("occupied"),
    });
    cleanups.push(async () => {
      blocker.stop(true);
    });
    const occupiedPort = blocker.port!;

    const config = loadConfig({
      WORKSPACE_DIR: dir,
      LLM_PROVIDER: "mock",
      TTS_PROVIDER: "mock",
      IMAGE_PROVIDER: "mock",
    });

    // Fallback succeeds on a higher port within [occupiedPort, occupiedPort + 5]
    const srv = await startServer({
      config,
      port: occupiedPort,
      maxPort: occupiedPort + 5,
      hostname: "127.0.0.1",
      startQueue: false,
    });
    cleanups.push(() => srv.stop());

    expect(srv.server.port).toBeGreaterThan(occupiedPort);
    expect(srv.server.port).toBeLessThanOrEqual(occupiedPort + 5);
    const health = await fetch(`${srv.url.replace(/\/+$/, "")}/api/health`).then((r) =>
      r.json(),
    );
    expect(health.name).toBe(`show-motion, v${pkg.version}`);

    // Exhausted port range throws and disposes cleanly
    await expect(
      startServer({
        config,
        port: occupiedPort,
        maxPort: occupiedPort,
        hostname: "127.0.0.1",
        startQueue: false,
      }),
    ).rejects.toThrow();
  });

  test("creates project from ZIP archive with draft.ir.json and relative assets/ and hydrates relative images", async () => {
    const { dir, srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    const draft = createSampleDeckDraftIR({ title: "ZIP Bundle Deck" });
    const mediaScene = draft.scenes.find((s) => s.type === "media")!;
    if (mediaScene.type === "media") {
      mediaScene.assets = [
        {
          id: mediaScene.content.assetId,
          kind: "local-upload",
          prompt: "System architecture diagram",
          path: "assets/arch.png",
        },
      ];
    }

    const pngBytes = createSolidPng(144, 96);
    const zipBytes = createZipArchive([
      { name: "draft.ir.json", data: JSON.stringify(draft, null, 2) },
      { name: "source.md", data: "# ZIP Bundle Deck\nCustom notes" },
      { name: "assets/arch.png", data: pngBytes },
    ]);

    // 1. Upload via multipart/form-data
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array(zipBytes)], "project.zip", {
        type: "application/zip",
      }),
    );

    const createRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      body: form,
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      project: { id: string; slug: string; title: string; status: string };
      validation: { valid: boolean; issues: unknown[] };
      assets: string[];
    };
    expect(created.project.title).toBe("ZIP Bundle Deck");
    expect(created.project.status).toBe("ready_for_review");
    expect(created.validation.valid).toBe(true);
    expect(created.assets).toEqual(["assets/arch.png"]);

    // Verify extracted files on disk match project dir structure
    const diskAsset = Bun.file(
      path.join(dir, "projects", created.project.slug, "assets", "arch.png"),
    );
    expect(await diskAsset.exists()).toBe(true);
    expect(Array.from(new Uint8Array(await diskAsset.arrayBuffer()))).toEqual(
      Array.from(pngBytes),
    );

    const diskSource = Bun.file(
      path.join(dir, "projects", created.project.slug, "source.md"),
    );
    expect(await diskSource.text()).toContain("Custom notes");

    // Verify media proxy serves the relative asset
    const mediaRes = await fetch(
      `${base}/api/media/projects/${created.project.slug}/assets/arch.png`,
    );
    expect(mediaRes.status).toBe(200);
    expect(Array.from(new Uint8Array(await mediaRes.arrayBuffer()))).toEqual(
      Array.from(pngBytes),
    );

    // Before hydration, GET /api/projects/:id and PATCH /draft return localPreviewMap with ready local asset
    const detailBeforeHydrate = (await fetch(
      `${base}/api/projects/${created.project.id}`,
    ).then((r) => r.json())) as {
      hydratedScenes: Record<string, unknown>;
      localPreviewMap?: {
        assets: Record<
          string,
          { status: string; url: string | null; width?: number; height?: number; mediaType?: string }
        >;
      };
    };
    expect(Object.keys(detailBeforeHydrate.hydratedScenes)).toHaveLength(0);
    expect(detailBeforeHydrate.localPreviewMap?.assets["path:assets/arch.png"]).toEqual({
      status: "ready",
      url: `/api/media/projects/${created.project.slug}/assets/arch.png`,
      width: 144,
      height: 96,
      mediaType: "image",
    });

    const patchRes = await fetch(
      `${base}/api/projects/${created.project.id}/draft`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftIR: draft }),
      },
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      localPreviewMap?: {
        assets: Record<string, { status: string; url: string | null }>;
      };
    };
    expect(patched.localPreviewMap?.assets["path:assets/arch.png"]?.status).toBe("ready");

    // Hydrate the media scene synchronously and confirm relative path resolves to ready URL + dimensions
    const hydrateRes = await fetch(
      `${base}/api/projects/${created.project.id}/scenes/${mediaScene.id}/hydrate?sync=true`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sync: true }),
      },
    );
    expect(hydrateRes.status).toBe(200);
    const hydrated = (await hydrateRes.json()) as {
      scene: {
        resolvedAssets: Record<
          string,
          { status: string; url: string | null; width?: number; height?: number }
        >;
      };
    };
    const assetId = mediaScene.type === "media" ? mediaScene.content.assetId : "";
    const resolved = hydrated.scene.resolvedAssets[assetId]!;
    expect(resolved.status).toBe("ready");
    expect(resolved.url).toBe(
      `/api/media/projects/${created.project.slug}/assets/arch.png`,
    );
    expect(resolved.width).toBe(144);
    expect(resolved.height).toBe(96);

    // 2. Upload raw application/zip wrapped in a single top-level folder
    const wrappedZip = createZipArchive([
      { name: "wrapped-deck/draft.ir.json", data: JSON.stringify(draft) },
      { name: "wrapped-deck/assets/nested/pic.png", data: pngBytes },
    ]);
    const rawZipRes = await fetch(
      `${base}/api/projects?title=${encodeURIComponent("Wrapped ZIP Deck")}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/zip" },
        body: new Uint8Array(wrappedZip),
      },
    );
    expect(rawZipRes.status).toBe(201);
    const rawCreated = (await rawZipRes.json()) as {
      project: { title: string; slug: string };
      assets: string[];
    };
    expect(rawCreated.project.title).toBe("Wrapped ZIP Deck");
    expect(rawCreated.assets).toEqual(["assets/nested/pic.png"]);
    expect(
      await Bun.file(
        path.join(dir, "projects", rawCreated.project.slug, "assets", "nested", "pic.png"),
      ).exists(),
    ).toBe(true);

    // 3. Reject missing draft.ir.json, Zip Slip traversal, and disallowed asset file extensions
    const missingDraftZip = createZipArchive([
      { name: "assets/arch.png", data: pngBytes },
    ]);
    expect(
      (
        await fetch(`${base}/api/projects`, {
          method: "POST",
          headers: { "Content-Type": "application/zip" },
          body: new Uint8Array(missingDraftZip),
        })
      ).status,
    ).toBe(400);

    const traversalZip = createZipArchive([
      { name: "draft.ir.json", data: JSON.stringify(draft) },
      { name: "../escape.png", data: pngBytes },
    ]);
    expect(
      (
        await fetch(`${base}/api/projects`, {
          method: "POST",
          headers: { "Content-Type": "application/zip" },
          body: new Uint8Array(traversalZip),
        })
      ).status,
    ).toBe(400);

    const badExtZip = createZipArchive([
      { name: "draft.ir.json", data: JSON.stringify(draft) },
      { name: "assets/script.sh", data: "#!/bin/sh\n" },
    ]);
    expect(
      (
        await fetch(`${base}/api/projects`, {
          method: "POST",
          headers: { "Content-Type": "application/zip" },
          body: new Uint8Array(badExtZip),
        })
      ).status,
    ).toBe(400);
  });

  test("supports MP4 upload & ffprobe metadata, ZIP with MP4, corrupt video degradation, and Workspace Brand Kit snapshot isolation", async () => {
    const { dir, srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    // Generate a tiny valid 1.2s 320x180 MP4 clip using ffmpeg
    const sampleMp4Path = path.join(dir, "sample-clip.mp4");
    const ff = Bun.spawn(
      [
        "ffmpeg",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=#0ea5e9:s=320x180:d=1.2:r=30",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        sampleMp4Path,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await ff.exited).toBe(0);
    const mp4Bytes = new Uint8Array(await Bun.file(sampleMp4Path).arrayBuffer());

    // 1. Create project & upload MP4 via /uploads
    const projRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Video Upload Deck" }),
    });
    expect(projRes.status).toBe(201);
    const proj = ((await projRes.json()) as { project: { id: string; slug: string } })
      .project;

    const vidForm = new FormData();
    vidForm.append(
      "file",
      new File([mp4Bytes], "screen-demo.mp4", { type: "video/mp4" }),
    );
    const vidUpRes = await fetch(`${base}/api/projects/${proj.id}/uploads`, {
      method: "POST",
      body: vidForm,
    });
    expect(vidUpRes.status).toBe(201);
    const vidUploaded = (await vidUpRes.json()) as {
      uploadId: string;
      url: string;
      mediaType: string;
      width: number;
      height: number;
      durationSec: number;
    };
    expect(vidUploaded.mediaType).toBe("video");
    expect(vidUploaded.width).toBe(320);
    expect(vidUploaded.height).toBe(180);
    expect(vidUploaded.durationSec).toBeGreaterThan(0.8);

    // Range 206 request on uploaded MP4
    const rangeRes = await fetch(`${base}${vidUploaded.url}`, {
      headers: { Range: "bytes=0-31" },
    });
    expect(rangeRes.status).toBe(206);

    // Corrupt MP4 rejected with 400 on upload
    const corruptForm = new FormData();
    corruptForm.append(
      "file",
      new File([new TextEncoder().encode("not a real mp4")], "broken.mp4", {
        type: "video/mp4",
      }),
    );
    const corruptUpRes = await fetch(`${base}/api/projects/${proj.id}/uploads`, {
      method: "POST",
      body: corruptForm,
    });
    expect(corruptUpRes.status).toBe(400);

    // 2. ZIP import with valid MP4 + corrupt MP4 hydration degradation
    const zipDraft = createSampleDeckDraftIR({ title: "ZIP Video Deck" });
    const mediaScene = zipDraft.scenes.find((s) => s.type === "media")!;
    if (mediaScene.type === "media") {
      mediaScene.assets = [
        {
          id: mediaScene.content.assetId,
          kind: "local-upload",
          prompt: "Screen recording clip",
          path: "assets/demo.mp4",
          mediaType: "video",
          playbackMode: "loop",
        },
      ];
    }
    const videoZip = createZipArchive([
      { name: "draft.ir.json", data: JSON.stringify(zipDraft) },
      { name: "assets/demo.mp4", data: mp4Bytes },
    ]);
    const zipCreateRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/zip" },
      body: new Uint8Array(videoZip),
    });
    expect(zipCreateRes.status).toBe(201);
    const zipCreated = (await zipCreateRes.json()) as {
      project: { id: string; slug: string };
      assets: string[];
    };
    expect(zipCreated.assets).toEqual(["assets/demo.mp4"]);

    const hydValid = await fetch(
      `${base}/api/projects/${zipCreated.project.id}/scenes/${mediaScene.id}/hydrate?sync=true`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sync: true }),
      },
    ).then((r) => r.json());
    const assetId = mediaScene.type === "media" ? mediaScene.content.assetId : "";
    expect(hydValid.scene.resolvedAssets[assetId].status).toBe("ready");
    expect(hydValid.scene.resolvedAssets[assetId].mediaType).toBe("video");
    expect(hydValid.scene.resolvedAssets[assetId].durationSec).toBeGreaterThan(0.8);

    // Overwrite assets/demo.mp4 with corrupt bytes -> graceful degradation on force hydrate
    await Bun.write(
      path.join(dir, "projects", zipCreated.project.slug, "assets", "demo.mp4"),
      "corrupt-mp4-bytes",
    );
    const hydCorrupt = await fetch(
      `${base}/api/projects/${zipCreated.project.id}/scenes/${mediaScene.id}/hydrate?sync=true`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sync: true, force: true }),
      },
    ).then((r) => r.json());
    expect(hydCorrupt.scene.resolvedAssets[assetId].status).toBe("degraded");

    // 3. Workspace Brand Kits CRUD + immutable project snapshot
    const logoBytes = createSolidPng(100, 32, [20, 184, 166, 255]);
    const logoForm = new FormData();
    logoForm.append(
      "file",
      new File([new Uint8Array(logoBytes)], "team-logo.png", { type: "image/png" }),
    );
    const logoUp = (await fetch(`${base}/api/projects/${proj.id}/uploads`, {
      method: "POST",
      body: logoForm,
    }).then((r) => r.json())) as { url: string };

    const putBkRes = await fetch(`${base}/api/brand-kits/acme_team`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Acme Editorial",
        theme: "editorial",
        brandKit: {
          primaryColor: "#C2410C",
          secondaryColor: "#0F766E",
          fontPreset: "editorial-serif",
          imageStylePrefix: "warm editorial paper cut",
          logoUrl: logoUp.url,
          logoPosition: "top-left",
          logoOpacity: 0.9,
        },
      }),
    });
    expect(putBkRes.status).toBe(200);
    const putBkData = (await putBkRes.json()) as {
      brandKit: { id: string; brandKit: { logoUrl?: string } };
    };
    expect(putBkData.brandKit.brandKit.logoUrl).toContain(
      "/api/media/.ppt2vid/brand-kits/assets/",
    );

    const listBk = (await fetch(`${base}/api/brand-kits`).then((r) => r.json())) as {
      brandKits: Array<{ id: string; name: string }>;
    };
    expect(listBk.brandKits.some((b) => b.id === "acme_team")).toBe(true);

    // Create project from Brand Kit template
    const brandedProjRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Branded Snapshot Project",
        brandKitId: "acme_team",
      }),
    });
    expect(brandedProjRes.status).toBe(201);
    const brandedProj = (await brandedProjRes.json()) as {
      project: { id: string; slug: string };
      draftIR: {
        meta: {
          theme: string;
          brandKit?: {
            primaryColor?: string;
            fontPreset?: string;
            logoPath?: string;
            logoUrl?: string;
          };
        };
      };
    };
    expect(brandedProj.draftIR.meta.theme).toBe("editorial");
    expect(brandedProj.draftIR.meta.brandKit?.fontPreset).toBe("editorial-serif");
    expect(brandedProj.draftIR.meta.brandKit?.logoUrl).toContain(
      `/api/media/projects/${brandedProj.project.slug}/assets/`,
    );

    // Mutate and delete the workspace template -> existing project snapshot remains intact
    await fetch(`${base}/api/brand-kits/acme_team`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Acme Updated",
        theme: "tech-dark",
        brandKit: { primaryColor: "#111111", fontPreset: "tech-mono" },
      }),
    });
    const delBkRes = await fetch(`${base}/api/brand-kits/acme_team`, {
      method: "DELETE",
    });
    expect(delBkRes.status).toBe(204);

    const projectAfterDelete = (await fetch(
      `${base}/api/projects/${brandedProj.project.id}`,
    ).then((r) => r.json())) as {
      draftIR: {
        meta: {
          theme: string;
          brandKit?: {
            primaryColor?: string;
            fontPreset?: string;
            logoUrl?: string;
          };
        };
      };
    };
    expect(projectAfterDelete.draftIR.meta.theme).toBe("editorial");
    expect(projectAfterDelete.draftIR.meta.brandKit?.primaryColor).toBe("#C2410C");
    expect(projectAfterDelete.draftIR.meta.brandKit?.fontPreset).toBe(
      "editorial-serif",
    );
    const snapshotLogoRes = await fetch(
      `${base}${projectAfterDelete.draftIR.meta.brandKit?.logoUrl}`,
    );
    expect(snapshotLogoRes.status).toBe(200);
  });

  test("explicit slug conflict returns 409, project/scene/meta modify & preview APIs work, and hydrate/render fail-fast on degraded assets", async () => {
    const { dir, srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    // 1. Explicit slug conflict returns 409 without overwriting existing project
    const s1 = createDefaultScene("cover", "s1_cover");
    const s2 = createDefaultScene("media", "s2_media");
    if (s2.type === "media") {
      s2.assets = [
        {
          id: "hero_pic",
          kind: "local-upload",
          prompt: "Missing local image",
          path: "assets/missing.png",
          fit: "contain",
          fallbackText: "Should fail-fast instead of rendering fallback",
        },
      ];
      s2.content.assetId = "hero_pic";
    }

    const initialDraft: DraftIR = {
      schemaVersion: "1.0",
      meta: createDefaultMeta({ title: "Slug Guard Deck" }),
      scenes: [s1, s2],
    };

    const firstRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: "fixed-slug-deck",
        draftIR: initialDraft,
      }),
    });
    expect(firstRes.status).toBe(201);
    const firstData = (await firstRes.json()) as {
      project: { id: string; slug: string };
      assetWarnings?: Array<{ sceneId: string; assetId: string; message: string }>;
    };
    expect(firstData.project.slug).toBe("fixed-slug-deck");
    expect(firstData.assetWarnings).toHaveLength(1);
    expect(firstData.assetWarnings?.[0]?.assetId).toBe("hero_pic");

    const conflictRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: "fixed-slug-deck",
        title: "Should Not Overwrite",
        draftIR: initialDraft,
      }),
    });
    expect(conflictRes.status).toBe(409);
    const conflictJson = (await conflictRes.json()) as { code?: string };
    expect(conflictJson.code).toBe("E_SLUG_CONFLICT");

    // Verify original project title wasn't clobbered on disk/DB
    const origCheck = (await fetch(`${base}/api/projects/fixed-slug-deck`).then((r) =>
      r.json(),
    )) as { project: { title: string } };
    expect(origCheck.project.title).toBe("Slug Guard Deck");

    // 2. Fail-fast on full hydrate when local-upload file is missing
    const hydFailRes = await fetch(`${base}/api/projects/fixed-slug-deck/hydrate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(hydFailRes.status).toBe(202);
    const { jobId: hydFailJobId } = (await hydFailRes.json()) as { jobId: string };
    let hydJob: { status: string; error_message: string | null } | null = null;
    for (let i = 0; i < 60; i++) {
      hydJob = (await fetch(`${base}/api/jobs/${hydFailJobId}`).then((r) =>
        r.json(),
      )) as { status: string; error_message: string | null };
      if (hydJob.status === "failed" || hydJob.status === "succeeded") break;
      await Bun.sleep(40);
    }
    expect(hydJob?.status).toBe("failed");
    expect(hydJob?.error_message).toContain("Asset hydration failed");

    // 3. Upload valid image + patch scene + patch meta + insert/delete scene + inspect assets/uploads
    const pngBytes = createSolidPng(320, 180, [14, 165, 233, 255]);
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array(pngBytes)], "hero.png", { type: "image/png" }),
    );
    const upRes = await fetch(`${base}/api/projects/fixed-slug-deck/uploads`, {
      method: "POST",
      body: form,
    });
    expect(upRes.status).toBe(201);
    const upData = (await upRes.json()) as { uploadId: string };

    const listUp = (await fetch(`${base}/api/projects/fixed-slug-deck/uploads`).then(
      (r) => r.json(),
    )) as { uploads: Array<{ uploadId: string }> };
    expect(listUp.uploads.some((u) => u.uploadId === upData.uploadId)).toBe(true);

    const patchSceneRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/scenes/s2_media`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holdAfterMs: 1200,
          assets: [
            {
              id: "hero_pic",
              kind: "local-upload",
              prompt: "Valid local upload",
              uploadId: upData.uploadId,
              fit: "contain",
            },
          ],
        }),
      },
    );
    expect(patchSceneRes.status).toBe(200);
    const patchSceneJson = (await patchSceneRes.json()) as {
      valid: boolean;
      assetWarnings?: unknown[];
    };
    expect(patchSceneJson.valid).toBe(true);
    expect(patchSceneJson.assetWarnings).toBeUndefined();

    const getSceneRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/scenes/s2_media`,
    );
    expect(getSceneRes.status).toBe(200);
    const getSceneJson = (await getSceneRes.json()) as {
      scene: { holdAfterMs?: number };
    };
    expect(getSceneJson.scene.holdAfterMs).toBe(1200);

    // Insert & delete a scene
    const addSceneRes = await fetch(`${base}/api/projects/fixed-slug-deck/scenes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scene: createDefaultScene("statement", "s3_extra"),
      }),
    });
    expect(addSceneRes.status).toBe(201);

    const delSceneRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/scenes/s3_extra`,
      { method: "DELETE" },
    );
    expect(delSceneRes.status).toBe(200);

    // Patch meta
    const patchMetaRes = await fetch(`${base}/api/projects/fixed-slug-deck/meta`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme: "clean-light", sfxEnabled: false }),
    });
    expect(patchMetaRes.status).toBe(200);

    const assetsSummary = (await fetch(
      `${base}/api/projects/fixed-slug-deck/assets`,
    ).then((r) => r.json())) as {
      assets: Array<{ sceneId: string; warning: string | null }>;
      uploads: Array<{ uploadId: string }>;
    };
    expect(assetsSummary.assets).toHaveLength(1);
    expect(assetsSummary.assets[0]?.warning).toBeNull();

    // 4. Still-frame preview APIs (stateless POST /api/preview & project GET/POST preview)
    const statelessPngRes = await fetch(`${base}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        draftIR: {
          schemaVersion: "1.0",
          meta: createDefaultMeta({ title: "Preview Smoke", width: 1280, height: 720 }),
          scenes: [createDefaultScene("cover", "p1_cover")],
        },
        frameMode: "end",
      }),
    });
    expect(statelessPngRes.status).toBe(200);
    expect(statelessPngRes.headers.get("Content-Type")).toBe("image/png");
    expect(statelessPngRes.headers.get("X-Scene-Id")).toBe("p1_cover");
    const statelessBytes = new Uint8Array(await statelessPngRes.arrayBuffer());
    const statelessDims = probeImageDimensions(statelessBytes, "image/png");
    expect(statelessDims.width).toBe(1280);
    expect(statelessDims.height).toBe(720);

    const projectJsonPreviewRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/scenes/s2_media/preview?format=json&frameMode=mid`,
    );
    expect(projectJsonPreviewRes.status).toBe(200);
    const projectPreview = (await projectJsonPreviewRes.json()) as {
      mimeType: string;
      imageBase64: string;
      sceneId: string;
      width: number;
      height: number;
    };
    expect(projectPreview.mimeType).toBe("image/png");
    expect(projectPreview.sceneId).toBe("s2_media");
    expect(projectPreview.width).toBe(1920);
    expect(projectPreview.height).toBe(1080);
    const decodedProjectPng = new Uint8Array(
      Buffer.from(projectPreview.imageBase64, "base64"),
    );
    expect(decodedProjectPng.byteLength).toBeGreaterThan(5_000);

    // 5. Extended frameMode (afterReveal:<k>, pct:<0..100>, invalid -> 400) & whole-deck Contact Sheet
    const afterRevealRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/scenes/s2_media/preview?format=json&frameMode=afterReveal:0`,
    );
    expect(afterRevealRes.status).toBe(200);
    const afterRevealJson = (await afterRevealRes.json()) as { frame: number };
    expect(afterRevealJson.frame).toBeGreaterThanOrEqual(6);

    const pctRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/scenes/s2_media/preview?format=json&frameMode=pct:50`,
    );
    expect(pctRes.status).toBe(200);

    const badModeRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/scenes/s2_media/preview?frameMode=bogus`,
    );
    expect(badModeRes.status).toBe(400);

    const outOfRangeRevealRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/scenes/s1_cover/preview?frameMode=afterReveal:99`,
    );
    expect(outOfRangeRevealRes.status).toBe(400);

    // Whole-deck Contact Sheet PNG via GET /api/projects/:id/preview
    const sheetRes = await fetch(
      `${base}/api/projects/fixed-slug-deck/preview?thumbWidth=320&columns=2`,
    );
    expect(sheetRes.status).toBe(200);
    expect(sheetRes.headers.get("Content-Type")).toBe("image/png");
    expect(sheetRes.headers.get("X-Scene-Count")).toBe("2");
    expect(sheetRes.headers.get("X-Columns")).toBe("2");
    expect(sheetRes.headers.get("X-Rows")).toBe("1");
    const sheetBytes = new Uint8Array(await sheetRes.arrayBuffer());
    const sheetDims = probeImageDimensions(sheetBytes, "image/png");
    expect(sheetDims.width).toBeGreaterThan(640);
    expect(sheetDims.height).toBeGreaterThan(180);

    // Whole-deck batch JSON via POST /api/preview?all=true&format=json
    const batchDraftRes = await fetch(`${base}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        all: true,
        format: "json",
        thumbWidth: 320,
        frameMode: "progress:0.75",
        draftIR: {
          schemaVersion: "1.0",
          meta: createDefaultMeta({ title: "Batch Sheet", width: 1280, height: 720 }),
          scenes: [
            createDefaultScene("cover", "b1_cover"),
            createDefaultScene("statement", "b2_stmt"),
          ],
        },
      }),
    });
    expect(batchDraftRes.status).toBe(200);
    const batchJson = (await batchDraftRes.json()) as {
      sceneCount: number;
      scenes: Array<{ sceneId: string; width: number; height: number; imageBase64: string }>;
    };
    expect(batchJson.sceneCount).toBe(2);
    expect(batchJson.scenes[0]?.width).toBe(320);
    expect(batchJson.scenes[0]?.height).toBe(180);
    expect(batchJson.scenes[1]?.sceneId).toBe("b2_stmt");

    // Ensure temp workspace still exists cleanly
    expect(dir.length).toBeGreaterThan(0);
  }, 120_000);

  test("parsePreviewFrameMode and resolvePreviewLocalFrame handle afterReveal, pct, progress, and invalid inputs", () => {
    expect(parsePreviewFrameMode(undefined)).toBe("end");
    expect(parsePreviewFrameMode("afterReveal:2")).toBe("afterReveal:2");
    expect(parsePreviewFrameMode("pct:45")).toBe("pct:45");
    expect(parsePreviewFrameMode("progress:0.5")).toBe("progress:0.5");
    expect(() => parsePreviewFrameMode("unknown")).toThrow();
    expect(() => parsePreviewFrameMode("pct:120")).toThrow();
    expect(() => parsePreviewFrameMode("afterReveal:-1")).toThrow();

    const finalIR = mockHydrate({
      schemaVersion: "1.0",
      meta: createDefaultMeta({ title: "Frame Math" }),
      scenes: [createDefaultScene("steps", "s_steps")],
    });
    const scene = finalIR.scenes[0]!;
    expect(scene.cues.length).toBeGreaterThanOrEqual(2);
    const f0 = resolvePreviewLocalFrame(scene, "afterReveal:0", undefined, 30);
    const f1 = resolvePreviewLocalFrame(scene, "afterReveal:1", undefined, 30);
    expect(f0).toBeGreaterThanOrEqual(scene.cues[0]!.frame);
    expect(f0).toBeLessThan(scene.cues[1]!.frame);
    expect(f1).toBeGreaterThanOrEqual(scene.cues[1]!.frame);

    const p0 = resolvePreviewLocalFrame(scene, "pct:0", undefined, 30);
    const p100 = resolvePreviewLocalFrame(scene, "pct:100", undefined, 30);
    expect(p0).toBe(scene.audio.leadInFrames);
    expect(p100).toBe(scene.durationInFrames - scene.audio.tailPaddingFrames - 1);
  });

  test("supports pre-hydration estimate, semantic check, portrait/teaser derive, onlyFailed hydration, and layout overflow inspection", async () => {
    const { srv } = await startTestServer();
    const base = srv.url.replace(/\/+$/, "");

    const sampleDraft = createSampleDeckDraftIR({
      title: "Full Lifecycle Deck",
      targetTotalDurationSec: 120,
    });
    if (sampleDraft.scenes[0]?.type === "cover") {
      sampleDraft.scenes[0].content.heroLayout = "split-media";
      sampleDraft.scenes[0].content.assetId = "cover_hero";
      sampleDraft.scenes[0].assets = [
        {
          id: "cover_hero",
          kind: "ai-image",
          prompt: "Tech keynote cover visual",
          aspectRatio: "16:9",
        },
      ];
    }
    sampleDraft.scenes.push(createDefaultScene("cards", "s8_cards"));
    sampleDraft.scenes.push(createDefaultScene("timeline", "s9_timeline"));

    // 1. /api/validate returns estimate and warnings alongside valid/issues
    const valRes = await fetch(`${base}/api/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sampleDraft),
    });
    expect(valRes.status).toBe(200);
    const valJson = (await valRes.json()) as {
      valid: boolean;
      estimate: { totalDurationSec: number; sceneCount: number; aiImageCount: number };
      warnings: unknown[];
    };
    expect(valJson.valid).toBe(true);
    expect(valJson.estimate.sceneCount).toBe(sampleDraft.scenes.length);
    expect(valJson.estimate.totalDurationSec).toBeGreaterThan(20);
    expect(valJson.estimate.aiImageCount).toBeGreaterThanOrEqual(1);

    // 2. Create project & check /estimate + /semantic-check
    const createRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftIR: sampleDraft }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { project: { id: string } };
    const projectId = created.project.id;

    const estRes = await fetch(`${base}/api/projects/${projectId}/estimate`);
    expect(estRes.status).toBe(200);
    const estJson = (await estRes.json()) as {
      valid: boolean;
      estimate: { pendingHydrationSceneCount: number; scenes: Array<{ rhythmBlocks: unknown[] }> };
    };
    expect(estJson.valid).toBe(true);
    expect(estJson.estimate.pendingHydrationSceneCount).toBe(sampleDraft.scenes.length);
    expect(estJson.estimate.scenes[0]!.rhythmBlocks.length).toBeGreaterThan(0);

    const semRes = await fetch(`${base}/api/projects/${projectId}/semantic-check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ useLLM: false }),
    });
    expect(semRes.status).toBe(200);
    const semJson = (await semRes.json()) as { valid: boolean; semanticIssues: unknown[] };
    expect(semJson.valid).toBe(true);

    // 3. Derive 9:16 portrait project
    const portraitRes = await fetch(`${base}/api/projects/${projectId}/derive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "portrait" }),
    });
    expect(portraitRes.status).toBe(201);
    const portraitJson = (await portraitRes.json()) as {
      project: { id: string };
      draftIR: DraftIR;
    };
    expect(portraitJson.project.id).not.toBe(projectId);
    expect(portraitJson.draftIR.meta.width).toBe(1080);
    expect(portraitJson.draftIR.meta.height).toBe(1920);

    // 4. Derive 15s teaser project
    const teaserRes = await fetch(`${base}/api/projects/${projectId}/derive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "teaser", targetDurationSec: 15, useLLM: false }),
    });
    expect(teaserRes.status).toBe(201);
    const teaserJson = (await teaserRes.json()) as {
      project: { id: string };
      draftIR: DraftIR;
      estimate: { totalDurationSec: number };
    };
    expect(teaserJson.draftIR.scenes.length).toBeLessThan(sampleDraft.scenes.length);
    expect(teaserJson.estimate.totalDurationSec).toBeLessThanOrEqual(25);

    // 5. Hydrate teaser with onlyFailed=false and inspect structured job details.sceneStates
    const hydRes = await fetch(`${base}/api/projects/${teaserJson.project.id}/hydrate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ onlyFailed: true }),
    });
    expect(hydRes.status).toBe(202);
    const { jobId } = (await hydRes.json()) as { jobId: string };
    type PolledJob = {
      status: string;
      details?: { sceneStates?: Array<{ sceneId: string; status: string }> };
    };
    let finalJob: PolledJob | null = null;
    for (let i = 0; i < 80; i++) {
      finalJob = (await fetch(`${base}/api/jobs/${jobId}`).then((r) => r.json())) as PolledJob;
      if (finalJob.status === "succeeded" || finalJob.status === "failed") break;
      await Bun.sleep(40);
    }
    expect(finalJob?.status).toBe("succeeded");
    expect(finalJob?.details?.sceneStates?.length).toBe(teaserJson.draftIR.scenes.length);

    // 6. Preview with checkOverflow=true + stateless local-upload assetWarnings
    const mediaDraft: DraftIR = {
      schemaVersion: "1.0",
      meta: createDefaultMeta({ title: "Preview Diagnostics" }),
      scenes: [
        {
          ...createDefaultScene("media", "s_local_missing"),
          assets: [
            {
              id: "hero_diagram",
              kind: "local-upload",
              prompt: "",
              path: "assets/diagram.png",
            },
          ],
        } as DraftIR["scenes"][number],
      ],
    };
    const prevDiagRes = await fetch(`${base}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        draftIR: mediaDraft,
        format: "json",
        checkOverflow: true,
      }),
    });
    expect(prevDiagRes.status).toBe(200);
    const prevDiag = (await prevDiagRes.json()) as {
      assetWarnings?: Array<{ sceneId: string; errorMessage: string }>;
      layoutWarnings?: unknown[];
    };
    expect(prevDiag.assetWarnings?.length).toBe(1);
    expect(prevDiag.assetWarnings?.[0]?.errorMessage).toContain("projectId");
    expect(Array.isArray(prevDiag.layoutWarnings)).toBe(true);

    // 7. Default PNG & Contact Sheet overflow/asset/player headers + clip & filmstrip transition preview
    const teaserProjectId = teaserJson.project.id;
    const teaserScene0 = teaserJson.draftIR.scenes[0]!.id;
    const teaserScene1 = teaserJson.draftIR.scenes[1]!.id;

    const defaultPngRes = await fetch(
      `${base}/api/projects/${teaserProjectId}/scenes/${teaserScene0}/preview`,
    );
    expect(defaultPngRes.status).toBe(200);
    expect(defaultPngRes.headers.get("Content-Type")).toBe("image/png");
    expect(defaultPngRes.headers.get("X-Layout-Overflow-Count")).not.toBeNull();
    expect(defaultPngRes.headers.get("X-Asset-Warnings-Count")).toBe("0");
    expect(defaultPngRes.headers.get("X-Player-Url")).toContain("project=");
    expect(defaultPngRes.headers.get("X-Player-Url")).toContain(
      `scene=${encodeURIComponent(teaserScene0)}`,
    );

    // Stateless PNG with degraded local-upload asset -> X-Asset-Warnings-Count & X-Asset-Warnings
    const degradedPngRes = await fetch(`${base}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftIR: mediaDraft }),
    });
    expect(degradedPngRes.status).toBe(200);
    expect(degradedPngRes.headers.get("Content-Type")).toBe("image/png");
    expect(degradedPngRes.headers.get("X-Layout-Overflow-Count")).not.toBeNull();
    expect(degradedPngRes.headers.get("X-Asset-Warnings-Count")).toBe("1");
    expect(degradedPngRes.headers.get("X-Asset-Warnings")).toContain(
      "s_local_missing/hero_diagram",
    );
    expect(degradedPngRes.headers.get("X-Asset-Warnings")).toContain("projectId");

    const defaultSheetRes = await fetch(
      `${base}/api/projects/${teaserProjectId}/preview?thumbWidth=240&columns=2`,
    );
    expect(defaultSheetRes.status).toBe(200);
    expect(defaultSheetRes.headers.get("Content-Type")).toBe("image/png");
    expect(defaultSheetRes.headers.get("X-Layout-Overflow-Count")).not.toBeNull();

    // Invalid format & clipScope -> 400
    const badFormatRes = await fetch(
      `${base}/api/projects/${teaserProjectId}/scenes/${teaserScene0}/preview?format=avi`,
    );
    expect(badFormatRes.status).toBe(400);
    const badScopeRes = await fetch(
      `${base}/api/projects/${teaserProjectId}/scenes/${teaserScene0}/preview?format=mp4&clipScope=bogus`,
    );
    expect(badScopeRes.status).toBe(400);

    // Filmstrip transition preview (iris/fade)
    const transitionStripRes = await fetch(
      `${base}/api/projects/${teaserProjectId}/scenes/${teaserScene1}/preview?format=filmstrip&clipScope=transition&filmstripFrames=4&thumbWidth=240`,
    );
    expect(transitionStripRes.status).toBe(200);
    expect(transitionStripRes.headers.get("Content-Type")).toBe("image/png");
    expect(transitionStripRes.headers.get("X-Preview-Format")).toBe("filmstrip");
    expect(transitionStripRes.headers.get("X-Clip-Scope")).toBe("transition");
    expect(transitionStripRes.headers.get("X-Filmstrip-Frames")).toBe("4");
    expect(transitionStripRes.headers.get("X-Layout-Overflow-Count")).not.toBeNull();
    const stripDims = probeImageDimensions(
      new Uint8Array(await transitionStripRes.arrayBuffer()),
      "image/png",
    );
    expect(stripDims.width).toBeGreaterThan(240);

    // MP4 transition clip preview (fast low-res H.264) in mock state
    const transitionMp4Res = await fetch(`${base}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "mp4",
        clipScope: "transition",
        sceneId: "t2_stmt",
        width: 320,
        clipFps: 10,
        draftIR: {
          schemaVersion: "1.0",
          meta: createDefaultMeta({
            title: "Transition Clip Smoke",
            width: 1280,
            height: 720,
          }),
          scenes: [
            { ...createDefaultScene("cover", "t1_cover"), transition: "iris" },
            createDefaultScene("statement", "t2_stmt"),
          ],
        },
      }),
    });
    expect(transitionMp4Res.status).toBe(200);
    expect(transitionMp4Res.headers.get("Content-Type")).toBe("video/mp4");
    expect(transitionMp4Res.headers.get("X-Clip-Scope")).toBe("transition");
    expect(transitionMp4Res.headers.get("X-Transition-Type")).toBe("iris");
    expect(transitionMp4Res.headers.get("X-Hydration-State")).toBe("mock");
    expect(transitionMp4Res.headers.get("X-Layout-Overflow-Count")).not.toBeNull();
    const mp4Bytes = new Uint8Array(await transitionMp4Res.arrayBuffer());
    expect(mp4Bytes.byteLength).toBeGreaterThan(1_000);
    expect(Buffer.from(mp4Bytes.slice(4, 8)).toString("ascii")).toBe("ftyp");
  }, 180_000);
});

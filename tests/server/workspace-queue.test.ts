import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AppContext } from "../../src/server/app-context";
import { loadConfig } from "../../src/server/config";
import { SqliteJobQueue } from "../../src/server/adapters/queue";
import { openWorkspaceDatabase } from "../../src/server/db/client";
import { runMigrations } from "../../src/server/db/migrations";
import { JobRepository, ProjectRepository } from "../../src/server/db/repositories";
import {
  OpenAICompatibleLLMProvider,
  type LLMJsonRequest,
  type LLMProvider,
} from "../../src/server/providers/llm";
import { generateDraftIR, rewriteScene } from "../../src/server/services/script-generator";
import {
  WorkspaceService,
  buildOutputStem,
  formatOrientationTag,
  formatRenderVersion,
  sanitizeOutputProjectName,
} from "../../src/server/services/workspace-service";
import { NonRetryableError, isNonRetryableError } from "../../src/server/utils/errors";
import { createDefaultScene, createSampleDeckDraftIR } from "../../src/shared/ir";

const tempDirs: string[] = [];

async function makeTempWorkspace() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-test-"));
  tempDirs.push(dir);
  const workspace = new WorkspaceService(dir);
  await workspace.ensureInitialized();
  const db = openWorkspaceDatabase(dir);
  return { dir, workspace, db };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("WorkspaceService & ProjectRepository reindex", () => {
  test("creates self-contained project dir, hardlinks cache files, and syncs deletion on reindex", async () => {
    const { workspace, db } = await makeTempWorkspace();
    try {
      const projects = new ProjectRepository(db);
      const draft = createSampleDeckDraftIR();

      const { meta } = await workspace.createProjectDir({
        id: "proj_1",
        title: "Test Deck",
        sourceMarkdown: "# Test Deck\nHello",
        draftIR: draft,
        status: "ready_for_review",
      });

      const cacheFile = path.join(workspace.ttsCacheDir, "abc123.wav");
      await workspace.atomicWriteBytes(cacheFile, new Uint8Array([1, 2, 3, 4]));
      const targetAudio = path.join(
        workspace.getProjectSubPaths(meta.slug).audioDir,
        "s1.wav",
      );
      const matMode = await workspace.materializeFile(cacheFile, targetAudio);
      expect(matMode).toBe("hardlink");

      const [srcSt, dstSt] = await Promise.all([stat(cacheFile), stat(targetAudio)]);
      expect(srcSt.ino).toBe(dstSt.ino);

      const files = await workspace.listProjectFiles(meta.slug);
      expect(files.some((f) => f.path === "draft.ir.json")).toBe(true);
      expect(files.some((f) => f.path === "audio/s1.wav")).toBe(true);

      const scan1 = await projects.reindexWorkspace(workspace);
      expect(scan1.indexed).toBe(1);
      expect(projects.findById("proj_1")?.slug).toBe(meta.slug);

      // Deleting project directory removes DB row upon reindex
      await workspace.deleteProjectDir(meta.slug);
      const scan2 = await projects.reindexWorkspace(workspace);
      expect(scan2.removed).toBe(1);
      expect(projects.findById("proj_1")).toBeNull();
    } finally {
      db.close();
    }
  });
});

describe("SqliteJobQueue dual-pool atomic claim & stale recovery", () => {
  test("claims jobs atomically without duplicate execution and recovers stale running jobs", async () => {
    const { workspace, db } = await makeTempWorkspace();
    const queue = new SqliteJobQueue(db, {
      ioConcurrency: 3,
      renderConcurrency: 1,
      pollIntervalMs: 25,
      staleTimeoutMs: 200,
      baseBackoffMs: 20,
    });

    try {
      const projects = new ProjectRepository(db);
      const { meta } = await workspace.createProjectDir({
        id: "proj_q1",
        title: "Queue Project",
        sourceMarkdown: "# Queue",
      });
      await projects.reindexWorkspace(workspace);

      const executions = new Map<string, number>();
      queue.registerHandler("hydrate_scene", async ({ job }) => {
        executions.set(job.id, (executions.get(job.id) ?? 0) + 1);
        await Bun.sleep(20);
      });

      const jobRepo = new JobRepository(db);
      const j1 = await queue.enqueue({
        projectId: meta.id,
        pool: "io",
        type: "hydrate_scene",
        payload: { sceneId: "s1" },
      });
      const j2 = await queue.enqueue({
        projectId: meta.id,
        pool: "io",
        type: "hydrate_scene",
        payload: { sceneId: "s2" },
      });

      // Simulate stale running job from crashed worker
      const staleTime = Date.now() - 10_000;
      jobRepo.insert({
        id: "job_stale",
        project_id: meta.id,
        batch_id: null,
        pool: "io",
        type: "hydrate_scene",
        payload_json: JSON.stringify({ sceneId: "s3" }),
        status: "running",
        progress: 40,
        stage_message: "running",
        attempts: 1,
        max_attempts: 3,
        run_after: staleTime,
        worker_id: "dead-worker",
        heartbeat_at: staleTime,
        error_message: null,
        created_at: staleTime,
        updated_at: staleTime,
      });

      queue.start();

      for (let i = 0; i < 60; i++) {
        const s1 = jobRepo.findById(j1.id)?.status;
        const s2 = jobRepo.findById(j2.id)?.status;
        const s3 = jobRepo.findById("job_stale")?.status;
        if (s1 === "succeeded" && s2 === "succeeded" && s3 === "succeeded") {
          break;
        }
        await Bun.sleep(25);
      }

      expect(executions.get(j1.id)).toBe(1);
      expect(executions.get(j2.id)).toBe(1);
      expect(executions.get("job_stale")).toBe(1);
      expect(jobRepo.findById("job_stale")?.status).toBe("succeeded");
    } finally {
      await queue.stop();
      db.close();
    }
  });

  test("marks job failed immediately without retries on NonRetryableError", async () => {
    const { workspace, db } = await makeTempWorkspace();
    const queue = new SqliteJobQueue(db, {
      pollIntervalMs: 20,
      baseBackoffMs: 10,
    });

    try {
      const projects = new ProjectRepository(db);
      const { meta } = await workspace.createProjectDir({
        id: "proj_q_nonretry",
        title: "NonRetry Project",
        sourceMarkdown: "# NonRetry",
      });
      await projects.reindexWorkspace(workspace);

      let executions = 0;
      queue.registerHandler("render", async () => {
        executions += 1;
        throw new NonRetryableError("Doubao TTS HTTP 403: forbidden", 403);
      });

      const jobRepo = new JobRepository(db);
      const job = await queue.enqueue({
        projectId: meta.id,
        pool: "render",
        type: "render",
        payload: {},
        maxAttempts: 3,
      });

      queue.start();

      for (let i = 0; i < 40; i++) {
        const cur = jobRepo.findById(job.id);
        if (cur?.status === "failed") break;
        await Bun.sleep(20);
      }

      const finalJob = jobRepo.findById(job.id);
      expect(finalJob?.status).toBe("failed");
      expect(finalJob?.attempts).toBe(1);
      expect(finalJob?.error_message).toContain("403");
      expect(executions).toBe(1);
    } finally {
      await queue.stop();
      db.close();
    }
  });
});

describe("script-generator local self-healing & rewriteScene", () => {
  test("heals overflowing scene locally within 3 rounds without regenerating whole deck", async () => {
    const validDeck = createSampleDeckDraftIR();
    const brokenDeck = structuredClone(validDeck);
    if (brokenDeck.scenes[2]?.type === "steps") {
      brokenDeck.scenes[2].content.title =
        "这个步骤标题故意写得超级无敌长用来触发局部自愈修复流程测试";
    }

    const calls: string[] = [];
    const healingLlm: LLMProvider = {
      name: "test-heal",
      async generateStructured<T>(req: LLMJsonRequest<T>) {
        calls.push(req.schemaName);
        if (req.schemaName === "DraftIR") {
          return { data: brokenDeck as unknown as T };
        }
        return { data: validDeck.scenes[2] as unknown as T };
      },
    };

    const res = await generateDraftIR({
      outline: "# Demo",
      llm: healingLlm,
    });

    expect(res.status).toBe("ready_for_review");
    expect(res.validation.valid).toBe(true);
    expect(res.healAttempts).toBe(1);
    expect(calls).toEqual(["DraftIR", "DraftScene"]);
  });

  test("marks validation_failed when scene remains invalid after 3 heal rounds", async () => {
    const brokenDeck = createSampleDeckDraftIR();
    if (brokenDeck.scenes[0]?.type === "cover") {
      brokenDeck.scenes[0].content.title =
        "永远修不好的一段超长封面标题文字超过了二十字符上限";
    }

    const failingLlm: LLMProvider = {
      name: "test-fail",
      async generateStructured<T>(req: LLMJsonRequest<T>) {
        if (req.schemaName === "DraftIR") {
          return { data: brokenDeck as unknown as T };
        }
        return { data: brokenDeck.scenes[0] as unknown as T };
      },
    };

    const res = await generateDraftIR({
      outline: "# Fail",
      llm: failingLlm,
    });

    expect(res.status).toBe("validation_failed");
    expect(res.validation.valid).toBe(false);
    expect(res.healAttempts).toBe(3);

    // Also test single-scene rewrite
    const rewriteLlm: LLMProvider = {
      name: "test-rewrite",
      async generateStructured<T>() {
        return { data: createDefaultScene("compare", "custom_id") as unknown as T };
      },
    };
    const rw = await rewriteScene({
      draftIR: createSampleDeckDraftIR(),
      sceneIndex: 1,
      instruction: "Switch to compare layout",
      targetType: "compare",
      llm: rewriteLlm,
    });
    expect(rw.validation.valid).toBe(true);
    expect(rw.scene.id).toBe(createSampleDeckDraftIR().scenes[1]!.id);
    expect(rw.scene.type).toBe("compare");
  });

  test("OpenAICompatibleLLMProvider falls back to json_object on too-many-states 400 and throws NonRetryableError on fatal 4xx", async () => {
    const formats: string[] = [];
    const fallbackFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        response_format?: { type?: string };
      };
      formats.push(body.response_format?.type ?? "");
      if (formats.length === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 400,
              message: "The specified schema produces a constraint that has too many states for serving.",
            },
          }),
          { status: 400 },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const llm = new OpenAICompatibleLLMProvider({
      baseUrl: "https://llm.example.com/v1",
      apiKey: "test-key",
      model: "test-model",
      fetchImpl: fallbackFetch,
    });

    const okRes = await llm.generateStructured<{ ok: boolean }>({
      systemPrompt: "sys",
      userPrompt: "usr",
      schemaName: "Ping",
      jsonSchema: { type: "object", properties: { ok: { type: "boolean" } } },
    });
    expect(okRes.data.ok).toBe(true);
    expect(formats).toEqual(["json_schema", "json_object"]);

    const fatalFetch = (async () =>
      new Response(JSON.stringify({ error: "invalid api key" }), {
        status: 401,
      })) as unknown as typeof fetch;

    const fatalLlm = new OpenAICompatibleLLMProvider({
      baseUrl: "https://llm.example.com/v1",
      apiKey: "bad-key",
      model: "test-model",
      fetchImpl: fatalFetch,
    });

    let caught: unknown;
    try {
      await fatalLlm.generateStructured({
        systemPrompt: "sys",
        userPrompt: "usr",
        schemaName: "Ping",
        jsonSchema: { type: "object" },
      });
    } catch (err) {
      caught = err;
    }
    expect(isNonRetryableError(caught)).toBe(true);
  });

  test("generateDraftIR injects reference materials and uploadedAssets into LLM prompt", async () => {
    const validDeck = createSampleDeckDraftIR();
    let capturedPrompt = "";
    const mockLlm: LLMProvider = {
      name: "test-materials",
      async generateStructured<T>(req: LLMJsonRequest<T>) {
        capturedPrompt = req.userPrompt;
        return { data: validDeck as unknown as T };
      },
    };

    const res = await generateDraftIR({
      outline: "# Main Outline",
      materials: [
        { name: "architecture.md", content: "## System Overview\nLatency 42ms" },
      ],
      uploadedAssets: [
        {
          uploadId: "upl_demo123",
          originalName: "topology.png",
          width: 1280,
          height: 720,
          mimeType: "image/png",
        },
      ],
      llm: mockLlm,
    });

    expect(res.validation.valid).toBe(true);
    expect(capturedPrompt).toContain("### Material: architecture.md");
    expect(capturedPrompt).toContain("Latency 42ms");
    expect(capturedPrompt).toContain('uploadId="upl_demo123"');
    expect(capturedPrompt).toContain('file="topology.png"');
  });
});

describe("Output video naming & render version tracking", () => {
  test("formats 项目名-版本号-横竖标记 stem and detects max output version on disk", async () => {
    expect(sanitizeOutputProjectName("AI 自动化演示系统介绍")).toBe(
      "AI-自动化演示系统介绍",
    );
    expect(sanitizeOutputProjectName("C# / .NET 8: Demo?")).toBe(
      "C-.NET-8-Demo",
    );
    expect(formatRenderVersion(1)).toBe("v01");
    expect(formatRenderVersion(12)).toBe("v12");
    expect(formatOrientationTag(1920, 1080)).toBe("横屏");
    expect(formatOrientationTag(1080, 1920)).toBe("竖屏");

    expect(
      buildOutputStem({
        title: "AI 自动化演示系统介绍",
        version: 1,
        width: 1920,
        height: 1080,
      }),
    ).toBe("AI-自动化演示系统介绍-v01-横屏");

    expect(
      buildOutputStem({
        title: "AI 自动化演示系统介绍",
        version: 2,
        width: 1080,
        height: 1920,
      }),
    ).toBe("AI-自动化演示系统介绍-v02-竖屏");

    const { workspace, db } = await makeTempWorkspace();
    try {
      const projects = new ProjectRepository(db);
      const { meta } = await workspace.createProjectDir({
        id: "proj_ver_1",
        title: "版本测试项目",
        sourceMarkdown: "# 版本测试项目",
        status: "hydrated",
      });
      await projects.reindexWorkspace(workspace);

      expect(await workspace.getMaxOutputVersion(meta.slug)).toBe(0);
      expect(projects.findById(meta.id)?.render_version).toBe(0);

      const v1 = workspace.getVersionedOutputPaths(meta.slug, {
        title: meta.title,
        version: 1,
        width: 1920,
        height: 1080,
      });
      await workspace.atomicWriteBytes(v1.outputMp4, new Uint8Array([0]));

      const v2 = workspace.getVersionedOutputPaths(meta.slug, {
        title: meta.title,
        version: 2,
        width: 1080,
        height: 1920,
      });
      await workspace.atomicWriteBytes(v2.outputMp4, new Uint8Array([0]));

      expect(await workspace.getMaxOutputVersion(meta.slug)).toBe(2);

      // Reindex picks up max version from disk even when meta.renderVersion was missing
      await projects.reindexWorkspace(workspace);
      expect(projects.findById(meta.id)?.render_version).toBe(2);

      // Explicit updateOutputs advances render_version even if files are pruned
      projects.updateOutputs(
        meta.id,
        workspace.toWorkspaceRelativePath(v2.outputMp4),
        workspace.toWorkspaceRelativePath(v2.outputSrt),
        "completed",
        3,
      );
      expect(projects.findById(meta.id)?.render_version).toBe(3);
    } finally {
      db.close();
    }
  });

  test("runMigrations adds render_version column to legacy projects table", () => {
    const db = new Database(":memory:");
    try {
      db.exec(`
        CREATE TABLE projects (
          id TEXT PRIMARY KEY,
          slug TEXT UNIQUE NOT NULL,
          dir_path TEXT NOT NULL,
          title TEXT NOT NULL,
          status TEXT NOT NULL,
          draft_mtime_ms INTEGER,
          validation_issues_json TEXT,
          output_video_path TEXT,
          output_srt_path TEXT,
          error_message TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
      runMigrations(db);
      const cols = db.query("PRAGMA table_info(projects)").all() as Array<{
        name: string;
      }>;
      expect(cols.some((c) => c.name === "render_version")).toBe(true);
    } finally {
      db.close();
    }
  });

  test("AppContext render job increments version on every render and reflects orientation", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-render-ver-"));
    tempDirs.push(dir);
    const config = loadConfig({
      WORKSPACE_DIR: dir,
      LLM_PROVIDER: "mock",
      TTS_PROVIDER: "mock",
      IMAGE_PROVIDER: "mock",
    });

    const ctx = new AppContext(config, { startQueue: true });
    await ctx.init();
    try {
      const draft = createSampleDeckDraftIR({ title: "版本递增测试" });
      const { meta } = await ctx.workspace.createProjectDir({
        id: "proj_ver_inc",
        title: draft.meta.title,
        sourceMarkdown: "# 版本递增测试",
        draftIR: draft,
        status: "ready_for_review",
      });
      ctx.projectRepo.upsert({
        id: meta.id,
        slug: meta.slug,
        dir_path: `projects/${meta.slug}`,
        title: meta.title,
        status: meta.status,
        draft_mtime_ms: null,
        validation_issues_json: "[]",
        output_video_path: null,
        output_srt_path: null,
        render_version: 0,
        error_message: null,
        created_at: meta.createdAt,
        updated_at: meta.updatedAt,
      });

      // Stub renderRawVideo to produce a tiny valid raw MP4 quickly via FFmpeg
      ctx.renderService.renderRawVideo = async ({ rawMp4Path }) => {
        await mkdir(path.dirname(rawMp4Path), { recursive: true });
        const proc = Bun.spawn(
          [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=160x90:r=30:d=0.3",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo:d=0.3",
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            "-shortest",
            rawMp4Path,
          ],
          { stdout: "pipe", stderr: "pipe" },
        );
        const exitCode = await proc.exited;
        if (exitCode !== 0) {
          throw new Error(`ffmpeg stub failed with code ${exitCode}`);
        }
        return { rawMp4Path };
      };

      const waitForJob = async (jobId: string) => {
        for (let i = 0; i < 200; i++) {
          const j = ctx.jobRepo.findById(jobId);
          if (j?.status === "succeeded") return j;
          if (j?.status === "failed") {
            throw new Error(`Render job failed: ${j.error_message}`);
          }
          await Bun.sleep(50);
        }
        throw new Error(`Timed out waiting for job ${jobId}`);
      };

      // First render (16:9 landscape -> v01-横屏)
      const job1 = await ctx.queue.enqueue({
        projectId: meta.id,
        pool: "render",
        type: "render",
        payload: {},
      });
      await waitForJob(job1.id);

      const after1 = ctx.projectRepo.findById(meta.id)!;
      expect(after1.render_version).toBe(1);
      expect(after1.output_video_path).toBe(
        `projects/${meta.slug}/output/版本递增测试-v01-横屏.mp4`,
      );
      expect(after1.output_srt_path).toBe(
        `projects/${meta.slug}/output/版本递增测试-v01-横屏.srt`,
      );

      // Switch project to portrait (9:16) and clear final.ir.json so re-hydration picks up new dimensions
      const portraitDraft = {
        ...draft,
        meta: { ...draft.meta, width: 1080, height: 1920 },
      };
      await ctx.workspace.writeDraftIR(meta.slug, portraitDraft);
      await rm(ctx.workspace.getProjectSubPaths(meta.slug).finalIrJson, {
        force: true,
      });

      // Second render (9:16 portrait -> v02-竖屏)
      const job2 = await ctx.queue.enqueue({
        projectId: meta.id,
        pool: "render",
        type: "render",
        payload: {},
      });
      await waitForJob(job2.id);

      const after2 = ctx.projectRepo.findById(meta.id)!;
      expect(after2.render_version).toBe(2);
      expect(after2.output_video_path).toBe(
        `projects/${meta.slug}/output/版本递增测试-v02-竖屏.mp4`,
      );
      expect(after2.output_srt_path).toBe(
        `projects/${meta.slug}/output/版本递增测试-v02-竖屏.srt`,
      );

      // Both v01 and v02 artifacts remain on disk
      const diskMeta = await ctx.workspace.readProjectMeta(meta.slug);
      expect(diskMeta?.renderVersion).toBe(2);
      expect(
        await Bun.file(
          path.join(dir, after1.output_video_path!),
        ).exists(),
      ).toBe(true);
      expect(
        await Bun.file(
          path.join(dir, after2.output_video_path!),
        ).exists(),
      ).toBe(true);
    } finally {
      await ctx.dispose();
    }
  });
});

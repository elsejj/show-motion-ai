import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { LocalStorageAdapter } from "../../src/server/adapters/storage";
import { loadConfig } from "../../src/server/config";
import { openWorkspaceDatabase } from "../../src/server/db/client";
import {
  CacheRepository,
  ProjectRepository,
  UploadRepository,
} from "../../src/server/db/repositories";
import { MockImageProvider } from "../../src/server/providers/image";
import { MockLLMProvider } from "../../src/server/providers/llm";
import { MockTTSProvider } from "../../src/server/providers/tts";
import {
  hydrateProject,
  hydrateSingleScene,
} from "../../src/server/services/scene-hydrator";
import { generateDraftIR } from "../../src/server/services/script-generator";
import { WorkspaceService } from "../../src/server/services/workspace-service";

const cleanupQueue: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanupQueue.length > 0) {
    const fn = cleanupQueue.pop()!;
    await fn();
  }
});

describe("End-to-end M2 hydration & cache hit integration", () => {
  test("generate -> validate -> hydrate -> edit single scene narration -> rehydrate hits 100% cache on unchanged scenes & assets", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-hyd-"));
    const config = loadConfig({
      WORKSPACE_DIR: dir,
      LLM_PROVIDER: "mock",
      TTS_PROVIDER: "mock",
      IMAGE_PROVIDER: "mock",
    });

    const workspace = new WorkspaceService(dir);
    await workspace.ensureInitialized();
    const db = openWorkspaceDatabase(dir);
    const storage = new LocalStorageAdapter(workspace);
    const cacheRepo = new CacheRepository(db);
    const uploadRepo = new UploadRepository(db);
    const projectRepo = new ProjectRepository(db);

    let ttsCalls = 0;
    const baseTts = new MockTTSProvider();
    const countingTts = {
      name: baseTts.name,
      async synthesize(input: Parameters<typeof baseTts.synthesize>[0]) {
        ttsCalls += 1;
        return baseTts.synthesize(input);
      },
    };

    let imgCalls = 0;
    const baseImg = new MockImageProvider();
    const countingImg = {
      name: baseImg.name,
      async generate(input: Parameters<typeof baseImg.generate>[0]) {
        imgCalls += 1;
        return baseImg.generate(input);
      },
    };

    cleanupQueue.push(async () => {
      db.close();
      await rm(dir, { recursive: true, force: true });
    });

    // 1. Generate & validate DraftIR
    const llm = new MockLLMProvider();
    const gen = await generateDraftIR({
      outline: "# AI 自动化演示系统\n- 架构\n- 指标",
      llm,
    });
    expect(gen.validation.valid).toBe(true);
    expect(gen.status).toBe("ready_for_review");

    // Ensure at least one ai-image asset and one mermaid asset exist
    const draft = gen.draftIR;
    if (draft.scenes[6]?.type === "media") {
      draft.scenes[6].assets = [
        {
          id: "arch_diagram",
          kind: "ai-image",
          prompt: "Clean futuristic pipeline diagram",
          aspectRatio: "16:9",
        },
      ];
    }

    const { meta, draftMtimeMs } = await workspace.createProjectDir({
      id: "proj_int_1",
      title: draft.meta.title,
      sourceMarkdown: "# AI 自动化演示系统",
      draftIR: draft,
      status: gen.status,
    });

    projectRepo.upsert({
      id: meta.id,
      slug: meta.slug,
      dir_path: `projects/${meta.slug}`,
      title: meta.title,
      status: meta.status,
      draft_mtime_ms: draftMtimeMs,
      validation_issues_json: "[]",
      output_video_path: null,
      output_srt_path: null,
      render_version: 0,
      error_message: null,
      created_at: meta.createdAt,
      updated_at: meta.updatedAt,
    });

    const deps = {
      config,
      workspace,
      storage,
      cacheRepo,
      uploadRepo,
      ttsProvider: countingTts,
      aligner: null,
      imageProvider: countingImg,
    };

    // 2. First full hydration
    const first = await hydrateProject(deps, {
      projectId: meta.id,
      projectSlug: meta.slug,
      draftIR: draft,
    });

    expect(first.finalIR.meta.isMock).toBe(false);
    expect(first.finalIR.scenes).toHaveLength(7);
    expect(first.stats.audioSynthesized).toBe(7);
    expect(first.stats.assetGenerated).toBe(1);
    expect(ttsCalls).toBeGreaterThanOrEqual(7);
    expect(imgCalls).toBe(1);

    // Verify FinalIR persisted and audio/assets materialized via hardlink
    const diskFinal = await workspace.readFinalIR(meta.slug);
    expect(diskFinal?.meta.totalDurationInFrames).toBe(
      first.finalIR.meta.totalDurationInFrames,
    );
    const firstAudioRel = first.finalIR.scenes[0]!.audio.url!.replace(
      "/api/media/",
      "",
    );
    const firstAudioAbs = path.join(workspace.workspaceDir, firstAudioRel);
    const st = await stat(firstAudioAbs);
    expect(st.nlink).toBeGreaterThanOrEqual(2);

    // 3. Edit ONLY scene 6 narration (media scene) and re-hydrate
    const ttsCallsBeforeEdit = ttsCalls;
    const imgCallsBeforeEdit = imgCalls;

    const editedDraft = structuredClone(draft);
    editedDraft.scenes[6]!.narration =
      "这是修改后的第七页旁白。[show:pt_1]改旁白时绝对不应该重新生成视觉配图。[show:pt_2]";
    await workspace.writeDraftIR(meta.slug, editedDraft);

    const second = await hydrateProject(deps, {
      projectId: meta.id,
      projectSlug: meta.slug,
      draftIR: editedDraft,
    });

    // Unmodified 6 scenes hit 100% scene cache; scene 6 re-synthesizes audio ONLY, hitting 100% asset cache
    expect(second.stats.sceneCacheHits).toBe(6);
    expect(second.stats.audioSynthesized).toBe(1);
    expect(second.stats.assetCacheHits).toBe(1); // asset in edited scene 6 hits asset_cache
    expect(second.stats.assetGenerated).toBe(0);
    expect(imgCalls).toBe(imgCallsBeforeEdit);
    expect(ttsCalls).toBeGreaterThan(ttsCallsBeforeEdit);
    expect(second.finalIR.scenes[6]!.audio.audioHash).not.toBe(
      first.finalIR.scenes[6]!.audio.audioHash,
    );
    expect(second.finalIR.scenes[6]!.resolvedAssets["arch_diagram"]!.assetHash).toBe(
      first.finalIR.scenes[6]!.resolvedAssets["arch_diagram"]!.assetHash,
    );

    // 4. Single-scene hydration updates hydrated-scenes.json cleanly
    const single = await hydrateSingleScene(deps, {
      projectId: meta.id,
      projectSlug: meta.slug,
      draftIR: editedDraft,
      sceneIndex: 0,
      force: true,
    });
    expect(single.scene.hydrationState).toBe("real");
    expect(single.hydratedScenes[editedDraft.scenes[0]!.id]).toBeDefined();

    // 5. Mermaid assets resolve client-side without server PNG generation, and empty prompt degrades
    if (editedDraft.scenes[6]?.type === "media") {
      editedDraft.scenes[6].assets = [
        {
          id: "arch_diagram",
          kind: "mermaid",
          prompt: "flowchart LR\n  A[Draft] --> B[Preview]",
          aspectRatio: "16:9",
        },
      ];
      const mermaidHydrated = await hydrateSingleScene(deps, {
        projectId: meta.id,
        projectSlug: meta.slug,
        draftIR: editedDraft,
        sceneIndex: 6,
        force: true,
      });
      expect(mermaidHydrated.scene.resolvedAssets["arch_diagram"]?.status).toBe("ready");
      expect(mermaidHydrated.scene.resolvedAssets["arch_diagram"]?.url).toBeNull();

      editedDraft.scenes[6].assets[0]!.prompt = "   ";
      const emptyMermaid = await hydrateSingleScene(deps, {
        projectId: meta.id,
        projectSlug: meta.slug,
        draftIR: editedDraft,
        sceneIndex: 6,
        force: true,
      });
      expect(emptyMermaid.scene.resolvedAssets["arch_diagram"]?.status).toBe("degraded");
    }
  }, 20_000);
});

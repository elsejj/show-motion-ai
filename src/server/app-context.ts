import type { Database } from "bun:sqlite";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { ProjectMeta } from "../shared/ir/types";
import { validateDraftIR } from "../shared/validator/validate";
import { SqliteJobQueue, type JobExecutionContext } from "./adapters/queue";
import { LocalStorageAdapter, type StorageAdapter } from "./adapters/storage";
import { type AppConfig, loadConfig } from "./config";
import { openWorkspaceDatabase } from "./db/client";
import {
  BatchRepository,
  CacheRepository,
  JobRepository,
  ProjectRepository,
  type ProjectRow,
  UploadRepository,
} from "./db/repositories";
import { createForcedAligner, type ForcedAligner } from "./providers/aligner";
import { createImageProvider, type ImageProvider } from "./providers/image";
import { createLLMProvider, type LLMProvider } from "./providers/llm";
import { createTTSProvider, type TTSProvider } from "./providers/tts";
import { logger } from "./utils/logger";
import { RenderService } from "./services/render-service";
import { hydrateProject, hydrateSingleScene } from "./services/scene-hydrator";
import {
  generateDraftIR,
  type GenerateTextMaterial,
  type GenerateUploadedAsset,
} from "./services/script-generator";
import { UploadService } from "./services/upload-service";
import {
  type WorkspaceProjectStatus,
  WorkspaceService,
} from "./services/workspace-service";

export class AppContext {
  config: AppConfig;
  workspace!: WorkspaceService;
  db!: Database;
  storage!: StorageAdapter;
  projectRepo!: ProjectRepository;
  batchRepo!: BatchRepository;
  jobRepo!: JobRepository;
  cacheRepo!: CacheRepository;
  uploadRepo!: UploadRepository;
  queue!: SqliteJobQueue;
  uploadService!: UploadService;
  renderService!: RenderService;

  readonly llmProvider: LLMProvider;
  readonly ttsProvider: TTSProvider;
  readonly aligner: ForcedAligner | null;
  readonly imageProvider: ImageProvider;

  private readonly startQueueOnInit: boolean;

  constructor(
    config: AppConfig = loadConfig(),
    options: { startQueue?: boolean } = {},
  ) {
    this.config = config;
    this.startQueueOnInit = options.startQueue ?? true;

    this.llmProvider = createLLMProvider(config);
    this.ttsProvider = createTTSProvider(config);
    this.aligner = createForcedAligner(config);
    this.imageProvider = createImageProvider(config);
  }

  async init(): Promise<void> {
    await this.bindWorkspace(this.config.workspaceDir);
  }

  private async bindWorkspace(workspaceDir: string): Promise<void> {
    this.config = { ...this.config, workspaceDir: path.resolve(workspaceDir) };
    this.workspace = new WorkspaceService(this.config.workspaceDir);
    await this.workspace.ensureInitialized();

    this.db = openWorkspaceDatabase(this.config.workspaceDir);
    this.storage = new LocalStorageAdapter(this.workspace);
    this.projectRepo = new ProjectRepository(this.db);
    this.batchRepo = new BatchRepository(this.db);
    this.jobRepo = new JobRepository(this.db);
    this.cacheRepo = new CacheRepository(this.db);
    this.uploadRepo = new UploadRepository(this.db);
    this.uploadService = new UploadService(this.workspace, this.uploadRepo);
    this.renderService = new RenderService(this.config, this.workspace);

    await this.projectRepo.reindexWorkspace(this.workspace);

    this.queue = new SqliteJobQueue(this.db, {
      ioConcurrency: this.config.ioWorkerConcurrency,
      renderConcurrency: this.config.renderWorkerConcurrency,
    });
    this.registerJobHandlers(this.queue);
    if (this.startQueueOnInit) {
      this.queue.start();
    }
  }

  async switchWorkspace(newWorkspaceDir: string): Promise<void> {
    const oldQueue = this.queue;
    const oldDb = this.db;
    if (oldQueue) {
      await oldQueue.stop();
    }
    if (oldDb) {
      oldDb.close();
    }
    await this.bindWorkspace(newWorkspaceDir);
  }

  resolveProject(idOrSlug: string): ProjectRow | null {
    return (
      this.projectRepo.findById(idOrSlug) ??
      this.projectRepo.findBySlug(idOrSlug)
    );
  }

  private async setProjectStatus(
    project: ProjectRow,
    status: WorkspaceProjectStatus,
    errorMessage: string | null = null,
  ): Promise<void> {
    this.projectRepo.updateStatus(project.id, status, errorMessage);
    const meta = await this.workspace.readProjectMeta(project.slug);
    if (meta) {
      await this.workspace.writeProjectMeta(project.slug, {
        ...meta,
        status,
        errorMessage,
        updatedAt: Date.now(),
      });
    }
  }

  private registerJobHandlers(queue: SqliteJobQueue): void {
    queue.registerHandler("generate", (ctx) => this.handleGenerateJob(ctx));
    queue.registerHandler("hydrate_all", (ctx) => this.handleHydrateAllJob(ctx));
    queue.registerHandler("hydrate_scene", (ctx) =>
      this.handleHydrateSceneJob(ctx),
    );
    queue.registerHandler("render", (ctx) => this.handleRenderJob(ctx));
  }

  private async handleGenerateJob(ctx: JobExecutionContext): Promise<void> {
    const project = this.projectRepo.findById(ctx.job.project_id);
    if (!project) throw new Error(`Project "${ctx.job.project_id}" not found`);

    const payload = JSON.parse(ctx.job.payload_json) as {
      outline?: string;
      metaOverrides?: Partial<ProjectMeta>;
      materials?: GenerateTextMaterial[];
      uploadedAssets?: GenerateUploadedAsset[];
      autoHydrate?: boolean;
      autoRender?: boolean;
    };

    try {
      await this.setProjectStatus(project, "generating");
      ctx.reportProgress(15, "llm:generating");

      const outline =
        payload.outline ??
        (await this.workspace.readSourceMarkdown(project.slug)) ??
        project.title;

      const uploadedAssets: GenerateUploadedAsset[] =
        payload.uploadedAssets && payload.uploadedAssets.length > 0
          ? payload.uploadedAssets
          : this.uploadRepo.listByProject(project.id).map((u) => ({
              uploadId: u.id,
              originalName: u.original_name,
              width: u.width,
              height: u.height,
              mimeType: u.mime_type,
            }));

      const gen = await generateDraftIR({
        outline,
        metaOverrides: payload.metaOverrides,
        materials: payload.materials,
        uploadedAssets,
        llm: this.llmProvider,
      });

      const mtimeMs = await this.workspace.writeDraftIR(
        project.slug,
        gen.draftIR,
      );
      const issuesJson = JSON.stringify(gen.validation.issues);
      const title = gen.draftIR.meta.title || project.title;

      this.projectRepo.updateDraftSync(
        project.id,
        title,
        mtimeMs,
        issuesJson,
        gen.status,
      );

      const diskMeta = await this.workspace.readProjectMeta(project.slug);
      if (diskMeta) {
        await this.workspace.writeProjectMeta(project.slug, {
          ...diskMeta,
          title,
          status: gen.status,
          validationIssues: gen.validation.issues,
          errorMessage: null,
          updatedAt: Date.now(),
        });
      }

      ctx.reportProgress(100, gen.status);

      if (gen.validation.valid && (payload.autoHydrate || payload.autoRender)) {
        await this.queue.enqueue({
          projectId: project.id,
          batchId: ctx.job.batch_id,
          pool: "io",
          type: "hydrate_all",
          payload: {
            forceRefresh: false,
            autoRender: Boolean(payload.autoRender),
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.setProjectStatus(project, "failed", msg);
      throw err;
    }
  }

  private async handleHydrateAllJob(ctx: JobExecutionContext): Promise<void> {
    const project = this.projectRepo.findById(ctx.job.project_id);
    if (!project) throw new Error(`Project "${ctx.job.project_id}" not found`);

    const payload = JSON.parse(ctx.job.payload_json) as {
      forceRefresh?: boolean;
      onlyFailed?: boolean;
      sceneIds?: string[];
      autoRender?: boolean;
      allowDegraded?: boolean;
    };

    try {
      const draftRead = await this.workspace.readDraftIR(project.slug);
      if (!draftRead) {
        throw new Error(`draft.ir.json not found for project "${project.slug}"`);
      }

      const validation = validateDraftIR(draftRead.draftIR);
      if (!validation.valid) {
        await this.setProjectStatus(
          project,
          "validation_failed",
          "DraftIR failed validation before hydration",
        );
        throw new Error("DraftIR failed validation before hydration");
      }

      await this.setProjectStatus(project, "hydrating");
      ctx.reportProgress(5, "hydrate:starting");

      const result = await hydrateProject(
        {
          config: this.config,
          workspace: this.workspace,
          storage: this.storage,
          cacheRepo: this.cacheRepo,
          uploadRepo: this.uploadRepo,
          ttsProvider: this.ttsProvider,
          aligner: this.aligner,
          imageProvider: this.imageProvider,
        },
        {
          projectId: project.id,
          projectSlug: project.slug,
          draftIR: draftRead.draftIR,
          force: payload.forceRefresh,
          onlyFailed: payload.onlyFailed,
          sceneIds: payload.sceneIds,
          allowDegraded: payload.allowDegraded,
          onProgress: (completed, total, stats, sceneStates) => {
            const pct = Math.max(5, Math.min(98, Math.round((completed / total) * 95)));
            ctx.reportProgress(
              pct,
              `hydrate:${completed}/${total} (cache ${stats.audioCacheHits + stats.sceneCacheHits} hit)`,
              { stats, sceneStates },
            );
          },
        },
      );

      await this.setProjectStatus(project, "hydrated");
      ctx.reportProgress(100, "hydrated", {
        stats: result.stats,
        sceneStates: result.sceneStates,
      });

      if (payload.autoRender) {
        await this.queue.enqueue({
          projectId: project.id,
          batchId: ctx.job.batch_id,
          pool: "render",
          type: "render",
          payload: {
            allowDegraded: Boolean(payload.allowDegraded),
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.setProjectStatus(project, "failed", msg);
      throw err;
    }
  }

  private async handleHydrateSceneJob(ctx: JobExecutionContext): Promise<void> {
    const project = this.projectRepo.findById(ctx.job.project_id);
    if (!project) throw new Error(`Project "${ctx.job.project_id}" not found`);

    const payload = JSON.parse(ctx.job.payload_json) as {
      sceneId: string;
      force?: boolean;
    };

    const draftRead = await this.workspace.readDraftIR(project.slug);
    if (!draftRead) {
      throw new Error(`draft.ir.json not found for project "${project.slug}"`);
    }

    const sceneIndex = draftRead.draftIR.scenes.findIndex(
      (s) => s.id === payload.sceneId,
    );
    if (sceneIndex < 0) {
      throw new Error(`Scene "${payload.sceneId}" not found in draft.ir.json`);
    }

    ctx.reportProgress(20, `hydrate_scene:${payload.sceneId}`);

    await hydrateSingleScene(
      {
        config: this.config,
        workspace: this.workspace,
        storage: this.storage,
        cacheRepo: this.cacheRepo,
        uploadRepo: this.uploadRepo,
        ttsProvider: this.ttsProvider,
        aligner: this.aligner,
        imageProvider: this.imageProvider,
      },
      {
        projectId: project.id,
        projectSlug: project.slug,
        draftIR: draftRead.draftIR,
        sceneIndex,
        force: payload.force ?? false,
      },
    );

    ctx.reportProgress(100, `hydrated_scene:${payload.sceneId}`);
  }

  private async handleRenderJob(ctx: JobExecutionContext): Promise<void> {
    const project = this.projectRepo.findById(ctx.job.project_id);
    if (!project) throw new Error(`Project "${ctx.job.project_id}" not found`);

    const payload = (() => {
      try {
        return JSON.parse(ctx.job.payload_json) as { allowDegraded?: boolean };
      } catch {
        return {};
      }
    })();

    try {
      await this.setProjectStatus(project, "rendering");
      ctx.reportProgress(1, "render:preparing");

      let didHydrate = false;
      let finalIR = await this.workspace.readFinalIR(project.slug);
      if (!finalIR || finalIR.scenes.some((s) => s.hydrationState !== "real")) {
        const draftRead = await this.workspace.readDraftIR(project.slug);
        if (!draftRead) {
          throw new Error(`No draft.ir.json or final.ir.json for "${project.slug}"`);
        }
        didHydrate = true;
        ctx.reportProgress(2, "hydrate:starting");
        const hydrated = await hydrateProject(
          {
            config: this.config,
            workspace: this.workspace,
            storage: this.storage,
            cacheRepo: this.cacheRepo,
            uploadRepo: this.uploadRepo,
            ttsProvider: this.ttsProvider,
            aligner: this.aligner,
            imageProvider: this.imageProvider,
          },
          {
            projectId: project.id,
            projectSlug: project.slug,
            draftIR: draftRead.draftIR,
            allowDegraded: payload.allowDegraded,
            onProgress: (completed, total, stats, sceneStates) => {
              const pct = Math.max(
                2,
                Math.min(20, Math.round(2 + (completed / Math.max(1, total)) * 18)),
              );
              ctx.reportProgress(
                pct,
                `hydrate:${completed}/${total} (cache ${stats.audioCacheHits + stats.sceneCacheHits} hit)`,
                { stats, sceneStates },
              );
            },
          },
        );
        finalIR = hydrated.finalIR;
      }

      const diskMeta = await this.workspace.readProjectMeta(project.slug);
      const maxDiskVersion = await this.workspace.getMaxOutputVersion(
        project.slug,
      );
      const nextVersion =
        Math.max(
          project.render_version ?? 0,
          diskMeta?.renderVersion ?? 0,
          maxDiskVersion,
        ) + 1;

      const result = await this.renderService.renderProject({
        projectSlug: project.slug,
        finalIR,
        projectTitle: project.title,
        version: nextVersion,
        allowDegraded: payload.allowDegraded,
        onProgress: (progress, stageMessage) => {
          const mapped = didHydrate
            ? Math.min(100, Math.round(20 + progress * 0.8))
            : progress;
          ctx.reportProgress(mapped, stageMessage);
        },
      });

      const relVideo = this.workspace.toWorkspaceRelativePath(
        result.outputMp4Path,
      );
      const relSrt = this.workspace.toWorkspaceRelativePath(
        result.outputSrtPath,
      );

      this.projectRepo.updateOutputs(
        project.id,
        relVideo,
        relSrt,
        "completed",
        result.version,
      );
      const meta = await this.workspace.readProjectMeta(project.slug);
      if (meta) {
        await this.workspace.writeProjectMeta(project.slug, {
          ...meta,
          status: "completed",
          renderVersion: result.version,
          outputVideoPath: relVideo,
          outputSrtPath: relSrt,
          errorMessage: null,
          updatedAt: Date.now(),
        });
      }
      ctx.reportProgress(100, "completed");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.setProjectStatus(project, "failed", msg);
      throw err;
    }
  }

  async getCacheSizeBytes(): Promise<number> {
    let total = 0;
    const walk = async (dir: string) => {
      try {
        const entries = await readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const abs = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walk(abs);
          } else if (entry.isFile()) {
            const st = await stat(abs);
            total += st.size;
          }
        }
      } catch {}
    };
    await walk(path.join(this.workspace.systemDir, "cache"));
    return total;
  }

  async dispose(): Promise<void> {
    if (this.renderService) {
      await this.renderService.dispose();
    }
    if (this.queue) {
      await this.queue.stop();
    }
    if (this.db) {
      try {
        this.db.close();
      } catch {}
    }
    logger.info("AppContext disposed", { stage: "shutdown" });
  }
}

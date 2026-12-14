import { create } from "zustand";
import { computeSceneContentHashSync } from "../../shared/hydration/canonical-hash";
import { estimateDeckMetrics, type DeckEstimate } from "../../shared/hydration/estimate";
import {
  mockHydrate,
  type LocalPreviewResolutionMap,
  type ResolvedLocalAssetInfo,
} from "../../shared/hydration/mock-hydrator";
import { createDefaultScene } from "../../shared/ir/defaults";
import type {
  BrandKitConfig,
  BrandKitPreset,
  DraftIR,
  DraftScene,
  FinalIR,
  FinalScene,
  ProjectMeta,
  SceneType,
  ThemeId,
} from "../../shared/ir/types";
import type { ValidationIssue, ValidationWarning } from "../../shared/validator/rules";
import { collectDeckWarnings, validateDraftIR } from "../../shared/validator/validate";
import {
  api,
  type BatchDetail,
  type BgmTrackItem,
  type GenerateTextMaterial,
  type GenerateUploadedAsset,
  type ProjectRecord,
  type WorkspaceInfo,
} from "../lib/api";
import {
  parsePlayerDeepLink,
  syncPlayerDeepLinkUrl,
} from "../utils/player-deeplink";

export type WorkbenchView = "projects" | "editor" | "batches";
export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export interface LiveJobEvent {
  type: string;
  jobId: string;
  projectId: string;
  batchId: string | null;
  pool: "io" | "render";
  jobType: "generate" | "hydrate_all" | "hydrate_scene" | "render";
  status: string;
  progress: number;
  stageMessage: string | null;
  errorMessage: string | null;
  details?: {
    sceneStates?: Array<{
      sceneId: string;
      sceneIndex: number;
      type: string;
      status: string;
      durationMs?: number;
      errorMessage?: string;
    }>;
  } | null;
  timestamp: number;
}

interface WorkbenchState {
  view: WorkbenchView;
  loading: boolean;
  workspaceInfo: WorkspaceInfo | null;
  bgmList: BgmTrackItem[];
  brandKits: BrandKitPreset[];
  projects: ProjectRecord[];
  batches: BatchDetail[];
  activeProject: ProjectRecord | null;
  draftIR: DraftIR | null;
  cachedRealScenes: Record<string, FinalScene>;
  localPreviewMap: LocalPreviewResolutionMap;
  finalIR: FinalIR | null;
  validationIssues: ValidationIssue[];
  validationWarnings: ValidationWarning[];
  deckEstimate: DeckEstimate | null;
  selectedSceneId: string | null;
  previewMode: "scene" | "deck";
  previewShowCaptions: boolean;
  barePlayerMode: boolean;
  initialPlayerFrame: number | null;
  playerAutoplay: boolean;
  thumbnailFrameMode: "start" | "end";
  saveState: SaveState;
  statusMessage: string | null;
  activeJobsByProject: Record<string, LiveJobEvent>;
  hydratingSceneId: string | null;
  past: DraftIR[];
  future: DraftIR[];

  setView: (view: WorkbenchView) => void;
  setPreviewMode: (mode: "scene" | "deck") => void;
  setPreviewShowCaptions: (show: boolean) => void;
  setBarePlayerMode: (bare: boolean) => void;
  clearInitialPlayerFrame: () => void;
  setThumbnailFrameMode: (mode: "start" | "end") => void;
  selectScene: (sceneId: string | null) => void;
  setStatusMessage: (msg: string | null) => void;
  registerLocalAssetPreview: (key: string, info: ResolvedLocalAssetInfo) => void;

  bootstrap: () => Promise<() => void>;
  loadProjects: () => Promise<void>;
  loadBatches: () => Promise<void>;
  loadBrandKits: () => Promise<void>;
  saveBrandKit: (
    id: string,
    body: { name: string; theme?: ThemeId; brandKit: BrandKitConfig },
  ) => Promise<BrandKitPreset>;
  deleteBrandKit: (id: string) => Promise<void>;
  openProject: (id: string, preferredSceneId?: string | null) => Promise<void>;
  createProject: (input: {
    title: string;
    sourceInput: string;
    meta?: Partial<ProjectMeta>;
    brandKitId?: string;
    draftIR?: DraftIR;
    zipFile?: File;
    useSampleDeck?: boolean;
    generateWithAI?: boolean;
    textMaterials?: GenerateTextMaterial[];
    imageFiles?: File[];
  }) => Promise<string>;
  deleteProject: (id: string) => Promise<void>;
  switchWorkspace: (dir: string) => Promise<void>;
  reindexWorkspace: () => Promise<void>;

  updateDraftIR: (updater: (prev: DraftIR) => DraftIR, recordHistory?: boolean) => void;
  updateMeta: (patch: Partial<ProjectMeta>) => void;
  updateScene: (sceneId: string, updater: (scene: DraftScene) => DraftScene) => void;
  addScene: (type: SceneType, afterIndex?: number) => void;
  removeScene: (sceneId: string) => void;
  reorderScenes: (fromIndex: number, toIndex: number) => void;
  undo: () => void;
  redo: () => void;

  hydrateCurrentScene: () => Promise<void>;
  hydrateAll: (options?: { onlyFailed?: boolean }) => Promise<void>;
  deriveProject: (options: {
    mode: "portrait" | "teaser";
    targetDurationSec?: number;
    portrait?: boolean;
  }) => Promise<string | null>;
  triggerRender: () => Promise<void>;
  retryProject: (projectId: string) => Promise<void>;
  rewriteCurrentScene: (instruction: string, targetType?: SceneType) => Promise<void>;
}

let previewTimer: ReturnType<typeof setTimeout> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let activeEventSource: EventSource | null = null;

function formatJobSuccessMessage(jobType: LiveJobEvent["jobType"]): string {
  switch (jobType) {
    case "render":
      return "MP4 渲染完成，可点击顶部 MP4 / SRT 下载";
    case "hydrate_all":
      return "全量水合完成";
    case "generate":
      return "脚本生成完成";
    case "hydrate_scene":
      return "单页水合完成";
  }
}

function buildEffectiveCachedRealScenes(
  draftIR: DraftIR,
  cachedRealScenes: Record<string, FinalScene>,
): Record<string, FinalScene> {
  const validMap: Record<string, FinalScene> = {};
  for (const scene of draftIR.scenes) {
    const cached = cachedRealScenes[scene.id];
    if (!cached || cached.hydrationState !== "real") continue;
    const hash = computeSceneContentHashSync(draftIR.meta, scene);
    if (cached.contentHash === hash) {
      validMap[scene.id] = cached;
    }
  }
  return validMap;
}

function recomputePreview(
  draftIR: DraftIR,
  cachedRealScenes: Record<string, FinalScene>,
  localPreviewMap?: LocalPreviewResolutionMap,
) {
  const validation = validateDraftIR(draftIR);
  const validCache = buildEffectiveCachedRealScenes(draftIR, cachedRealScenes);
  const finalIR = mockHydrate(draftIR, validCache, localPreviewMap);
  const deckEstimate = estimateDeckMetrics(draftIR, validCache);
  const validationWarnings = collectDeckWarnings(draftIR, deckEstimate);
  return {
    validationIssues: validation.issues,
    validationWarnings,
    deckEstimate,
    validCache,
    finalIR,
  };
}

function mergeLocalPreviewMaps(
  base: LocalPreviewResolutionMap,
  incoming?: LocalPreviewResolutionMap,
): LocalPreviewResolutionMap {
  if (!incoming) return base;
  return {
    assets: { ...base.assets, ...incoming.assets },
    ...(base.brandKitLogos || incoming.brandKitLogos
      ? {
          brandKitLogos: {
            ...base.brandKitLogos,
            ...incoming.brandKitLogos,
          },
        }
      : {}),
  };
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  view: "projects",
  loading: false,
  workspaceInfo: null,
  bgmList: [],
  brandKits: [],
  projects: [],
  batches: [],
  activeProject: null,
  draftIR: null,
  cachedRealScenes: {},
  localPreviewMap: { assets: {} },
  finalIR: null,
  validationIssues: [],
  validationWarnings: [],
  deckEstimate: null,
  selectedSceneId: null,
  previewMode: "scene",
  previewShowCaptions: true,
  barePlayerMode: false,
  initialPlayerFrame: null,
  playerAutoplay: false,
  thumbnailFrameMode: "end",
  saveState: "idle",
  statusMessage: null,
  activeJobsByProject: {},
  hydratingSceneId: null,
  past: [],
  future: [],

  setView: (view) => {
    set({ view });
    if (view !== "editor") {
      syncPlayerDeepLinkUrl({});
    } else {
      const s = get();
      if (s.activeProject) {
        syncPlayerDeepLinkUrl({
          project: s.activeProject.slug,
          scene: s.selectedSceneId ?? undefined,
          mode: s.previewMode,
          captions: s.previewShowCaptions,
          bare: s.barePlayerMode || undefined,
        });
      }
    }
  },
  setPreviewMode: (previewMode) => {
    set({ previewMode });
    const s = get();
    if (s.view === "editor" && s.activeProject) {
      syncPlayerDeepLinkUrl({
        project: s.activeProject.slug,
        scene: s.selectedSceneId ?? undefined,
        mode: previewMode,
        captions: s.previewShowCaptions,
        bare: s.barePlayerMode || undefined,
      });
    }
  },
  setPreviewShowCaptions: (previewShowCaptions) => {
    set({ previewShowCaptions });
    const s = get();
    if (s.view === "editor" && s.activeProject) {
      syncPlayerDeepLinkUrl({
        project: s.activeProject.slug,
        scene: s.selectedSceneId ?? undefined,
        mode: s.previewMode,
        captions: previewShowCaptions,
        bare: s.barePlayerMode || undefined,
      });
    }
  },
  setBarePlayerMode: (barePlayerMode) => {
    set({ barePlayerMode });
    const s = get();
    if (s.view === "editor" && s.activeProject) {
      syncPlayerDeepLinkUrl({
        project: s.activeProject.slug,
        scene: s.selectedSceneId ?? undefined,
        mode: s.previewMode,
        captions: s.previewShowCaptions,
        bare: barePlayerMode || undefined,
      });
    }
  },
  clearInitialPlayerFrame: () => set({ initialPlayerFrame: null }),
  setThumbnailFrameMode: (thumbnailFrameMode) => set({ thumbnailFrameMode }),
  selectScene: (selectedSceneId) => {
    set({ selectedSceneId, initialPlayerFrame: null });
    const s = get();
    if (s.view === "editor" && s.activeProject) {
      syncPlayerDeepLinkUrl({
        project: s.activeProject.slug,
        scene: selectedSceneId ?? undefined,
        mode: s.previewMode,
        captions: s.previewShowCaptions,
        bare: s.barePlayerMode || undefined,
      });
    }
  },
  setStatusMessage: (statusMessage) => set({ statusMessage }),

  registerLocalAssetPreview: (key, info) => {
    set((state) => {
      const nextLocalPreviewMap: LocalPreviewResolutionMap = {
        ...state.localPreviewMap,
        assets: {
          ...state.localPreviewMap.assets,
          [key]: info,
        },
      };
      if (!state.draftIR) {
        return { localPreviewMap: nextLocalPreviewMap };
      }
      const {
        validationIssues,
        validationWarnings,
        deckEstimate,
        validCache,
        finalIR,
      } = recomputePreview(
        state.draftIR,
        state.cachedRealScenes,
        nextLocalPreviewMap,
      );
      return {
        localPreviewMap: nextLocalPreviewMap,
        validationIssues,
        validationWarnings,
        deckEstimate,
        cachedRealScenes: validCache,
        finalIR,
      };
    });
  },

  bootstrap: async () => {
    const deepLink =
      typeof window !== "undefined"
        ? parsePlayerDeepLink(window.location.search)
        : {};
    set({
      loading: true,
      ...(deepLink.mode ? { previewMode: deepLink.mode } : {}),
      ...(deepLink.captions !== undefined
        ? { previewShowCaptions: deepLink.captions }
        : {}),
      ...(deepLink.bare !== undefined ? { barePlayerMode: deepLink.bare } : {}),
      ...(deepLink.frame !== undefined
        ? { initialPlayerFrame: deepLink.frame }
        : {}),
      ...(deepLink.autoplay !== undefined
        ? { playerAutoplay: deepLink.autoplay }
        : {}),
    });
    try {
      const [ws, bgmList, brandKitRes, projRes, batchRes] = await Promise.all([
        api.getWorkspace(),
        api.listBgm(),
        api.listBrandKits(),
        api.listProjects(),
        api.listBatches(),
      ]);
      set({
        workspaceInfo: ws,
        bgmList,
        brandKits: brandKitRes.brandKits,
        projects: projRes.projects,
        batches: batchRes.batches,
      });
      if (deepLink.project) {
        await get().openProject(deepLink.project, deepLink.scene ?? null);
      }
    } catch (err) {
      set({
        statusMessage: `初始化失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      set({ loading: false });
    }

    if (activeEventSource) {
      activeEventSource.close();
      activeEventSource = null;
    }

    const es = new EventSource("/api/events");
    activeEventSource = es;
    const handleJobEvent = (e: MessageEvent) => {
      try {
        const evt = JSON.parse(String(e.data)) as LiveJobEvent;
        set((state) => {
          const active = state.activeProject;
          const isRelevant = !active || active.id === evt.projectId;
          let nextStatusMessage = state.statusMessage;

          if (isRelevant) {
            if (evt.type === "job:failed") {
              nextStatusMessage = `任务失败 (${evt.jobType}): ${evt.errorMessage ?? "未知错误"}`;
            } else if (evt.type === "job:succeeded" && active?.id === evt.projectId) {
              nextStatusMessage = formatJobSuccessMessage(evt.jobType);
            } else if (evt.type === "job:cancelled" && active?.id === evt.projectId) {
              nextStatusMessage = `任务已取消 (${evt.jobType})`;
            }
          }

          return {
            activeJobsByProject: {
              ...state.activeJobsByProject,
              [evt.projectId]: evt,
            },
            statusMessage: nextStatusMessage,
          };
        });

        if (evt.type === "job:started") {
          void get().loadProjects();
          void get().loadBatches();
        }

        if (
          evt.type === "job:succeeded" ||
          evt.type === "job:failed" ||
          evt.type === "job:cancelled"
        ) {
          void get().loadProjects();
          void get().loadBatches();
          const active = get().activeProject;
          if (active && active.id === evt.projectId) {
            void get().openProject(active.id);
          }
        }
      } catch {}
    };

    for (const type of [
      "job:queued",
      "job:started",
      "job:progress",
      "job:succeeded",
      "job:failed",
      "job:cancelled",
    ]) {
      es.addEventListener(type, handleJobEvent as EventListener);
    }

    return () => {
      es.close();
      if (activeEventSource === es) {
        activeEventSource = null;
      }
    };
  },

  loadProjects: async () => {
    const res = await api.listProjects();
    set({ projects: res.projects });
  },

  loadBatches: async () => {
    const res = await api.listBatches();
    set({ batches: res.batches });
  },

  loadBrandKits: async () => {
    const res = await api.listBrandKits();
    set({ brandKits: res.brandKits });
  },

  saveBrandKit: async (id, body) => {
    const res = await api.saveBrandKit(id, body);
    await get().loadBrandKits();
    return res.brandKit;
  },

  deleteBrandKit: async (id) => {
    await api.deleteBrandKit(id);
    await get().loadBrandKits();
  },

  openProject: async (id: string, preferredSceneId?: string | null) => {
    const isDifferentProject = get().activeProject?.id !== id;
    set({
      loading: true,
      ...(isDifferentProject ? { statusMessage: null } : {}),
    });
    try {
      const detail = await api.getProject(id);
      const draftIR = detail.draftIR;
      const hydratedMap = detail.hydratedScenes ?? {};
      const nextLocalPreviewMap: LocalPreviewResolutionMap =
        detail.localPreviewMap ?? { assets: {} };
      const latestJob = detail.jobs[0];
      const existingLive = get().activeJobsByProject[detail.project.id];
      const seededLiveJob: LiveJobEvent | undefined =
        latestJob && (!existingLive || latestJob.updated_at > existingLive.timestamp)
          ? {
              type: `job:${latestJob.status}`,
              jobId: latestJob.id,
              projectId: latestJob.project_id,
              batchId: latestJob.batch_id,
              pool: latestJob.pool,
              jobType: latestJob.type,
              status: latestJob.status,
              progress: latestJob.progress,
              stageMessage: latestJob.stage_message,
              errorMessage: latestJob.error_message,
              timestamp: latestJob.updated_at,
            }
          : existingLive;

      const nextActiveJobs = seededLiveJob
        ? {
            ...get().activeJobsByProject,
            [detail.project.id]: seededLiveJob,
          }
        : get().activeJobsByProject;

      if (draftIR) {
        const {
          validationIssues,
          validationWarnings,
          deckEstimate,
          validCache,
          finalIR,
        } = recomputePreview(draftIR, hydratedMap, nextLocalPreviewMap);
        const candidateScene = preferredSceneId ?? get().selectedSceneId;
        const nextSelected =
          candidateScene && draftIR.scenes.some((s) => s.id === candidateScene)
            ? candidateScene
            : draftIR.scenes[0]?.id ?? null;

        set({
          view: "editor",
          activeProject: detail.project,
          draftIR,
          cachedRealScenes: validCache,
          localPreviewMap: nextLocalPreviewMap,
          finalIR,
          validationIssues,
          validationWarnings,
          deckEstimate,
          selectedSceneId: nextSelected,
          saveState: "saved",
          activeJobsByProject: nextActiveJobs,
          past: [],
          future: [],
        });
        const s = get();
        syncPlayerDeepLinkUrl({
          project: detail.project.slug,
          scene: nextSelected ?? undefined,
          mode: s.previewMode,
          captions: s.previewShowCaptions,
          frame: s.initialPlayerFrame ?? undefined,
          autoplay: s.playerAutoplay || undefined,
          bare: s.barePlayerMode || undefined,
        });
      } else {
        set({
          view: "editor",
          activeProject: detail.project,
          draftIR: null,
          cachedRealScenes: hydratedMap,
          localPreviewMap: nextLocalPreviewMap,
          finalIR: detail.finalIR,
          validationIssues: detail.validationIssues ?? [],
          validationWarnings: [],
          deckEstimate: null,
          selectedSceneId: null,
          saveState: "idle",
          activeJobsByProject: nextActiveJobs,
          past: [],
          future: [],
        });
      }
    } catch (err) {
      set({
        statusMessage: `打开项目失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      set({ loading: false });
    }
  },

  createProject: async (input) => {
    let initialDraft = input.draftIR;
    const selectedPreset = input.brandKitId
      ? get().brandKits.find((b) => b.id === input.brandKitId)
      : undefined;
    const mergedMeta: Partial<ProjectMeta> | undefined =
      selectedPreset || input.meta
        ? {
            ...(selectedPreset?.theme ? { theme: selectedPreset.theme } : {}),
            ...input.meta,
            ...(selectedPreset && !input.meta?.brandKit
              ? { brandKit: structuredClone(selectedPreset.brandKit) }
              : {}),
          }
        : undefined;

    if (!initialDraft && !input.zipFile && input.useSampleDeck) {
      const { createSampleDeckDraftIR } = await import("../../shared/ir/defaults");
      initialDraft = createSampleDeckDraftIR({
        title: input.title,
        ...mergedMeta,
      });
    }

    const created = input.zipFile
      ? await api.createProjectZip({
          file: input.zipFile,
          title: input.title.trim() || undefined,
        })
      : await api.createProject({
          title: input.title,
          sourceInput: input.sourceInput,
          meta: initialDraft ? undefined : mergedMeta,
          brandKitId: input.brandKitId,
          draftIR: initialDraft,
        });

    if (input.zipFile) {
      const sceneCount = created.draftIR?.scenes.length ?? 0;
      const assetCount = created.assets?.length ?? 0;
      set({
        statusMessage: created.validation.valid
          ? `已导入项目 ZIP 包（${sceneCount} 个场景${assetCount > 0 ? `，${assetCount} 个图片资产` : ""}）`
          : `已导入项目 ZIP 包，发现 ${created.validation.issues.length} 项校验提示可在右侧修正`,
      });
    } else if (input.draftIR) {
      set({
        statusMessage: created.validation.valid
          ? `已导入 Draft IR（${input.draftIR.scenes.length} 个场景）`
          : `已导入 Draft IR，发现 ${created.validation.issues.length} 项校验提示可在右侧修正`,
      });
    } else if (input.generateWithAI) {
      const uploadedAssets: GenerateUploadedAsset[] = [];
      if (input.imageFiles && input.imageFiles.length > 0) {
        for (const file of input.imageFiles) {
          const uploaded = await api.uploadAsset(created.project.id, file);
          uploadedAssets.push({
            uploadId: uploaded.uploadId,
            originalName: file.name,
            width: uploaded.width,
            height: uploaded.height,
            mimeType: uploaded.mimeType,
          });
        }
      }

      await api.generateProject(created.project.id, {
        outline: input.sourceInput,
        meta: created.draftIR?.meta ?? mergedMeta,
        materials: input.textMaterials,
        uploadedAssets: uploadedAssets.length > 0 ? uploadedAssets : undefined,
        autoHydrate: false,
        autoRender: false,
      });
      const matCount = (input.textMaterials?.length ?? 0) + uploadedAssets.length;
      set({
        statusMessage:
          matCount > 0
            ? `已携带 ${matCount} 个参考素材投递 AI 脚本生成任务，生成完成后自动刷新`
            : "已投递 AI 脚本生成任务，生成完成后自动刷新",
      });
    }

    await get().loadProjects();
    await get().openProject(created.project.id);
    return created.project.id;
  },

  deleteProject: async (id) => {
    await api.deleteProject(id);
    const active = get().activeProject;
    if (active?.id === id) {
      set({
        activeProject: null,
        draftIR: null,
        localPreviewMap: { assets: {} },
        finalIR: null,
        view: "projects",
      });
    }
    await get().loadProjects();
  },

  switchWorkspace: async (dir) => {
    const ws = await api.switchWorkspace(dir);
    set({
      workspaceInfo: ws,
      activeProject: null,
      draftIR: null,
      localPreviewMap: { assets: {} },
      finalIR: null,
      view: "projects",
      statusMessage: `已切换主工作目录至 ${ws.workspaceDir}`,
    });
    await Promise.all([
      get().loadProjects(),
      get().loadBatches(),
      get().loadBrandKits(),
    ]);
  },

  reindexWorkspace: async () => {
    const res = await api.reindexWorkspace();
    const ws = await api.getWorkspace();
    set({
      workspaceInfo: ws,
      statusMessage: `索引重建完成：${res.indexedCount} 个项目`,
    });
    await get().loadProjects();
  },

  updateDraftIR: (updater, recordHistory = true) => {
    const curDraft = get().draftIR;
    const active = get().activeProject;
    if (!curDraft) return;

    const nextDraft = updater(curDraft);
    const past = recordHistory
      ? [...get().past.slice(-29), curDraft]
      : get().past;

    set({
      draftIR: nextDraft,
      saveState: "dirty",
      past,
      future: recordHistory ? [] : get().future,
    });

    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      const latestDraft = get().draftIR;
      if (!latestDraft) return;
      const {
        validationIssues,
        validationWarnings,
        deckEstimate,
        validCache,
        finalIR,
      } = recomputePreview(
        latestDraft,
        get().cachedRealScenes,
        get().localPreviewMap,
      );
      set({
        validationIssues,
        validationWarnings,
        deckEstimate,
        cachedRealScenes: validCache,
        finalIR,
      });
    }, 150);

    if (saveTimer) clearTimeout(saveTimer);
    if (active) {
      const projectId = active.id;
      saveTimer = setTimeout(async () => {
        const latestDraft = get().draftIR;
        if (!latestDraft) return;
        set({ saveState: "saving" });
        try {
          const saved = await api.patchDraft(projectId, latestDraft);
          set((state) => {
            const isSameProject = state.activeProject?.id === projectId;
            const nextLocalPreviewMap =
              isSameProject && saved.localPreviewMap
                ? mergeLocalPreviewMaps(state.localPreviewMap, saved.localPreviewMap)
                : state.localPreviewMap;
            const refreshed =
              isSameProject && saved.localPreviewMap && state.draftIR
                ? recomputePreview(
                    state.draftIR,
                    state.cachedRealScenes,
                    nextLocalPreviewMap,
                  )
                : null;
            return {
              saveState: "saved",
              validationIssues: saved.issues,
              localPreviewMap: nextLocalPreviewMap,
              ...(refreshed
                ? {
                    validationWarnings: refreshed.validationWarnings,
                    deckEstimate: refreshed.deckEstimate,
                    cachedRealScenes: refreshed.validCache,
                    finalIR: refreshed.finalIR,
                  }
                : {}),
              activeProject: state.activeProject
                ? {
                    ...state.activeProject,
                    title: latestDraft.meta.title,
                    status: saved.status,
                  }
                : null,
            };
          });
        } catch (err) {
          set({
            saveState: "error",
            statusMessage: `保存失败: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }, 600);
    }
  },

  updateMeta: (patch) => {
    get().updateDraftIR((prev) => ({
      ...prev,
      meta: { ...prev.meta, ...patch },
    }));
  },

  updateScene: (sceneId, updater) => {
    get().updateDraftIR((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? updater(s) : s)),
    }));
  },

  addScene: (type, afterIndex) => {
    const curDraft = get().draftIR;
    if (!curDraft) return;
    const existingIds = new Set(curDraft.scenes.map((s) => s.id));
    let n = curDraft.scenes.length + 1;
    let newId = `s${n}_${type}`;
    while (existingIds.has(newId)) {
      n += 1;
      newId = `s${n}_${type}`;
    }
    const newScene = createDefaultScene(type, newId);
    const insertAt =
      afterIndex !== undefined
        ? Math.max(0, Math.min(curDraft.scenes.length, afterIndex + 1))
        : curDraft.scenes.length;

    get().updateDraftIR((prev) => {
      const nextScenes = [...prev.scenes];
      nextScenes.splice(insertAt, 0, newScene);
      return { ...prev, scenes: nextScenes };
    });
    set({ selectedSceneId: newScene.id });
  },

  removeScene: (sceneId) => {
    const curDraft = get().draftIR;
    if (!curDraft || curDraft.scenes.length <= 1) return;
    const idx = curDraft.scenes.findIndex((s) => s.id === sceneId);
    const remaining = curDraft.scenes.filter((s) => s.id !== sceneId);
    get().updateDraftIR((prev) => ({
      ...prev,
      scenes: prev.scenes.filter((s) => s.id !== sceneId),
    }));
    if (get().selectedSceneId === sceneId) {
      const nextIdx = Math.max(0, Math.min(remaining.length - 1, idx));
      set({ selectedSceneId: remaining[nextIdx]?.id ?? null });
    }
  },

  reorderScenes: (fromIndex, toIndex) => {
    if (fromIndex === toIndex) return;
    get().updateDraftIR((prev) => {
      const next = [...prev.scenes];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return prev;
      next.splice(toIndex, 0, moved);
      return { ...prev, scenes: next };
    });
  },

  undo: () => {
    const { past, draftIR, future } = get();
    if (past.length === 0 || !draftIR) return;
    const prevDraft = past[past.length - 1]!;
    set({
      past: past.slice(0, -1),
      future: [draftIR, ...future.slice(0, 29)],
    });
    get().updateDraftIR(() => prevDraft, false);
  },

  redo: () => {
    const { future, draftIR, past } = get();
    if (future.length === 0 || !draftIR) return;
    const nextDraft = future[0]!;
    set({
      future: future.slice(1),
      past: [...past.slice(-29), draftIR],
    });
    get().updateDraftIR(() => nextDraft, false);
  },

  hydrateCurrentScene: async () => {
    const { activeProject, selectedSceneId, draftIR } = get();
    if (!activeProject || !selectedSceneId || !draftIR) return;

    set({ hydratingSceneId: selectedSceneId, statusMessage: "正在水合当前页真实音画..." });
    try {
      await api.patchDraft(activeProject.id, draftIR);
      const res = await api.hydrateSceneSync(activeProject.id, selectedSceneId);
      const mergedCache = {
        ...get().cachedRealScenes,
        ...res.hydratedScenes,
        [res.scene.id]: res.scene,
      };
      const {
        validationIssues,
        validationWarnings,
        deckEstimate,
        validCache,
        finalIR,
      } = recomputePreview(draftIR, mergedCache, get().localPreviewMap);
      set({
        cachedRealScenes: validCache,
        finalIR,
        validationIssues,
        validationWarnings,
        deckEstimate,
        statusMessage: `当前页 ${selectedSceneId} 已完成真实音画水合，可直接在预览器试听`,
      });
    } catch (err) {
      set({
        statusMessage: `单页水合失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      set({ hydratingSceneId: null });
    }
  },

  hydrateAll: async (options) => {
    const { activeProject, draftIR } = get();
    if (!activeProject || !draftIR) return;
    try {
      await api.patchDraft(activeProject.id, draftIR);
      await api.hydrateAll(activeProject.id, {
        forceRefresh: false,
        onlyFailed: options?.onlyFailed ?? false,
      });
      set({
        statusMessage: options?.onlyFailed
          ? "已投递失败/未水合页增量水合任务至 IO 队列"
          : "已投递全量水合任务至 IO 队列",
      });
    } catch (err) {
      set({
        statusMessage: `投递水合任务失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },

  deriveProject: async (options) => {
    const { activeProject, draftIR } = get();
    if (!activeProject || !draftIR) return null;
    try {
      await api.patchDraft(activeProject.id, draftIR);
      const derived = await api.deriveProject(activeProject.id, options);
      await get().loadProjects();
      await get().openProject(derived.project.id);
      set({
        statusMessage: `已创建派生项目「${derived.project.title}」`,
      });
      return derived.project.id;
    } catch (err) {
      set({
        statusMessage: `派生失败: ${err instanceof Error ? err.message : String(err)}`,
      });
      return null;
    }
  },

  triggerRender: async () => {
    const { activeProject, draftIR } = get();
    if (!activeProject || !draftIR) return;
    try {
      await api.patchDraft(activeProject.id, draftIR);
      await api.renderProject(activeProject.id);
      set({ statusMessage: "已投递 MP4 渲染任务至 Render 队列" });
    } catch (err) {
      set({
        statusMessage: `投递 MP4 渲染任务失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },

  retryProject: async (projectId: string) => {
    const { activeProject, draftIR, saveState, activeJobsByProject } = get();
    try {
      if (
        activeProject?.id === projectId &&
        draftIR &&
        saveState === "dirty" &&
        activeJobsByProject[projectId]?.jobType !== "generate"
      ) {
        await api.patchDraft(projectId, draftIR);
      }
      const res = await api.retryProject(projectId);
      set({
        statusMessage: `已重新投递 ${res.jobType} 任务至 ${res.pool === "render" ? "Render" : "IO"} 队列`,
      });
      await Promise.all([get().loadProjects(), get().loadBatches()]);
    } catch (err) {
      set({
        statusMessage: `重新运行失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },

  rewriteCurrentScene: async (instruction, targetType) => {
    const { activeProject, selectedSceneId, draftIR } = get();
    if (!activeProject || !selectedSceneId || !draftIR) return;
    await api.patchDraft(activeProject.id, draftIR);
    const res = await api.rewriteScene(activeProject.id, selectedSceneId, {
      instruction,
      targetType,
    });
    get().updateScene(selectedSceneId, () => res.scene);
    set({
      statusMessage: res.valid
        ? `AI 已重写场景 ${selectedSceneId}`
        : `AI 重写完成，仍有 ${res.issues.length} 项校验提示`,
    });
  },
}));

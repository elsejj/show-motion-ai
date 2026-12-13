import path from "node:path";
import { computeSceneContentHash } from "../../shared/hydration/canonical-hash";
import { computeDeckTimeline } from "../../shared/hydration/timeline";
import { normalizeRelativeAssetPath } from "../../shared/ir/asset-path";
import type { DraftIR, FinalIR, FinalScene, ProjectMeta } from "../../shared/ir/types";
import type { StorageAdapter } from "../adapters/storage";
import type { AppConfig } from "../config";
import type { CacheRepository, UploadRepository } from "../db/repositories";
import type { ForcedAligner } from "../providers/aligner";
import type { ImageProvider } from "../providers/image";
import type { TTSProvider } from "../providers/tts";
import { hydrateSceneAssets } from "./asset-hydrator";
import { hydrateSceneAudio } from "./audio-hydrator";
import type { WorkspaceService } from "./workspace-service";

export interface SceneHydrationDeps {
  config: AppConfig;
  workspace: WorkspaceService;
  storage: StorageAdapter;
  cacheRepo: CacheRepository;
  uploadRepo: UploadRepository;
  ttsProvider: TTSProvider;
  aligner: ForcedAligner | null;
  imageProvider: ImageProvider;
}

export interface HydrationStats {
  totalScenes: number;
  sceneCacheHits: number;
  audioCacheHits: number;
  audioSynthesized: number;
  assetCacheHits: number;
  assetGenerated: number;
  assetDegraded: number;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, concurrency);
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx]!, idx);
    }
  });

  await Promise.all(workers);
  return results;
}

async function hydrateSceneCore(
  deps: SceneHydrationDeps,
  input: {
    projectId: string;
    projectSlug: string;
    draftIR: DraftIR;
    sceneIndex: number;
    existingCache?: FinalScene;
    force?: boolean;
  },
): Promise<{
  scene: FinalScene;
  sceneCacheHit: boolean;
  audioCacheHit: boolean;
  assetCacheHits: number;
  assetGenerated: number;
  assetDegraded: number;
}> {
  const { projectId, projectSlug, draftIR, sceneIndex, existingCache, force } =
    input;
  const draftScene = draftIR.scenes[sceneIndex]!;
  const isLastScene = sceneIndex === draftIR.scenes.length - 1;
  const contentHash = await computeSceneContentHash(draftIR.meta, draftScene);

  if (
    !force &&
    existingCache &&
    existingCache.hydrationState === "real" &&
    existingCache.contentHash === contentHash
  ) {
    return {
      scene: existingCache,
      sceneCacheHit: true,
      audioCacheHit: true,
      assetCacheHits: Object.keys(existingCache.resolvedAssets).length,
      assetGenerated: 0,
      assetDegraded: 0,
    };
  }

  const [audioRes, assetRes] = await Promise.all([
    hydrateSceneAudio(deps, {
      projectSlug,
      meta: draftIR.meta,
      scene: draftScene,
      isLastScene,
    }),
    hydrateSceneAssets(deps, {
      projectId,
      projectSlug,
      meta: draftIR.meta,
      scene: draftScene,
    }),
  ]);

  const finalScene: FinalScene = {
    ...draftScene,
    hydrationState: "real",
    contentHash,
    startFrame: 0,
    durationInFrames: 1,
    transitionDurationFrames: 0,
    resolvedAssets: assetRes.resolvedAssets,
    audio: audioRes.audio,
    cues: audioRes.cues,
  };

  return {
    scene: finalScene,
    sceneCacheHit: false,
    audioCacheHit: audioRes.cacheHit,
    assetCacheHits: assetRes.cacheHits,
    assetGenerated: assetRes.generatedCount,
    assetDegraded: assetRes.degradedCount,
  };
}

export async function hydrateSingleScene(
  deps: SceneHydrationDeps,
  input: {
    projectId: string;
    projectSlug: string;
    draftIR: DraftIR;
    sceneIndex: number;
    force?: boolean;
  },
): Promise<{
  scene: FinalScene;
  hydratedScenes: Record<string, FinalScene>;
}> {
  const existingMap = await deps.workspace.readHydratedScenes(input.projectSlug);
  const target = input.draftIR.scenes[input.sceneIndex];
  if (!target) {
    throw new Error(`Scene index ${input.sceneIndex} out of bounds`);
  }

  const res = await hydrateSceneCore(deps, {
    ...input,
    existingCache: existingMap[target.id],
  });

  const updatedMap: Record<string, FinalScene> = {
    ...existingMap,
    [res.scene.id]: res.scene,
  };
  await deps.workspace.writeHydratedScenes(input.projectSlug, updatedMap);

  return {
    scene: res.scene,
    hydratedScenes: updatedMap,
  };
}

async function resolveBrandKitLogoForMeta(
  deps: SceneHydrationDeps,
  projectSlug: string,
  meta: ProjectMeta,
): Promise<ProjectMeta> {
  const bk = meta.brandKit;
  if (!bk) return meta;
  if (bk.logoUrl) return meta;

  if (bk.logoUploadId) {
    const upload = deps.uploadRepo.findById(bk.logoUploadId);
    if (upload) {
      const absUpload = path.resolve(deps.workspace.workspaceDir, upload.file_path);
      if (await Bun.file(absUpload).exists()) {
        return {
          ...meta,
          brandKit: {
            ...bk,
            logoUrl: deps.storage.getPublicOrProxyUrl(upload.file_path),
          },
        };
      }
    }
  }

  if (bk.logoPath) {
    const normalized = normalizeRelativeAssetPath(bk.logoPath);
    if (normalized) {
      const workspaceRel = `projects/${projectSlug}/${normalized}`;
      try {
        const abs = await deps.workspace.resolveSafeWorkspacePath(workspaceRel);
        if (await Bun.file(abs).exists()) {
          return {
            ...meta,
            brandKit: {
              ...bk,
              logoUrl: deps.storage.getPublicOrProxyUrl(workspaceRel),
            },
          };
        }
      } catch {
        // Ignore invalid relative logoPath
      }
    }
  }

  return meta;
}

export async function hydrateProject(
  deps: SceneHydrationDeps,
  input: {
    projectId: string;
    projectSlug: string;
    draftIR: DraftIR;
    force?: boolean;
    onProgress?: (completed: number, total: number, stats: HydrationStats) => void;
  },
): Promise<{ finalIR: FinalIR; stats: HydrationStats }> {
  const existingMap = await deps.workspace.readHydratedScenes(input.projectSlug);
  const total = input.draftIR.scenes.length;

  const stats: HydrationStats = {
    totalScenes: total,
    sceneCacheHits: 0,
    audioCacheHits: 0,
    audioSynthesized: 0,
    assetCacheHits: 0,
    assetGenerated: 0,
    assetDegraded: 0,
  };
  let completed = 0;

  const rawScenes = await mapWithConcurrency(
    input.draftIR.scenes,
    deps.config.ioWorkerConcurrency,
    async (draftScene, idx) => {
      const res = await hydrateSceneCore(deps, {
        projectId: input.projectId,
        projectSlug: input.projectSlug,
        draftIR: input.draftIR,
        sceneIndex: idx,
        existingCache: existingMap[draftScene.id],
        force: input.force,
      });

      completed += 1;
      if (res.sceneCacheHit) {
        stats.sceneCacheHits += 1;
      }
      if (res.audioCacheHit) {
        stats.audioCacheHits += 1;
      } else {
        stats.audioSynthesized += 1;
      }
      stats.assetCacheHits += res.assetCacheHits;
      stats.assetGenerated += res.assetGenerated;
      stats.assetDegraded += res.assetDegraded;

      input.onProgress?.(completed, total, { ...stats });
      return res.scene;
    },
  );

  const resolvedMeta = await resolveBrandKitLogoForMeta(
    deps,
    input.projectSlug,
    input.draftIR.meta,
  );
  const finalIR = computeDeckTimeline(resolvedMeta, rawScenes);

  const nextHydratedMap: Record<string, FinalScene> = {};
  for (const s of finalIR.scenes) {
    nextHydratedMap[s.id] = s;
  }

  await Promise.all([
    deps.workspace.writeHydratedScenes(input.projectSlug, nextHydratedMap),
    deps.workspace.writeFinalIR(input.projectSlug, finalIR),
  ]);

  return { finalIR, stats };
}

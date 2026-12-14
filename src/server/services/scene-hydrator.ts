import path from "node:path";
import { computeSceneContentHash } from "../../shared/hydration/canonical-hash";
import {
  getLocalAssetLocatorKey,
  type LocalPreviewResolutionMap,
  type ResolvedLocalAssetInfo,
} from "../../shared/hydration/mock-hydrator";
import { computeDeckTimeline } from "../../shared/hydration/timeline";
import { normalizeRelativeAssetPath } from "../../shared/ir/asset-path";
import type { AssetRequest, DraftIR, FinalIR, FinalScene, ProjectMeta } from "../../shared/ir/types";
import type { StorageAdapter } from "../adapters/storage";
import type { AppConfig } from "../config";
import type { CacheRepository, UploadRepository } from "../db/repositories";
import type { ForcedAligner } from "../providers/aligner";
import type { ImageProvider } from "../providers/image";
import type { TTSProvider } from "../providers/tts";
import { NonRetryableError } from "../utils/errors";
import { probeImageDimensions } from "../utils/image-probe";
import { hydrateSceneAssets } from "./asset-hydrator";
import { hydrateSceneAudio } from "./audio-hydrator";
import { probeMediaInfo } from "./ffmpeg-post";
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

export interface HydrationSceneState {
  sceneId: string;
  sceneIndex: number;
  type: DraftIR["scenes"][number]["type"];
  status: "pending" | "running" | "cached" | "hydrated" | "degraded" | "failed";
  durationMs?: number;
  errorMessage?: string;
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

  const cacheHasDegraded = existingCache
    ? Object.values(existingCache.resolvedAssets).some(
        (a) => a.status === "degraded",
      )
    : false;

  if (
    !force &&
    !cacheHasDegraded &&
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

export interface DegradedAssetDetail {
  sceneId: string;
  assetId: string;
  kind: string;
  errorMessage: string;
}

export function collectDegradedAssets(
  scenes: FinalScene[],
): DegradedAssetDetail[] {
  const degraded: DegradedAssetDetail[] = [];
  for (const scene of scenes) {
    for (const asset of Object.values(scene.resolvedAssets)) {
      if (asset.status === "degraded") {
        degraded.push({
          sceneId: scene.id,
          assetId: asset.id,
          kind: asset.kind,
          errorMessage: asset.errorMessage ?? "Asset hydration degraded",
        });
      }
    }
  }
  return degraded;
}

export function formatDegradedAssetError(details: DegradedAssetDetail[]): string {
  const summary = details
    .slice(0, 5)
    .map((d) => `[${d.sceneId}.${d.assetId}] ${d.errorMessage}`)
    .join("; ");
  const more = details.length > 5 ? ` (+${details.length - 5} more)` : "";
  return `Asset hydration failed (${details.length} degraded): ${summary}${more}`;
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
  degradedAssets: DegradedAssetDetail[];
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
    degradedAssets: collectDegradedAssets([res.scene]),
  };
}

async function resolveBrandKitLogoUrl(
  deps: Pick<SceneHydrationDeps, "workspace" | "storage" | "uploadRepo">,
  projectSlug: string | undefined,
  meta: ProjectMeta,
): Promise<{ key: string; url: string } | null> {
  const bk = meta.brandKit;
  if (!bk || bk.logoUrl) return null;

  if (bk.logoUploadId) {
    const upload = deps.uploadRepo.findById(bk.logoUploadId);
    if (upload) {
      const absUpload = path.resolve(deps.workspace.workspaceDir, upload.file_path);
      if (await Bun.file(absUpload).exists()) {
        return {
          key: `upload:${bk.logoUploadId}`,
          url: deps.storage.getPublicOrProxyUrl(upload.file_path),
        };
      }
    }
  }

  if (bk.logoPath && projectSlug) {
    const normalized = normalizeRelativeAssetPath(bk.logoPath);
    if (normalized) {
      const workspaceRel = `projects/${projectSlug}/${normalized}`;
      try {
        const abs = await deps.workspace.resolveSafeWorkspacePath(workspaceRel);
        if (await Bun.file(abs).exists()) {
          return {
            key: `path:${normalized}`,
            url: deps.storage.getPublicOrProxyUrl(workspaceRel),
          };
        }
      } catch {
        // Ignore invalid relative logoPath
      }
    }
  }

  return null;
}

export async function resolveBrandKitLogoForMeta(
  deps: Pick<SceneHydrationDeps, "workspace" | "storage" | "uploadRepo">,
  projectSlug: string | undefined,
  meta: ProjectMeta,
): Promise<ProjectMeta> {
  const resolved = await resolveBrandKitLogoUrl(deps, projectSlug, meta);
  if (!resolved || !meta.brandKit) return meta;
  return {
    ...meta,
    brandKit: {
      ...meta.brandKit,
      logoUrl: resolved.url,
    },
  };
}

async function resolveSingleLocalAssetInfo(
  deps: Pick<SceneHydrationDeps, "workspace" | "storage" | "uploadRepo">,
  projectSlug: string | undefined,
  asset: AssetRequest,
): Promise<{
  info: ResolvedLocalAssetInfo;
  fallbackHash: string;
} | null> {
  if (asset.uploadId) {
    const upload = deps.uploadRepo.findById(asset.uploadId);
    if (upload) {
      const absUpload = path.resolve(
        deps.workspace.workspaceDir,
        upload.file_path,
      );
      if (await Bun.file(absUpload).exists()) {
        const isVideo = upload.mime_type?.startsWith("video/");
        return {
          fallbackHash: `preview:${asset.uploadId}`,
          info: {
            status: "ready",
            url: deps.storage.getPublicOrProxyUrl(upload.file_path),
            width: upload.width ?? undefined,
            height: upload.height ?? undefined,
            mediaType: isVideo ? "video" : "image",
            durationSec: upload.duration_sec ?? undefined,
          },
        };
      }
    }
    return {
      fallbackHash: "preview:missing",
      info: {
        status: "degraded",
        url: null,
        errorMessage: `Upload "${asset.uploadId}" not found`,
      },
    };
  }

  if (asset.path) {
    const normalized = normalizeRelativeAssetPath(asset.path);
    if (!normalized) {
      return {
        fallbackHash: "preview:invalid",
        info: {
          status: "degraded",
          url: null,
          errorMessage: `Invalid relative asset path "${asset.path}"`,
        },
      };
    }

    if (!projectSlug) {
      return {
        fallbackHash: "preview:missing-project",
        info: {
          status: "degraded",
          url: null,
          errorMessage: `Relative local path "${normalized}" requires projectId in /api/preview (or use /api/projects/:id/preview)`,
        },
      };
    }

    const workspaceRel = `projects/${projectSlug}/${normalized}`;
    try {
      const absAsset =
        await deps.workspace.resolveSafeWorkspacePath(workspaceRel);
      const file = Bun.file(absAsset);
      if (await file.exists()) {
        const ext = path.extname(absAsset).toLowerCase();
        const isVideo = ext === ".mp4" || ext === ".webm" || ext === ".mov";
        if (isVideo) {
          const info = await probeMediaInfo(absAsset).catch(() => null);
          return {
            fallbackHash: `preview:${normalized}`,
            info: {
              status: "ready",
              url: deps.storage.getPublicOrProxyUrl(workspaceRel),
              width: info?.width,
              height: info?.height,
              mediaType: "video",
              durationSec: info?.durationSec,
            },
          };
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const mime =
          ext === ".jpg" || ext === ".jpeg"
            ? "image/jpeg"
            : ext === ".webp"
              ? "image/webp"
              : ext === ".png"
                ? "image/png"
                : undefined;
        const dims = mime ? probeImageDimensions(bytes, mime) : {};
        return {
          fallbackHash: `preview:${normalized}`,
          info: {
            status: "ready",
            url: deps.storage.getPublicOrProxyUrl(workspaceRel),
            width: dims.width,
            height: dims.height,
            mediaType: "image",
          },
        };
      }
    } catch {
      // fall through to degraded
    }

    return {
      fallbackHash: "preview:missing",
      info: {
        status: "degraded",
        url: null,
        errorMessage: `Local asset file missing at ${normalized}`,
      },
    };
  }

  return null;
}

export async function resolveLocalPreviewMap(
  deps: Pick<SceneHydrationDeps, "workspace" | "storage" | "uploadRepo">,
  projectSlug: string,
  draftIR: DraftIR,
): Promise<LocalPreviewResolutionMap> {
  const assets: Record<string, ResolvedLocalAssetInfo> = {};
  const seenKeys = new Set<string>();

  for (const scene of draftIR.scenes) {
    for (const asset of scene.assets ?? []) {
      if (asset.kind !== "local-upload") continue;
      const key = getLocalAssetLocatorKey(asset);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);

      const resolved = await resolveSingleLocalAssetInfo(deps, projectSlug, asset);
      if (resolved) {
        assets[key] = resolved.info;
      }
    }
  }

  const brandKitLogos: Record<string, string> = {};
  const logo = await resolveBrandKitLogoUrl(deps, projectSlug, draftIR.meta);
  if (logo) {
    brandKitLogos[logo.key] = logo.url;
  }

  return {
    assets,
    ...(Object.keys(brandKitLogos).length > 0 ? { brandKitLogos } : {}),
  };
}

export async function resolveLocalAssetsForPreview(
  deps: Pick<SceneHydrationDeps, "workspace" | "storage" | "uploadRepo">,
  projectSlug: string | undefined,
  finalIR: FinalIR,
): Promise<FinalIR> {
  const resolvedMeta = await resolveBrandKitLogoForMeta(
    deps,
    projectSlug,
    finalIR.meta,
  );

  const scenes = await Promise.all(
    finalIR.scenes.map(async (scene) => {
      const assets = scene.assets ?? [];
      if (assets.length === 0) return scene;

      const nextResolved = { ...scene.resolvedAssets };
      for (const asset of assets) {
        if (asset.kind !== "local-upload") continue;
        if (nextResolved[asset.id]?.status === "ready") continue;

        const resolved = await resolveSingleLocalAssetInfo(deps, projectSlug, asset);
        if (resolved) {
          nextResolved[asset.id] = {
            id: asset.id,
            kind: asset.kind,
            assetHash: nextResolved[asset.id]?.assetHash ?? resolved.fallbackHash,
            ...resolved.info,
          };
        }
      }

      return {
        ...scene,
        resolvedAssets: nextResolved,
      };
    }),
  );

  return {
    ...finalIR,
    meta: {
      ...finalIR.meta,
      ...resolvedMeta,
    },
    scenes,
  };
}

export async function hydrateProject(
  deps: SceneHydrationDeps,
  input: {
    projectId: string;
    projectSlug: string;
    draftIR: DraftIR;
    force?: boolean;
    onlyFailed?: boolean;
    sceneIds?: string[];
    allowDegraded?: boolean;
    onProgress?: (
      completed: number,
      total: number,
      stats: HydrationStats,
      sceneStates: HydrationSceneState[],
    ) => void;
  },
): Promise<{
  finalIR: FinalIR;
  stats: HydrationStats;
  sceneStates: HydrationSceneState[];
}> {
  const existingMap = await deps.workspace.readHydratedScenes(input.projectSlug);
  const total = input.draftIR.scenes.length;
  const targetIdSet =
    input.sceneIds && input.sceneIds.length > 0 ? new Set(input.sceneIds) : null;

  const stats: HydrationStats = {
    totalScenes: total,
    sceneCacheHits: 0,
    audioCacheHits: 0,
    audioSynthesized: 0,
    assetCacheHits: 0,
    assetGenerated: 0,
    assetDegraded: 0,
  };
  const sceneStates: HydrationSceneState[] = input.draftIR.scenes.map((s, idx) => ({
    sceneId: s.id,
    sceneIndex: idx,
    type: s.type,
    status: "pending",
  }));
  let completed = 0;

  const rawScenes = await mapWithConcurrency(
    input.draftIR.scenes,
    deps.config.ioWorkerConcurrency,
    async (draftScene, idx) => {
      const existingCache = existingMap[draftScene.id];
      const shouldSkipForTarget =
        targetIdSet !== null &&
        !targetIdSet.has(draftScene.id) &&
        existingCache?.hydrationState === "real";

      const existingHasDegraded = existingCache
        ? Object.values(existingCache.resolvedAssets).some((a) => a.status === "degraded")
        : false;
      const shouldSkipForOnlyFailed =
        Boolean(input.onlyFailed) &&
        !input.force &&
        existingCache?.hydrationState === "real" &&
        !existingHasDegraded;

      if (shouldSkipForTarget || shouldSkipForOnlyFailed) {
        completed += 1;
        stats.sceneCacheHits += 1;
        stats.audioCacheHits += 1;
        stats.assetCacheHits += Object.keys(existingCache!.resolvedAssets).length;
        sceneStates[idx] = {
          sceneId: draftScene.id,
          sceneIndex: idx,
          type: draftScene.type,
          status: "cached",
          durationMs: existingCache!.audio.durationMs,
        };
        input.onProgress?.(completed, total, { ...stats }, [...sceneStates]);
        return existingCache!;
      }

      sceneStates[idx] = {
        sceneId: draftScene.id,
        sceneIndex: idx,
        type: draftScene.type,
        status: "running",
      };

      try {
        const res = await hydrateSceneCore(deps, {
          projectId: input.projectId,
          projectSlug: input.projectSlug,
          draftIR: input.draftIR,
          sceneIndex: idx,
          existingCache,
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

        const degraded = collectDegradedAssets([res.scene]);
        sceneStates[idx] = {
          sceneId: draftScene.id,
          sceneIndex: idx,
          type: draftScene.type,
          status:
            degraded.length > 0
              ? "degraded"
              : res.sceneCacheHit
                ? "cached"
                : "hydrated",
          durationMs: res.scene.audio.durationMs,
          ...(degraded.length > 0
            ? { errorMessage: degraded.map((d) => d.errorMessage).join("; ") }
            : {}),
        };

        input.onProgress?.(completed, total, { ...stats }, [...sceneStates]);
        return res.scene;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sceneStates[idx] = {
          sceneId: draftScene.id,
          sceneIndex: idx,
          type: draftScene.type,
          status: "failed",
          errorMessage: msg,
        };
        input.onProgress?.(completed, total, { ...stats }, [...sceneStates]);
        throw err;
      }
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

  if (!input.allowDegraded) {
    const degraded = collectDegradedAssets(finalIR.scenes);
    if (degraded.length > 0) {
      throw new NonRetryableError(formatDegradedAssetError(degraded));
    }
  }

  return { finalIR, stats, sceneStates };
}

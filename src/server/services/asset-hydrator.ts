import path from "node:path";
import { computeAssetHash } from "../../shared/hydration/canonical-hash";
import type {
  AssetRequest,
  DraftScene,
  ProjectMeta,
  ResolvedAsset,
} from "../../shared/ir/types";
import { getThemeTokens } from "../../shared/theme/tokens";
import type { StorageAdapter } from "../adapters/storage";
import type { AppConfig } from "../config";
import type { CacheRepository, UploadRepository } from "../db/repositories";
import type { ImageProvider } from "../providers/image";
import {
  mimeToExt,
  normalizeImageMime,
  type SupportedImageMime,
} from "../utils/image-probe";
import { logger } from "../utils/logger";
import type { MermaidRenderer } from "./mermaid-renderer";
import type { WorkspaceService } from "./workspace-service";

export interface AssetHydrationDeps {
  config: AppConfig;
  workspace: WorkspaceService;
  storage: StorageAdapter;
  cacheRepo: CacheRepository;
  uploadRepo: UploadRepository;
  imageProvider: ImageProvider;
  mermaidRenderer: MermaidRenderer;
}

export interface AssetHydrationSummary {
  resolvedAssets: Record<string, ResolvedAsset>;
  cacheHits: number;
  generatedCount: number;
  degradedCount: number;
}

async function hydrateSingleAsset(
  deps: AssetHydrationDeps,
  projectId: string,
  projectSlug: string,
  meta: ProjectMeta,
  asset: AssetRequest,
): Promise<{ resolved: ResolvedAsset; cacheHit: boolean }> {
  const {
    config,
    workspace,
    storage,
    cacheRepo,
    uploadRepo,
    imageProvider,
    mermaidRenderer,
  } = deps;

  const assetHash = await computeAssetHash(meta, asset, {
    imageProvider: config.imageProvider,
    imageModel: config.imageModel,
    imageSize: config.imageSize,
    imageThinkingLevel: config.imageThinkingLevel,
    imageEnableSearch: config.imageEnableSearch,
  });
  const hashHex = assetHash.replace(/^sha256:/, "");
  const shortHex = hashHex.slice(0, 16);

  // 1. Local upload asset
  if (asset.kind === "local-upload") {
    if (!asset.uploadId) {
      return {
        resolved: {
          id: asset.id,
          kind: asset.kind,
          assetHash,
          status: "degraded",
          url: null,
          errorMessage: "Missing uploadId for local-upload asset",
        },
        cacheHit: false,
      };
    }

    const upload = uploadRepo.findById(asset.uploadId);
    if (!upload) {
      return {
        resolved: {
          id: asset.id,
          kind: asset.kind,
          assetHash,
          status: "degraded",
          url: null,
          errorMessage: `Upload "${asset.uploadId}" not found`,
        },
        cacheHit: false,
      };
    }

    const absUpload = path.resolve(workspace.workspaceDir, upload.file_path);
    if (!(await Bun.file(absUpload).exists())) {
      return {
        resolved: {
          id: asset.id,
          kind: asset.kind,
          assetHash,
          status: "degraded",
          url: null,
          errorMessage: `Uploaded file missing at ${upload.file_path}`,
        },
        cacheHit: false,
      };
    }

    return {
      resolved: {
        id: asset.id,
        kind: asset.kind,
        assetHash,
        status: "ready",
        url: storage.getPublicOrProxyUrl(upload.file_path),
        width: upload.width ?? undefined,
        height: upload.height ?? undefined,
      },
      cacheHit: true,
    };
  }

  // 2. Check global asset_cache
  const cached = cacheRepo.getAssetCache(assetHash);
  if (cached) {
    const cacheAbs = path.resolve(workspace.workspaceDir, cached.file_path);
    if (await Bun.file(cacheAbs).exists()) {
      cacheRepo.touchAssetCache(assetHash);
      const ext = mimeToExt(normalizeImageMime(cached.mime_type));
      const targetAbs = path.join(
        workspace.getProjectSubPaths(projectSlug).assetsDir,
        `${asset.id}_${shortHex}.${ext}`,
      );
      await workspace.materializeFile(cacheAbs, targetAbs);
      const relPath = workspace.toWorkspaceRelativePath(targetAbs);

      return {
        resolved: {
          id: asset.id,
          kind: asset.kind,
          assetHash,
          status: "ready",
          url: storage.getPublicOrProxyUrl(relPath),
          width: cached.width ?? undefined,
          height: cached.height ?? undefined,
        },
        cacheHit: true,
      };
    }
  }

  // 3. Generate AI image or render Mermaid diagram with graceful degradation
  try {
    let bytes: Uint8Array;
    let mimeType: SupportedImageMime;
    let width: number | undefined;
    let height: number | undefined;

    if (asset.kind === "mermaid") {
      const themeTokens = getThemeTokens(meta.theme);
      let rendered;
      try {
        rendered = await mermaidRenderer.renderToPng(asset.prompt, themeTokens);
      } catch {
        rendered = await mermaidRenderer.renderToPng(asset.prompt, themeTokens);
      }
      bytes = rendered.pngBytes;
      mimeType = "image/png";
      width = rendered.width;
      height = rendered.height;
    } else {
      const generated = await imageProvider.generate({
        prompt: asset.prompt,
        aspectRatio: asset.aspectRatio ?? "16:9",
      });
      bytes = generated.imageBytes;
      mimeType = generated.mimeType;
      width = generated.width;
      height = generated.height;
    }

    const ext = mimeToExt(mimeType);
    const cacheRel = `.ppt2vid/cache/assets/${hashHex}.${ext}`;
    const cacheAbs = path.join(workspace.workspaceDir, cacheRel);
    await workspace.atomicWriteBytes(cacheAbs, bytes);

    const now = Date.now();
    cacheRepo.putAssetCache({
      asset_hash: assetHash,
      kind: asset.kind,
      mime_type: mimeType,
      file_path: cacheRel,
      width: width ?? null,
      height: height ?? null,
      size_bytes: bytes.byteLength,
      last_accessed_at: now,
      created_at: now,
    });

    const targetAbs = path.join(
      workspace.getProjectSubPaths(projectSlug).assetsDir,
      `${asset.id}_${shortHex}.${ext}`,
    );
    await workspace.materializeFile(cacheAbs, targetAbs);
    const targetRel = workspace.toWorkspaceRelativePath(targetAbs);

    return {
      resolved: {
        id: asset.id,
        kind: asset.kind,
        assetHash,
        status: "ready",
        url: storage.getPublicOrProxyUrl(targetRel),
        width,
        height,
      },
      cacheHit: false,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    logger.warn("Asset hydration degraded", {
      projectId,
      stage: "asset-hydrator",
      assetId: asset.id,
      kind: asset.kind,
      error: errorMessage,
    });
    return {
      resolved: {
        id: asset.id,
        kind: asset.kind,
        assetHash,
        status: "degraded",
        url: null,
        errorMessage,
      },
      cacheHit: false,
    };
  }
}

export async function hydrateSceneAssets(
  deps: AssetHydrationDeps,
  input: {
    projectId: string;
    projectSlug: string;
    meta: ProjectMeta;
    scene: DraftScene;
  },
): Promise<AssetHydrationSummary> {
  const assets = input.scene.assets ?? [];
  if (assets.length === 0) {
    return {
      resolvedAssets: {},
      cacheHits: 0,
      generatedCount: 0,
      degradedCount: 0,
    };
  }

  const results = await Promise.all(
    assets.map((asset) =>
      hydrateSingleAsset(
        deps,
        input.projectId,
        input.projectSlug,
        input.meta,
        asset,
      ),
    ),
  );

  const resolvedAssets: Record<string, ResolvedAsset> = {};
  let cacheHits = 0;
  let generatedCount = 0;
  let degradedCount = 0;

  for (const r of results) {
    resolvedAssets[r.resolved.id] = r.resolved;
    if (r.resolved.status === "degraded") {
      degradedCount += 1;
    } else if (r.cacheHit) {
      cacheHits += 1;
    } else {
      generatedCount += 1;
    }
  }

  return {
    resolvedAssets,
    cacheHits,
    generatedCount,
    degradedCount,
  };
}

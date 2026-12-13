import path from "node:path";
import { computeAssetHash } from "../../shared/hydration/canonical-hash";
import { normalizeRelativeAssetPath } from "../../shared/ir/asset-path";
import type {
  AssetRequest,
  DraftScene,
  ProjectMeta,
  ResolvedAsset,
} from "../../shared/ir/types";
import type { StorageAdapter } from "../adapters/storage";
import type { AppConfig } from "../config";
import type { CacheRepository, UploadRepository } from "../db/repositories";
import type { ImageProvider } from "../providers/image";
import {
  mimeToExt,
  normalizeImageMime,
  probeImageDimensions,
  type SupportedImageMime,
} from "../utils/image-probe";
import { logger } from "../utils/logger";
import type { WorkspaceService } from "./workspace-service";

export function composeImagePrompt(
  prompt: string,
  imageStylePrefix?: string,
): string {
  const prefix = imageStylePrefix?.trim() ?? "";
  const subject = prompt.trim();
  if (!prefix) return prompt;
  if (!subject) return prefix;
  return `Style: ${prefix}\n\nSubject: ${subject}`;
}

export interface AssetHydrationDeps {
  config: AppConfig;
  workspace: WorkspaceService;
  storage: StorageAdapter;
  cacheRepo: CacheRepository;
  uploadRepo: UploadRepository;
  imageProvider: ImageProvider;
}

export interface AssetHydrationSummary {
  resolvedAssets: Record<string, ResolvedAsset>;
  cacheHits: number;
  generatedCount: number;
  degradedCount: number;
}

function degradedLocalAsset(
  asset: AssetRequest,
  assetHash: string,
  errorMessage: string,
): { resolved: ResolvedAsset; cacheHit: boolean } {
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

async function hydrateLocalAsset(
  deps: AssetHydrationDeps,
  projectSlug: string,
  asset: AssetRequest,
  assetHash: string,
): Promise<{ resolved: ResolvedAsset; cacheHit: boolean }> {
  const { workspace, storage, uploadRepo } = deps;

  if (asset.uploadId) {
    const upload = uploadRepo.findById(asset.uploadId);
    if (!upload) {
      return degradedLocalAsset(
        asset,
        assetHash,
        `Upload "${asset.uploadId}" not found`,
      );
    }

    const absUpload = path.resolve(workspace.workspaceDir, upload.file_path);
    if (!(await Bun.file(absUpload).exists())) {
      return degradedLocalAsset(
        asset,
        assetHash,
        `Uploaded file missing at ${upload.file_path}`,
      );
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

  if (asset.path) {
    const normalized = normalizeRelativeAssetPath(asset.path);
    if (!normalized) {
      return degradedLocalAsset(
        asset,
        assetHash,
        `Invalid relative asset path "${asset.path}"`,
      );
    }

    const workspaceRel = `projects/${projectSlug}/${normalized}`;
    let absAsset: string;
    try {
      absAsset = await workspace.resolveSafeWorkspacePath(workspaceRel);
    } catch (err) {
      return degradedLocalAsset(
        asset,
        assetHash,
        err instanceof Error
          ? err.message
          : `Forbidden asset path "${normalized}"`,
      );
    }

    const file = Bun.file(absAsset);
    if (!(await file.exists())) {
      return degradedLocalAsset(
        asset,
        assetHash,
        `Local asset file missing at ${normalized}`,
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const ext = path.extname(absAsset).toLowerCase();
    const probedMime =
      ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".webp"
          ? "image/webp"
          : ext === ".png"
            ? "image/png"
            : undefined;
    const dims = probedMime ? probeImageDimensions(bytes, probedMime) : {};

    return {
      resolved: {
        id: asset.id,
        kind: asset.kind,
        assetHash,
        status: "ready",
        url: storage.getPublicOrProxyUrl(workspaceRel),
        width: dims.width,
        height: dims.height,
      },
      cacheHit: true,
    };
  }

  return degradedLocalAsset(
    asset,
    assetHash,
    "Missing uploadId or path for local-upload asset",
  );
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

  // 1. Local upload / project-relative asset
  if (asset.kind === "local-upload") {
    return await hydrateLocalAsset(deps, projectSlug, asset, assetHash);
  }

  // 2. Mermaid diagrams are rendered directly as vector SVG in Preview & Remotion
  if (asset.kind === "mermaid") {
    if (!asset.prompt.trim()) {
      return {
        resolved: {
          id: asset.id,
          kind: asset.kind,
          assetHash,
          status: "degraded",
          url: null,
          errorMessage: "Empty Mermaid diagram source",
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
        url: null,
      },
      cacheHit: true,
    };
  }

  // 3. Check global asset_cache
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

  // 4. Generate AI image with graceful degradation
  try {
    const generated = await imageProvider.generate({
      prompt: composeImagePrompt(asset.prompt, meta.brandKit?.imageStylePrefix),
      aspectRatio: asset.aspectRatio ?? "16:9",
    });
    const bytes: Uint8Array = generated.imageBytes;
    const mimeType: SupportedImageMime = generated.mimeType;
    const width: number | undefined = generated.width;
    const height: number | undefined = generated.height;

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

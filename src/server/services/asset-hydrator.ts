import path from "node:path";
import { computeAssetHash } from "../../shared/hydration/canonical-hash";
import { normalizeRelativeAssetPath } from "../../shared/ir/asset-path";
import type {
  AssetRequest,
  DraftScene,
  ProjectMeta,
  ResolvedAsset,
  ThemeId,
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
import { probeMediaInfo } from "./ffmpeg-post";
import { logger } from "../utils/logger";
import type { WorkspaceService } from "./workspace-service";

const VIDEO_EXTENSIONS = new Set([".mp4", ".webm", ".mov"]);

function isVideoFile(filePath: string, mimeType?: string): boolean {
  if (mimeType?.toLowerCase().startsWith("video/")) return true;
  return VIDEO_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

const THEME_IMAGE_COLOR_GUIDANCE: Record<ThemeId, string> = {
  "tech-dark":
    "deep navy dark canvas background (#031427), cool cyan and indigo rim lighting, high-contrast clean composition matching a dark tech slide, edge-safe framing with no white border and no corner watermark",
  "clean-light":
    "crisp bright neutral studio background (#F8FAFC), clean soft daylight shadows, subtle cobalt blue accents, edge-safe framing with no corner watermark",
  editorial:
    "warm cream editorial paper tone (#F6F2EA), refined matte print aesthetic with muted terracotta and amber accents, edge-safe framing with no corner watermark",
};

export function composeImagePrompt(
  prompt: string,
  imageStylePrefix?: string,
  themeId?: ThemeId,
): string {
  const prefix = imageStylePrefix?.trim() ?? "";
  const subject = prompt.trim();
  const themeHint = themeId ? THEME_IMAGE_COLOR_GUIDANCE[themeId] : "";

  const parts: string[] = [];
  if (prefix) parts.push(`Style: ${prefix}`);
  if (themeHint) parts.push(`Theme Harmony: ${themeHint}`);
  if (subject) parts.push(`Subject: ${subject}`);
  if (parts.length === 0) return prompt;
  if (!prefix && !themeHint) return prompt;
  return parts.join("\n\n");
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

    if (asset.mediaType === "video" || isVideoFile(upload.file_path, upload.mime_type)) {
      try {
        const info = await probeMediaInfo(absUpload);
        if (!info.hasVideo) {
          return degradedLocalAsset(
            asset,
            assetHash,
            `Uploaded video "${upload.original_name}" has no valid video stream`,
          );
        }
        return {
          resolved: {
            id: asset.id,
            kind: asset.kind,
            assetHash,
            status: "ready",
            url: storage.getPublicOrProxyUrl(upload.file_path),
            width: info.width ?? upload.width ?? undefined,
            height: info.height ?? upload.height ?? undefined,
            mediaType: "video",
            durationSec:
              Number.isFinite(info.durationSec) && info.durationSec > 0
                ? Math.round(info.durationSec * 1000) / 1000
                : (upload.duration_sec ?? undefined),
          },
          cacheHit: true,
        };
      } catch (err) {
        return degradedLocalAsset(
          asset,
          assetHash,
          `Corrupt video asset: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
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
        mediaType: "image",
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

    if (asset.mediaType === "video" || isVideoFile(absAsset)) {
      try {
        const info = await probeMediaInfo(absAsset);
        if (!info.hasVideo) {
          return degradedLocalAsset(
            asset,
            assetHash,
            `Local video asset "${normalized}" has no valid video stream`,
          );
        }
        return {
          resolved: {
            id: asset.id,
            kind: asset.kind,
            assetHash,
            status: "ready",
            url: storage.getPublicOrProxyUrl(workspaceRel),
            width: info.width,
            height: info.height,
            mediaType: "video",
            durationSec:
              Number.isFinite(info.durationSec) && info.durationSec > 0
                ? Math.round(info.durationSec * 1000) / 1000
                : undefined,
          },
          cacheHit: true,
        };
      } catch (err) {
        return degradedLocalAsset(
          asset,
          assetHash,
          `Corrupt local video "${normalized}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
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
        mediaType: "image",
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
      prompt: composeImagePrompt(
        asset.prompt,
        meta.brandKit?.imageStylePrefix,
        asset.themeBlend === true ? meta.theme : undefined,
      ),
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

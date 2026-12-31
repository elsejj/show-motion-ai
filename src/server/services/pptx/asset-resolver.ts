import path from "node:path";
import { normalizeRelativeAssetPath } from "../../../shared/ir/asset-path";
import type { DraftIR, FinalIR, FinalScene } from "../../../shared/ir/types";
import { getThemeTokens } from "../../../shared/theme/tokens";
import type { AppContext } from "../../app-context";
import {
  probeImageDimensions,
  type SupportedImageMime,
} from "../../utils/image-probe";
import { logger } from "../../utils/logger";

export interface ResolvedPptxImage {
  dataUri: string;
  width: number;
  height: number;
  mimeType: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function guessImageMime(filePath: string): SupportedImageMime | "image/svg+xml" | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return null;
}

function bytesToImage(
  bytes: Uint8Array,
  mimeType: string,
): ResolvedPptxImage | null {
  if (bytes.byteLength === 0) return null;
  if (mimeType === "image/png" || mimeType === "image/jpeg" || mimeType === "image/webp") {
    const dims = probeImageDimensions(bytes, mimeType);
    const dataUri = `${mimeType};base64,${Buffer.from(bytes).toString("base64")}`;
    return {
      dataUri,
      width: dims?.width ?? 1600,
      height: dims?.height ?? 900,
      mimeType,
    };
  }
  if (mimeType === "image/svg+xml") {
    const dataUri = `image/svg+xml;base64,${Buffer.from(bytes).toString("base64")}`;
    return {
      dataUri,
      width: 1600,
      height: 900,
      mimeType,
    };
  }
  return null;
}

async function resolveDiskFile(
  ctx: AppContext,
  input: {
    uploadId?: string;
    relPath?: string;
    mediaUrl?: string | null;
    projectSlug?: string;
    baseDir?: string;
  },
): Promise<string | null> {
  if (input.uploadId) {
    const upload = ctx.uploadRepo.findById(input.uploadId);
    if (upload) {
      const abs = path.resolve(ctx.workspace.workspaceDir, upload.file_path);
      if (await Bun.file(abs).exists()) return abs;
    }
  }

  if (input.mediaUrl && input.mediaUrl.startsWith("/api/media/")) {
    const rel = decodeURIComponent(input.mediaUrl.slice("/api/media/".length));
    try {
      const abs = await ctx.workspace.resolveSafeWorkspacePath(rel);
      if (await Bun.file(abs).exists()) return abs;
    } catch {
      // ignore invalid path
    }
  }

  if (input.relPath) {
    const norm = normalizeRelativeAssetPath(input.relPath);
    if (norm) {
      if (input.projectSlug) {
        try {
          const abs = await ctx.workspace.resolveSafeWorkspacePath(
            `projects/${input.projectSlug}/${norm}`,
          );
          if (await Bun.file(abs).exists()) return abs;
        } catch {
          // ignore
        }
      }
      if (input.baseDir) {
        const abs = path.resolve(input.baseDir, norm);
        if (abs.startsWith(input.baseDir + path.sep) && (await Bun.file(abs).exists())) {
          return abs;
        }
      }
    }
  }

  return null;
}

export async function resolveNativePptxAssets(
  ctx: AppContext,
  input: {
    ir: DraftIR | FinalIR;
    projectSlug?: string;
    baseDir?: string;
    hydratedScenes?: Record<string, FinalScene>;
    renderMermaid?: boolean;
  },
): Promise<{
  assets: Map<string, ResolvedPptxImage>;
  brandLogo?: ResolvedPptxImage;
  warnings: string[];
}> {
  const assets = new Map<string, ResolvedPptxImage>();
  const warnings: string[] = [];
  const tokens = getThemeTokens(input.ir.meta.theme, input.ir.meta.brandKit);
  const renderMermaid = input.renderMermaid ?? true;

  // Resolve brand logo if configured
  let brandLogo: ResolvedPptxImage | undefined;
  const bk = input.ir.meta.brandKit;
  if (bk && (bk.logoUploadId || bk.logoPath || bk.logoUrl)) {
    const absLogo = await resolveDiskFile(ctx, {
      uploadId: bk.logoUploadId,
      relPath: bk.logoPath,
      mediaUrl: bk.logoUrl,
      projectSlug: input.projectSlug,
      baseDir: input.baseDir,
    });
    if (absLogo) {
      const mime = guessImageMime(absLogo);
      if (mime) {
        const bytes = new Uint8Array(await Bun.file(absLogo).arrayBuffer());
        brandLogo = bytesToImage(bytes, mime) ?? undefined;
      }
    }
  }

  for (const scene of input.ir.scenes) {
    for (const asset of scene.assets ?? []) {
      const key = `${scene.id}:${asset.id}`;
      if (asset.kind === "mermaid") {
        if (!renderMermaid || !asset.prompt.trim()) continue;
        try {
          const rendered = await ctx.renderService.renderMermaidPng({
            source: asset.prompt,
            theme: tokens,
          });
          const img = bytesToImage(rendered.pngBytes, "image/png");
          if (img) {
            assets.set(key, {
              ...img,
              width: rendered.width,
              height: rendered.height,
            });
          }
        } catch (err) {
          const msg = `Mermaid render failed for ${key}: ${err instanceof Error ? err.message : String(err)}`;
          warnings.push(msg);
          logger.warn(msg, { stage: "pptx-native" });
        }
        continue;
      }

      const resolved = input.hydratedScenes?.[scene.id]?.resolvedAssets?.[asset.id];
      const absPath = await resolveDiskFile(ctx, {
        uploadId: asset.uploadId,
        relPath: asset.path,
        mediaUrl: resolved?.url,
        projectSlug: input.projectSlug,
        baseDir: input.baseDir,
      });

      if (!absPath) {
        if (asset.kind === "local-upload") {
          warnings.push(`Local asset not found for ${key}`);
        }
        continue;
      }

      const mime = guessImageMime(absPath);
      if (!mime) {
        warnings.push(`Skipped non-image asset for ${key} (${path.basename(absPath)})`);
        continue;
      }

      const bytes = new Uint8Array(await Bun.file(absPath).arrayBuffer());
      const img = bytesToImage(bytes, mime);
      if (img) assets.set(key, img);
    }
  }

  return { assets, brandLogo, warnings };
}

/**
 * Compute proportional image placement rectangle inside `box` (always avoiding distortion).
 */
export function fitBoxRect(
  imgW: number,
  imgH: number,
  box: Rect,
  _fit: "contain" | "cover" = "contain",
): Rect {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const imgRatio = safeW / safeH;
  const boxRatio = box.w / Math.max(0.01, box.h);

  let w = box.w;
  let h = box.h;
  if (imgRatio > boxRatio) {
    h = box.w / imgRatio;
  } else {
    w = box.h * imgRatio;
  }
  return {
    x: box.x + (box.w - w) / 2,
    y: box.y + (box.h - h) / 2,
    w,
    h,
  };
}

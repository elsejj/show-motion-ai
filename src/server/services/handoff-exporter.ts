import path from "node:path";
import {
  buildDeckDigestMarkdown,
  buildHandoffDeckMarkdown,
  buildPptMasterNotesMarkdown,
  planDeckBeats,
  type PptxStepMode,
} from "../../shared/export";
import { mockHydrate } from "../../shared/hydration/mock-hydrator";
import { normalizeRelativeAssetPath } from "../../shared/ir/asset-path";
import type { ExportFileRef } from "../../shared/ir/publish";
import type { DraftIR, FinalIR, FinalScene } from "../../shared/ir/types";
import type { AppContext } from "../app-context";
import type { ProjectRow } from "../db/repositories";
import { createZipArchive } from "../utils/zip";
import {
  guessExportMimeType,
  PublishValidationError,
  toAbsoluteUrl,
  toEncodedMediaPath,
} from "./publish-service";
import { rewriteMediaUrlsForRender } from "./render-service";
import { resolveLocalPreviewMap } from "./scene-hydrator";
import { sanitizeOutputProjectName } from "./workspace-service";

function sanitizeZipFilenameSegment(input: string): string {
  const cleaned = input
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return cleaned || "asset";
}

function allocateUniqueAssetPath(
  baseName: string,
  ext: string,
  used: Set<string>,
): string {
  const safeBase = sanitizeZipFilenameSegment(baseName);
  const safeExt = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  let candidate = `assets/${safeBase}${safeExt}`;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `assets/${safeBase}_${counter}${safeExt}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

export interface HandoffBundleResult {
  zipBytes: Uint8Array;
  absPath: string;
  fileRef: ExportFileRef;
  includedFiles: string[];
  slideCount: number;
}

async function resolveAssetFileOnDisk(
  ctx: AppContext,
  projectSlug: string,
  asset: NonNullable<DraftIR["scenes"][number]["assets"]>[number],
  sceneId: string,
  hydratedScenes: Record<string, FinalScene>,
): Promise<string | null> {
  if (asset.kind === "local-upload") {
    if (asset.uploadId) {
      const upload = ctx.uploadRepo.findById(asset.uploadId);
      if (!upload) return null;
      const abs = path.resolve(ctx.workspace.workspaceDir, upload.file_path);
      return (await Bun.file(abs).exists()) ? abs : null;
    }
    if (asset.path) {
      const norm = normalizeRelativeAssetPath(asset.path);
      if (!norm) return null;
      try {
        const abs = await ctx.workspace.resolveSafeWorkspacePath(
          `projects/${projectSlug}/${norm}`,
        );
        return (await Bun.file(abs).exists()) ? abs : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  if (asset.kind === "ai-image") {
    const resolved = hydratedScenes[sceneId]?.resolvedAssets?.[asset.id];
    const url = resolved?.url;
    if (url && url.startsWith("/api/media/")) {
      const rel = decodeURIComponent(url.slice("/api/media/".length));
      try {
        const abs = await ctx.workspace.resolveSafeWorkspacePath(rel);
        return (await Bun.file(abs).exists()) ? abs : null;
      } catch {
        return null;
      }
    }
  }

  return null;
}

export async function exportHandoffBundleFromIR(input: {
  ir: DraftIR | FinalIR;
  stepMode?: PptxStepMode;
  assetEntries?: Array<{ key: string; zipPath: string; data: Uint8Array | string }>;
  referenceSlides?: Array<{ zipPath: string; data: Uint8Array }>;
}): Promise<{
  zipBytes: Uint8Array;
  includedFiles: string[];
  slideCount: number;
}> {
  const { ir, stepMode = "progressive", assetEntries = [], referenceSlides = [] } = input;
  const plans = planDeckBeats(ir, stepMode);

  const assetMap = new Map<string, string>();
  const zipEntries: Array<{ name: string; data: Uint8Array | string }> = [];

  for (const entry of assetEntries) {
    assetMap.set(entry.key, entry.zipPath);
    zipEntries.push({ name: entry.zipPath, data: entry.data });
  }

  const deckMd = buildHandoffDeckMarkdown(ir, plans, assetMap);
  const digestMd = buildDeckDigestMarkdown(ir);
  const notesTotalMd = buildPptMasterNotesMarkdown(ir, plans);

  zipEntries.unshift(
    { name: "deck.md", data: deckMd },
    { name: "digest.md", data: digestMd },
    { name: "notes/total.md", data: notesTotalMd },
    { name: "draft.ir.json", data: JSON.stringify(ir, null, 2) },
  );

  for (const ref of referenceSlides) {
    zipEntries.push({ name: ref.zipPath, data: ref.data });
  }

  const zipBytes = createZipArchive(zipEntries);
  return {
    zipBytes,
    includedFiles: zipEntries.map((e) => e.name),
    slideCount: ir.scenes.length,
  };
}

export async function exportProjectHandoffBundle(
  ctx: AppContext,
  project: ProjectRow,
  options: {
    includeReferencePngs?: boolean;
    stepMode?: PptxStepMode;
    origin?: string;
  } = {},
): Promise<HandoffBundleResult> {
  const subPaths = ctx.workspace.getProjectSubPaths(project.slug);
  const [draftRead, finalIR, hydratedScenes] = await Promise.all([
    ctx.workspace.readDraftIR(project.slug),
    ctx.workspace.readFinalIR(project.slug),
    ctx.workspace.readHydratedScenes(project.slug),
  ]);

  if (!draftRead) {
    throw new PublishValidationError("draft.ir.json not found for project");
  }

  const sourceIR: DraftIR | FinalIR = finalIR ?? draftRead.draftIR;
  const usedAssetPaths = new Set<string>();
  const assetEntries: Array<{
    key: string;
    zipPath: string;
    data: Uint8Array | string;
  }> = [];

  for (const scene of sourceIR.scenes) {
    for (const asset of scene.assets ?? []) {
      const key = `${scene.id}:${asset.id}`;
      if (asset.kind === "mermaid") {
        const zipPath = allocateUniqueAssetPath(asset.id, ".mmd", usedAssetPaths);
        assetEntries.push({ key, zipPath, data: asset.prompt });
        continue;
      }

      const absPath = await resolveAssetFileOnDisk(
        ctx,
        project.slug,
        asset,
        scene.id,
        hydratedScenes,
      );
      if (!absPath) continue;

      const ext = path.extname(absPath) || ".png";
      const zipPath = allocateUniqueAssetPath(asset.id, ext, usedAssetPaths);
      const bytes = new Uint8Array(await Bun.file(absPath).arrayBuffer());
      assetEntries.push({ key, zipPath, data: bytes });
    }
  }

  const referenceSlides: Array<{ zipPath: string; data: Uint8Array }> = [];
  if (options.includeReferencePngs) {
    const localPreviewMap = await resolveLocalPreviewMap(
      ctx,
      project.slug,
      draftRead.draftIR,
    );
    const hydratedForPreview =
      finalIR ?? mockHydrate(draftRead.draftIR, hydratedScenes, localPreviewMap);
    const renderIR = options.origin
      ? rewriteMediaUrlsForRender(hydratedForPreview, options.origin)
      : hydratedForPreview;

    const preview = await ctx.renderService.renderDeckPreview({
      finalIR: renderIR,
      frameMode: "end",
      previewShowCaptions: false,
      thumbWidth: renderIR.meta.width,
      includeSheet: false,
      checkLayoutOverflow: false,
    });

    for (const thumb of preview.thumbnails) {
      const num = String(thumb.sceneIndex + 1).padStart(2, "0");
      const safeId = sanitizeZipFilenameSegment(thumb.sceneId);
      referenceSlides.push({
        zipPath: `reference_slides/${num}_${safeId}.png`,
        data: thumb.pngBytes,
      });
    }
  }

  const built = await exportHandoffBundleFromIR({
    ir: sourceIR,
    stepMode: options.stepMode ?? "progressive",
    assetEntries,
    referenceSlides,
  });

  const safeTitle = sanitizeOutputProjectName(
    sourceIR.meta.title || project.title || project.slug,
  );
  const filename = `${safeTitle}.zip`;
  const absPath = path.join(subPaths.outputDir, filename);
  await ctx.workspace.atomicWriteBytes(absPath, built.zipBytes);
  const relPath = ctx.workspace.toWorkspaceRelativePath(absPath);
  const url = toEncodedMediaPath(relPath);
  const origin = options.origin ?? "";

  return {
    zipBytes: built.zipBytes,
    absPath,
    fileRef: {
      name: filename,
      relPath,
      url,
      absoluteUrl: toAbsoluteUrl(url, origin),
      mimeType: guessExportMimeType(absPath),
      sizeBytes: built.zipBytes.byteLength,
      mtimeMs: Date.now(),
    },
    includedFiles: built.includedFiles,
    slideCount: built.slideCount,
  };
}

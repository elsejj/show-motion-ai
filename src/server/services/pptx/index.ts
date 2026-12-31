import path from "node:path";
import { planDeckBeats, type PptxStepMode } from "../../../shared/export";
import { mockHydrate } from "../../../shared/hydration/mock-hydrator";
import type {
  ExportFileRef,
  PptxExportMode,
  PptxPostOptions,
} from "../../../shared/ir/publish";
import type { DraftIR, FinalIR, FinalScene } from "../../../shared/ir/types";
import type { AppContext } from "../../app-context";
import type { ProjectRow } from "../../db/repositories";
import {
  guessExportMimeType,
  PublishValidationError,
  toAbsoluteUrl,
  toEncodedMediaPath,
} from "../publish-service";
import { resolveLocalPreviewMap } from "../scene-hydrator";
import { sanitizeOutputProjectName } from "../workspace-service";
import { resolveNativePptxAssets } from "./asset-resolver";
import { buildNativePptxBuffer } from "./native-exporter";
import { buildSnapshotPptxBuffer } from "./snapshot-exporter";

export interface PptxExportResult {
  pptxBytes: Uint8Array;
  absPath?: string;
  fileRef?: ExportFileRef;
  slideCount: number;
  totalBeats: number;
  mode: PptxExportMode;
  stepMode: PptxStepMode;
  warnings: string[];
}

export async function exportDraftIRToPptx(
  ctx: AppContext,
  input: {
    ir: DraftIR | FinalIR;
    cachedRealScenes?: Record<string, FinalScene>;
    projectSlug?: string;
    baseDir?: string;
    options?: PptxPostOptions;
    renderMermaid?: boolean;
  },
): Promise<PptxExportResult> {
  const options = input.options ?? {};
  const mode: PptxExportMode = options.mode ?? "native";
  const stepMode: PptxStepMode = options.stepMode ?? "progressive";

  if (mode === "native") {
    const plans = planDeckBeats(input.ir, stepMode);
    const resolved = await resolveNativePptxAssets(ctx, {
      ir: input.ir,
      projectSlug: input.projectSlug,
      baseDir: input.baseDir,
      hydratedScenes: input.cachedRealScenes,
      renderMermaid: input.renderMermaid ?? true,
    });
    const built = await buildNativePptxBuffer({
      ir: input.ir,
      plans,
      assets: resolved.assets,
      brandLogo: resolved.brandLogo,
      chartMode: options.chartMode ?? "auto",
      includeNotes: options.includeNotes,
    });
    return {
      pptxBytes: built.pptxBytes,
      slideCount: built.slideCount,
      totalBeats: built.totalBeats,
      mode,
      stepMode,
      warnings: resolved.warnings,
    };
  }

  const isFinal = "totalDurationInFrames" in input.ir.meta;
  let finalIR: FinalIR;
  if (isFinal) {
    finalIR = input.ir as FinalIR;
  } else {
    const draft = input.ir as DraftIR;
    const localPreviewMap = input.projectSlug
      ? await resolveLocalPreviewMap(ctx, input.projectSlug, draft)
      : undefined;
    finalIR = mockHydrate(draft, input.cachedRealScenes, localPreviewMap);
  }

  const plans = planDeckBeats(finalIR, stepMode);
  const renderedScenes = await ctx.renderService.renderBeatStills({
    finalIR,
    plans,
    renderWidth: options.width,
  });

  const built = await buildSnapshotPptxBuffer({
    ir: finalIR,
    plans,
    renderedScenes,
    includeNotes: options.includeNotes,
    compatSplitSlides: options.compatSplitSlides,
    embedSearchableText: options.embedSearchableText,
  });

  return {
    pptxBytes: built.pptxBytes,
    slideCount: built.slideCount,
    totalBeats: built.totalBeats,
    mode,
    stepMode,
    warnings: [],
  };
}

export async function exportProjectToPptx(
  ctx: AppContext,
  project: ProjectRow,
  options: PptxPostOptions = {},
  origin = "",
): Promise<PptxExportResult & { absPath: string; fileRef: ExportFileRef }> {
  const mode: PptxExportMode = options.mode ?? "native";
  const stepMode: PptxStepMode = options.stepMode ?? "progressive";

  const subPaths = ctx.workspace.getProjectSubPaths(project.slug);
  const [draftRead, finalIR, hydratedScenes] = await Promise.all([
    ctx.workspace.readDraftIR(project.slug),
    ctx.workspace.readFinalIR(project.slug),
    ctx.workspace.readHydratedScenes(project.slug),
  ]);

  if (!draftRead && !finalIR) {
    throw new PublishValidationError("draft.ir.json not found for project");
  }

  const sourceIR = draftRead?.draftIR ?? finalIR!;
  const result = await exportDraftIRToPptx(ctx, {
    ir: sourceIR,
    cachedRealScenes: hydratedScenes,
    projectSlug: project.slug,
    options: { ...options, mode, stepMode },
  });

  const safeTitle = sanitizeOutputProjectName(
    sourceIR.meta.title || project.title || project.slug,
  );
  const filename = `${safeTitle}.pptx`;
  const absPath = path.join(subPaths.outputDir, filename);
  await ctx.workspace.atomicWriteBytes(absPath, result.pptxBytes);

  const relPath = ctx.workspace.toWorkspaceRelativePath(absPath);
  const url = toEncodedMediaPath(relPath);
  const fileRef: ExportFileRef = {
    name: filename,
    relPath,
    url,
    absoluteUrl: toAbsoluteUrl(url, origin),
    mimeType: guessExportMimeType(absPath),
    sizeBytes: result.pptxBytes.byteLength,
    mtimeMs: Date.now(),
  };

  return {
    ...result,
    absPath,
    fileRef,
  };
}

export {
  buildNativePptxBuffer,
  type BuildNativePptxInput,
  type BuildNativePptxResult,
} from "./native-exporter";
export {
  buildSnapshotPptxBuffer,
  computePptxSlideDimensionsIn,
  type BuildSnapshotPptxInput,
  type BuildSnapshotPptxResult,
  type RenderedBeatImage,
  type RenderedSceneBeats,
} from "./snapshot-exporter";
export {
  buildTimingXml,
  buildTransitionXml,
  escapeXmlAttr,
  extractMatchingShapeIds,
  injectPresentationSections,
  injectSlideTransitionAndTiming,
  normalizeSlideShapeIds,
  postProcessPptxBuffer,
  type PptxPostProcessInput,
  type SlidePostProcessSpec,
} from "./ooxml-postprocess";
export {
  fitBoxRect,
  resolveNativePptxAssets,
  type Rect,
  type ResolvedPptxImage,
} from "./asset-resolver";
export {
  computeNativeSlideMetrics,
  fitPptxFontSize,
  resolvePptxFonts,
  resolvePptxPalette,
  toHex6,
} from "./theme-adapter";

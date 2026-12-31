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
import { buildSnapshotPptxBuffer } from "./snapshot-exporter";

export interface PptxExportResult {
  pptxBytes: Uint8Array;
  absPath?: string;
  fileRef?: ExportFileRef;
  slideCount: number;
  totalBeats: number;
  mode: PptxExportMode;
  stepMode: PptxStepMode;
}

export async function exportDraftIRToPptx(
  ctx: AppContext,
  input: {
    ir: DraftIR | FinalIR;
    cachedRealScenes?: Record<string, FinalScene>;
    projectSlug?: string;
    options?: PptxPostOptions;
  },
): Promise<PptxExportResult> {
  const options = input.options ?? {};
  const mode: PptxExportMode = options.mode ?? "snapshot";
  const stepMode: PptxStepMode = options.stepMode ?? "progressive";

  if (mode === "native") {
    throw new PublishValidationError(
      'PPTX mode "native" is scheduled for M3; please use mode="snapshot" for now.',
    );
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
  };
}

export async function exportProjectToPptx(
  ctx: AppContext,
  project: ProjectRow,
  options: PptxPostOptions = {},
  origin = "",
): Promise<PptxExportResult & { absPath: string; fileRef: ExportFileRef }> {
  const mode: PptxExportMode = options.mode ?? "snapshot";
  const stepMode: PptxStepMode = options.stepMode ?? "progressive";

  if (mode === "native") {
    throw new PublishValidationError(
      'PPTX mode "native" is scheduled for M3; please use mode="snapshot" for now.',
    );
  }

  const subPaths = ctx.workspace.getProjectSubPaths(project.slug);
  const [draftRead, finalIR, hydratedScenes] = await Promise.all([
    ctx.workspace.readDraftIR(project.slug),
    ctx.workspace.readFinalIR(project.slug),
    ctx.workspace.readHydratedScenes(project.slug),
  ]);

  if (!draftRead && !finalIR) {
    throw new PublishValidationError("draft.ir.json not found for project");
  }

  const result = await exportDraftIRToPptx(ctx, {
    ir: draftRead?.draftIR ?? finalIR!,
    cachedRealScenes: hydratedScenes,
    projectSlug: project.slug,
    options,
  });

  const splitSuffix = options.compatSplitSlides ? ".split" : "";
  const filename = `deck.${mode}.${stepMode}${splitSuffix}.pptx`;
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
  postProcessPptxBuffer,
  type PptxPostProcessInput,
  type SlidePostProcessSpec,
} from "./ooxml-postprocess";

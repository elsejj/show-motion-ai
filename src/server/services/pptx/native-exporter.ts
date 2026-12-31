import PptxGenJS from "pptxgenjs";
import {
  buildSlideSpeakerNotes,
  type SceneBeatPlan,
} from "../../../shared/export";
import type { PptxChartMode } from "../../../shared/ir/publish";
import type { DraftIR, FinalIR } from "../../../shared/ir/types";
import type { ResolvedPptxImage } from "./asset-resolver";
import {
  renderCardsSlide,
  renderCompareSlide,
  renderMetricsSlide,
  renderStepsSlide,
  renderTimelineSlide,
} from "./builders/cards-grid";
import { renderChartSlide } from "./builders/chart";
import { renderCodeSlide } from "./builders/code";
import { renderCoverSlide, renderStatementSlide } from "./builders/hero";
import { renderMediaSlide } from "./builders/media";
import { renderTableSlide } from "./builders/table";
import type { NativeSlideContext } from "./chrome-builder";
import {
  postProcessPptxBuffer,
  type SlidePostProcessSpec,
} from "./ooxml-postprocess";
import {
  computeNativeSlideMetrics,
  resolvePptxFonts,
  resolvePptxPalette,
} from "./theme-adapter";

export interface BuildNativePptxInput {
  ir: DraftIR | FinalIR;
  plans: SceneBeatPlan[];
  assets?: Map<string, ResolvedPptxImage>;
  brandLogo?: ResolvedPptxImage;
  chartMode?: PptxChartMode;
  includeNotes?: boolean;
}

export interface BuildNativePptxResult {
  pptxBytes: Uint8Array;
  slideCount: number;
  totalBeats: number;
}

export async function buildNativePptxBuffer(
  input: BuildNativePptxInput,
): Promise<BuildNativePptxResult> {
  const {
    ir,
    plans,
    assets = new Map(),
    brandLogo,
    chartMode = "auto",
    includeNotes = true,
  } = input;

  const pptx = new PptxGenJS();
  const metrics = computeNativeSlideMetrics(ir.meta.width, ir.meta.height);
  const palette = resolvePptxPalette(ir.meta.theme, ir.meta.brandKit);
  const fonts = resolvePptxFonts(ir.meta.language, ir.meta.brandKit?.fontPreset);

  pptx.defineLayout({
    name: "SHOW_MOTION_NATIVE",
    width: metrics.w,
    height: metrics.h,
  });
  pptx.layout = "SHOW_MOTION_NATIVE";
  pptx.title = ir.meta.title;
  pptx.author = "show-motion-ai";
  pptx.subject = "Generated from show motion script (native editable)";

  const slideSpecs: SlidePostProcessSpec[] = [];
  let totalBeats = 0;

  for (let i = 0; i < ir.scenes.length; i++) {
    const scene = ir.scenes[i]!;
    const plan = plans[i]!;
    const slide = pptx.addSlide();
    totalBeats += plan.beats.length;

    const ctx: NativeSlideContext = {
      pptx,
      slide,
      ir,
      scene,
      sceneIndex: i,
      totalScenes: ir.scenes.length,
      palette,
      fonts,
      metrics,
      assets,
      brandLogo,
      beatPlan: plan,
    };

    switch (scene.type) {
      case "cover":
        renderCoverSlide(ctx);
        break;
      case "statement":
        renderStatementSlide(ctx);
        break;
      case "steps":
        renderStepsSlide(ctx);
        break;
      case "compare":
        renderCompareSlide(ctx);
        break;
      case "code":
        renderCodeSlide(ctx);
        break;
      case "metrics":
        renderMetricsSlide(ctx);
        break;
      case "media":
        renderMediaSlide(ctx);
        break;
      case "chart":
        renderChartSlide(ctx, chartMode);
        break;
      case "table":
        renderTableSlide(ctx);
        break;
      case "cards":
        renderCardsSlide(ctx);
        break;
      case "timeline":
        renderTimelineSlide(ctx);
        break;
    }

    if (includeNotes) {
      slide.addNotes(buildSlideSpeakerNotes(scene, plan, ir.meta.voices));
    }

    // Bind Beat 1..N click animations via sm:el:<id>: prefixes
    const clickSteps: SlidePostProcessSpec["clickSteps"] = [];
    for (let b = 1; b < plan.beats.length; b++) {
      const beat = plan.beats[b]!;
      const ids = [...new Set([...beat.revealIds, ...beat.markIds])];
      if (ids.length > 0) {
        clickSteps.push({
          targetPrefixes: ids.map((id) => `sm:el:${id}:`),
        });
      }
    }

    slideSpecs.push({
      slideNumber: i + 1,
      transition: scene.transition,
      chapter: scene.chapter,
      clickSteps,
    });
  }

  const rawBytes = (await pptx.write({
    outputType: "uint8array",
  })) as Uint8Array;
  const pptxBytes = postProcessPptxBuffer({
    pptxBytes: rawBytes,
    slides: slideSpecs,
  });

  return {
    pptxBytes,
    slideCount: ir.scenes.length,
    totalBeats,
  };
}

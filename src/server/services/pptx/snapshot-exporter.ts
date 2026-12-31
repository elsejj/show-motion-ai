import PptxGenJS from "pptxgenjs";
import {
  buildSceneMarkdownBody,
  buildSlideSpeakerNotes,
  type SceneBeatPlan,
} from "../../../shared/export";
import type { DraftIR, FinalIR, TransitionType } from "../../../shared/ir/types";
import {
  postProcessPptxBuffer,
  type SlidePostProcessSpec,
} from "./ooxml-postprocess";

export interface RenderedBeatImage {
  beatIndex: number;
  pngBytes: Uint8Array;
  width: number;
  height: number;
}

export interface RenderedSceneBeats {
  sceneId: string;
  sceneIndex: number;
  beats: RenderedBeatImage[];
}

export interface BuildSnapshotPptxInput {
  ir: DraftIR | FinalIR;
  plans: SceneBeatPlan[];
  renderedScenes: RenderedSceneBeats[];
  includeNotes?: boolean;
  compatSplitSlides?: boolean;
  embedSearchableText?: boolean;
}

export interface BuildSnapshotPptxResult {
  pptxBytes: Uint8Array;
  slideCount: number;
  totalBeats: number;
}

export function computePptxSlideDimensionsIn(
  width: number,
  height: number,
): { w: number; h: number } {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  if (safeW >= safeH) {
    return {
      w: 13.333,
      h: Math.round((13.333 * (safeH / safeW)) * 1000) / 1000,
    };
  }
  return {
    w: Math.round((13.333 * (safeW / safeH)) * 1000) / 1000,
    h: 13.333,
  };
}

function toBase64PngDataUri(pngBytes: Uint8Array): string {
  return `image/png;base64,${Buffer.from(pngBytes).toString("base64")}`;
}

export async function buildSnapshotPptxBuffer(
  input: BuildSnapshotPptxInput,
): Promise<BuildSnapshotPptxResult> {
  const {
    ir,
    plans,
    renderedScenes,
    includeNotes = true,
    compatSplitSlides = false,
    embedSearchableText = false,
  } = input;

  const pptx = new PptxGenJS();
  const dims = computePptxSlideDimensionsIn(ir.meta.width, ir.meta.height);
  pptx.defineLayout({ name: "SHOW_MOTION_CUSTOM", width: dims.w, height: dims.h });
  pptx.layout = "SHOW_MOTION_CUSTOM";
  pptx.title = ir.meta.title;
  pptx.author = "show-motion-ai";
  pptx.subject = "Generated from show motion script";

  const renderedBySceneIndex = new Map<number, RenderedSceneBeats>();
  for (const r of renderedScenes) {
    renderedBySceneIndex.set(r.sceneIndex, r);
  }

  const slideSpecs: SlidePostProcessSpec[] = [];
  let slideNumber = 0;
  let totalBeats = 0;

  for (let i = 0; i < ir.scenes.length; i++) {
    const scene = ir.scenes[i]!;
    const plan = plans[i];
    const rendered = renderedBySceneIndex.get(i);
    if (!plan || !rendered || rendered.beats.length === 0) continue;

    const sortedBeats = [...rendered.beats].sort(
      (a, b) => a.beatIndex - b.beatIndex,
    );
    totalBeats += sortedBeats.length;

    if (compatSplitSlides) {
      for (let bIdx = 0; bIdx < sortedBeats.length; bIdx++) {
        const beatImg = sortedBeats[bIdx]!;
        const beatMeta = plan.beats[bIdx];
        const slide = pptx.addSlide();
        slideNumber += 1;

        if (embedSearchableText && bIdx === sortedBeats.length - 1) {
          const textBody = buildSceneMarkdownBody(scene);
          if (textBody) {
            slide.addText(textBody, {
              x: 0.1,
              y: 0.1,
              w: dims.w - 0.2,
              h: dims.h - 0.2,
              fontSize: 6,
              color: "FFFFFF",
              transparency: 100,
              valign: "top",
              objectName: "sm:searchable-text",
            });
          }
        }

        const tag = `sm:beat:${bIdx}`;
        slide.addImage({
          data: toBase64PngDataUri(beatImg.pngBytes),
          x: 0,
          y: 0,
          w: dims.w,
          h: dims.h,
          altText: tag,
          objectName: tag,
        });

        if (includeNotes) {
          if (bIdx === sortedBeats.length - 1) {
            slide.addNotes(buildSlideSpeakerNotes(scene, plan, ir.meta.voices));
          } else if (beatMeta) {
            const prefix =
              beatMeta.beatIndex === 0
                ? `【初始视图 · ${beatMeta.label}】`
                : `【点击 ${beatMeta.beatIndex} · ${beatMeta.label}】`;
            slide.addNotes(
              beatMeta.notesExcerpt
                ? `${prefix}\n${beatMeta.notesExcerpt}`
                : prefix,
            );
          }
        }

        const transition: TransitionType =
          bIdx === 0 ? scene.transition : "fade";
        slideSpecs.push({
          slideNumber,
          transition,
          chapter: scene.chapter,
          clickSteps: [],
        });
      }
    } else {
      // Default: strictly 1 scene = 1 slide, stacking Beat 0..N with on-click fade-in
      const slide = pptx.addSlide();
      slideNumber += 1;

      if (embedSearchableText) {
        const textBody = buildSceneMarkdownBody(scene);
        if (textBody) {
          slide.addText(textBody, {
            x: 0.1,
            y: 0.1,
            w: dims.w - 0.2,
            h: dims.h - 0.2,
            fontSize: 6,
            color: "FFFFFF",
            transparency: 100,
            valign: "top",
            objectName: "sm:searchable-text",
          });
        }
      }

      const clickSteps: SlidePostProcessSpec["clickSteps"] = [];
      for (let bIdx = 0; bIdx < sortedBeats.length; bIdx++) {
        const beatImg = sortedBeats[bIdx]!;
        const tag = `sm:beat:${bIdx}`;
        slide.addImage({
          data: toBase64PngDataUri(beatImg.pngBytes),
          x: 0,
          y: 0,
          w: dims.w,
          h: dims.h,
          altText: tag,
          objectName: tag,
        });
        if (bIdx > 0) {
          clickSteps.push({ targetPrefixes: [tag] });
        }
      }

      if (includeNotes) {
        slide.addNotes(buildSlideSpeakerNotes(scene, plan, ir.meta.voices));
      }

      slideSpecs.push({
        slideNumber,
        transition: scene.transition,
        chapter: scene.chapter,
        clickSteps,
      });
    }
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
    slideCount: slideNumber,
    totalBeats,
  };
}

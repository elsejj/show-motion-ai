import type PptxGenJS from "pptxgenjs";
import type { SceneBeatPlan } from "../../../shared/export";
import { buildChapterTrackState } from "../../../shared/hydration/chapters";
import type { DraftIR, DraftScene, FinalIR } from "../../../shared/ir/types";
import type { ResolvedPptxImage, Rect } from "./asset-resolver";
import {
  fitPptxFontSize,
  type NativeSlideMetrics,
  type PptxFonts,
  type PptxPalette,
} from "./theme-adapter";

export interface NativeSlideContext {
  pptx: PptxGenJS;
  slide: PptxGenJS.Slide;
  ir: DraftIR | FinalIR;
  scene: DraftScene;
  sceneIndex: number;
  totalScenes: number;
  palette: PptxPalette;
  fonts: PptxFonts;
  metrics: NativeSlideMetrics;
  assets: Map<string, ResolvedPptxImage>;
  brandLogo?: ResolvedPptxImage;
  beatPlan: SceneBeatPlan;
}

export function renderSlideChrome(
  ctx: NativeSlideContext,
  options: {
    badgeLabel?: string;
    footerTag?: string;
    hideFooter?: boolean;
    hideChapterBar?: boolean;
  } = {},
): Rect {
  const { pptx, slide, ir, sceneIndex, totalScenes, palette, fonts, metrics } = ctx;
  slide.background = { color: palette.bgCanvas };

  const contentX = metrics.padX;
  const contentW = metrics.w - metrics.padX * 2;
  let curY = metrics.padTop;

  // Chapter progress bar
  const chapterTrack = !options.hideChapterBar
    ? buildChapterTrackState(ir.scenes, sceneIndex, ir.meta.showChapterBar)
    : null;
  if (chapterTrack && chapterTrack.chapters.length > 0) {
    const count = chapterTrack.chapters.length;
    const gap = 0.08;
    const segW = (contentW - gap * (count - 1)) / count;
    chapterTrack.chapters.forEach((ch, idx) => {
      const segX = contentX + idx * (segW + gap);
      const isActive = idx === chapterTrack.activeChapterIndex;
      const isReached = idx <= chapterTrack.activeChapterIndex;
      slide.addShape(pptx.ShapeType.roundRect, {
        x: segX,
        y: curY,
        w: segW,
        h: 0.05,
        fill: {
          color: isReached ? palette.accentPrimary : palette.borderSubtle,
          transparency: isActive ? 0 : isReached ? 35 : 55,
        },
        line: { type: "none" },
        rectRadius: 0.025,
      });
      if (!metrics.isPortrait) {
        slide.addText(ch.label, {
          x: segX,
          y: curY + 0.07,
          w: segW,
          h: 0.2,
          fontFace: fonts.mono,
          fontSize: 8.5,
          bold: isActive,
          color: isActive
            ? palette.textHeading
            : isReached
              ? palette.textSecondary
              : palette.textMuted,
          margin: 0,
          fit: "shrink",
        });
      }
    });
    curY += metrics.isPortrait ? 0.16 : 0.34;
  }

  // Top bar: badge on left, logo + slide counter on right
  const badgeText = options.badgeLabel?.trim();
  const topBarH = 0.34;
  if (badgeText) {
    const badgeW = Math.min(3.4, Math.max(1.15, badgeText.length * 0.14 + 0.42));
    slide.addShape(pptx.ShapeType.roundRect, {
      x: contentX,
      y: curY,
      w: badgeW,
      h: 0.28,
      fill: { color: palette.bgElevated },
      line: { color: palette.borderStrong, pt: 0.75 },
      rectRadius: 0.06,
    });
    slide.addText(badgeText.toUpperCase(), {
      x: contentX + 0.08,
      y: curY,
      w: badgeW - 0.16,
      h: 0.28,
      fontFace: fonts.mono,
      fontSize: 8.5,
      bold: true,
      color: palette.accentPrimaryLight,
      align: "center",
      valign: "middle",
      margin: 0,
      fit: "shrink",
    });
  }

  const counterStr = `${String(sceneIndex + 1).padStart(2, "0")} / ${String(totalScenes).padStart(2, "0")}`;
  slide.addText(counterStr, {
    x: contentX + contentW - 1.2,
    y: curY,
    w: 1.2,
    h: 0.28,
    fontFace: fonts.mono,
    fontSize: 9.5,
    color: palette.textSecondary,
    align: "right",
    valign: "middle",
    margin: 0,
  });

  if (ctx.brandLogo && !(options.hideChapterBar && ir.meta.brandKit?.hideLogoOnCover)) {
    const logoH = 0.26;
    const logoW = Math.min(1.1, logoH * (ctx.brandLogo.width / Math.max(1, ctx.brandLogo.height)));
    slide.addImage({
      data: ctx.brandLogo.dataUri,
      x: contentX + contentW - 1.25 - logoW,
      y: curY + 0.01,
      w: logoW,
      h: logoH,
    });
  }

  curY += topBarH + 0.12;

  // Footer
  const footerReserve = options.hideFooter ? 0 : 0.36;
  if (!options.hideFooter) {
    const footerY = metrics.h - metrics.padBottom - 0.24;
    slide.addShape(pptx.ShapeType.line, {
      x: contentX,
      y: footerY - 0.06,
      w: contentW,
      h: 0,
      line: { color: palette.borderSubtle, pt: 0.75 },
    });
    slide.addText(ir.meta.title.toUpperCase(), {
      x: contentX,
      y: footerY,
      w: contentW * 0.65,
      h: 0.22,
      fontFace: fonts.mono,
      fontSize: 8,
      color: palette.textMuted,
      valign: "middle",
      margin: 0,
      fit: "shrink",
    });
    if (options.footerTag) {
      slide.addText(options.footerTag, {
        x: contentX + contentW * 0.65,
        y: footerY,
        w: contentW * 0.35,
        h: 0.22,
        fontFace: fonts.mono,
        fontSize: 8,
        color: palette.textMuted,
        align: "right",
        valign: "middle",
        margin: 0,
        fit: "shrink",
      });
    }
  }

  return {
    x: contentX,
    y: curY,
    w: contentW,
    h: Math.max(1.5, metrics.h - metrics.padBottom - footerReserve - curY),
  };
}

export function renderSlideHeader(
  ctx: NativeSlideContext,
  area: Rect,
  options: {
    title: string;
    subtitle?: string;
    eyebrow?: string;
    rightPill?: { label: string; value?: string };
  },
): Rect {
  const { pptx, slide, palette, fonts, metrics } = ctx;
  let y = area.y;

  if (options.eyebrow) {
    slide.addText(options.eyebrow.toUpperCase(), {
      x: area.x,
      y,
      w: area.w,
      h: 0.22,
      fontFace: fonts.mono,
      fontSize: 9,
      bold: true,
      color: palette.accentPrimary,
      margin: 0,
    });
    y += 0.24;
  }

  const rightW = options.rightPill && !metrics.isPortrait ? 2.3 : 0;
  const titleW = area.w - (rightW > 0 ? rightW + 0.2 : 0);
  const titleFontPt = fitPptxFontSize(
    options.title,
    metrics.isPortrait ? 26 : 30,
    22,
    18,
  );
  const titleH = metrics.isPortrait ? 0.62 : 0.52;

  slide.addText(options.title, {
    x: area.x,
    y,
    w: titleW,
    h: titleH,
    fontFace: fonts.display,
    fontSize: titleFontPt,
    bold: true,
    color: palette.textHeading,
    valign: "top",
    margin: 0,
    fit: "shrink",
  });

  if (options.rightPill && rightW > 0) {
    const pillX = area.x + area.w - rightW;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: pillX,
      y: y + 0.04,
      w: rightW,
      h: options.rightPill.value ? 0.56 : 0.34,
      fill: { color: palette.bgSurface },
      line: { color: palette.borderSubtle, pt: 0.75 },
      rectRadius: 0.08,
    });
    if (options.rightPill.value) {
      slide.addText(
        [
          {
            text: `${options.rightPill.label}\n`,
            options: { fontFace: fonts.mono, fontSize: 8, color: palette.textMuted },
          },
          {
            text: options.rightPill.value,
            options: {
              fontFace: fonts.mono,
              fontSize: 12,
              bold: true,
              color: palette.accentPrimaryLight,
            },
          },
        ],
        {
          x: pillX + 0.12,
          y: y + 0.06,
          w: rightW - 0.24,
          h: 0.52,
          align: "right",
          valign: "middle",
          margin: 0,
        },
      );
    } else {
      slide.addText(options.rightPill.label, {
        x: pillX + 0.1,
        y: y + 0.04,
        w: rightW - 0.2,
        h: 0.34,
        fontFace: fonts.mono,
        fontSize: 9.5,
        color: palette.textSecondary,
        align: "center",
        valign: "middle",
        margin: 0,
        fit: "shrink",
      });
    }
  }

  y += titleH;

  if (options.subtitle) {
    const subPt = fitPptxFontSize(options.subtitle, 14, 44, 11);
    const subH = metrics.isPortrait ? 0.44 : 0.34;
    slide.addText(options.subtitle, {
      x: area.x,
      y,
      w: titleW,
      h: subH,
      fontFace: fonts.body,
      fontSize: subPt,
      color: palette.textSecondary,
      valign: "top",
      margin: 0,
      fit: "shrink",
    });
    y += subH;
  }

  y += 0.18;
  return {
    x: area.x,
    y,
    w: area.w,
    h: Math.max(1.0, area.y + area.h - y),
  };
}

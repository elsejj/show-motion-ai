import type { CoverContent, StatementContent } from "../../../../shared/ir/types";
import { fitBoxRect } from "../asset-resolver";
import { renderSlideChrome, type NativeSlideContext } from "../chrome-builder";
import {
  buildHighlightedTextRuns,
  fitPptxFontSize,
  makeElName,
} from "../theme-adapter";

export function renderCoverSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, metrics, scene, assets } = ctx;
  const content = scene.content as CoverContent;

  const area = renderSlideChrome(ctx, {
    badgeLabel: content.badge ?? "KEYNOTE",
    hideFooter: true,
    hideChapterBar: true,
  });

  const coverAsset = content.assetId
    ? assets.get(`${scene.id}:${content.assetId}`)
    : undefined;
  const useSplitMedia = Boolean(
    coverAsset && !metrics.isPortrait && content.heroLayout !== "bg-scrim",
  );

  // Subtle decorative left accent bar
  slide.addShape(pptx.ShapeType.rect, {
    x: area.x,
    y: area.y + (metrics.isPortrait ? 1.8 : 0.85),
    w: 0.08,
    h: metrics.isPortrait ? 3.1 : 2.35,
    fill: { color: palette.accentPrimary },
    line: { type: "none" },
  });

  const textX = area.x + 0.3;
  const textW = useSplitMedia ? area.w * 0.56 - 0.3 : area.w - 0.5;
  let y = area.y + (metrics.isPortrait ? 1.9 : 0.9);

  if (content.eyebrow) {
    slide.addText(content.eyebrow.toUpperCase(), {
      x: textX,
      y,
      w: textW,
      h: 0.28,
      fontFace: fonts.mono,
      fontSize: 10.5,
      bold: true,
      color: palette.accentPrimaryLight,
      margin: 0,
    });
    y += 0.36;
  }

  const titlePt = fitPptxFontSize(
    content.title,
    metrics.isPortrait ? 40 : 46,
    18,
    24,
  );
  slide.addText(content.title, {
    x: textX,
    y,
    w: textW,
    h: metrics.isPortrait ? 1.35 : 0.95,
    fontFace: fonts.display,
    fontSize: titlePt,
    bold: true,
    color: palette.textHeading,
    valign: "top",
    margin: 0,
    fit: "shrink",
  });
  y += metrics.isPortrait ? 1.35 : 0.95;

  if (content.titleAccent) {
    const accentPt = fitPptxFontSize(
      content.titleAccent,
      metrics.isPortrait ? 34 : 38,
      18,
      20,
    );
    slide.addText(content.titleAccent, {
      x: textX,
      y,
      w: textW,
      h: metrics.isPortrait ? 1.0 : 0.8,
      fontFace: fonts.display,
      fontSize: accentPt,
      bold: true,
      color: palette.accentPrimary,
      valign: "top",
      margin: 0,
      fit: "shrink",
    });
    y += metrics.isPortrait ? 1.05 : 0.82;
  }

  if (content.subtitle) {
    slide.addText(content.subtitle, {
      x: textX,
      y,
      w: textW,
      h: metrics.isPortrait ? 0.9 : 0.72,
      fontFace: fonts.body,
      fontSize: fitPptxFontSize(content.subtitle, 17, 34, 13),
      color: palette.textSecondary,
      valign: "top",
      margin: 0,
      fit: "shrink",
    });
    y += metrics.isPortrait ? 0.98 : 0.84;
  }

  // Highlights row
  const highlights = content.highlights ?? [];
  if (highlights.length > 0) {
    const gap = 0.22;
    const cardW = Math.min(2.7, (textW - gap * (highlights.length - 1)) / highlights.length);
    const cardH = 0.88;
    const hlY = Math.max(y + 0.1, area.y + area.h - 2.0);
    highlights.slice(0, 2).forEach((hl, idx) => {
      const cx = textX + idx * (cardW + gap);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx,
        y: hlY,
        w: cardW,
        h: cardH,
        fill: { color: palette.bgSurface },
        line: { color: palette.borderSubtle, pt: 0.75 },
        rectRadius: 0.08,
      });
      slide.addText(
        [
          {
            text: `${hl.label.toUpperCase()}\n`,
            options: { fontFace: fonts.mono, fontSize: 9, color: palette.textMuted },
          },
          {
            text: hl.value,
            options: {
              fontFace: fonts.display,
              fontSize: 18,
              bold: true,
              color: palette.accentPrimaryLight,
            },
          },
        ],
        {
          x: cx + 0.18,
          y: hlY + 0.12,
          w: cardW - 0.36,
          h: cardH - 0.24,
          valign: "middle",
          margin: 0,
        },
      );
    });
  }

  // Split-media visual frame
  if (useSplitMedia && coverAsset) {
    const box = {
      x: area.x + area.w * 0.58,
      y: area.y + 0.65,
      w: area.w * 0.42,
      h: Math.min(4.5, area.h - 1.6),
    };
    slide.addShape(pptx.ShapeType.roundRect, {
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      fill: { color: palette.bgSurface },
      line: { color: palette.borderSubtle, pt: 1 },
      rectRadius: 0.12,
    });
    const rect = fitBoxRect(coverAsset.width, coverAsset.height, {
      x: box.x + 0.12,
      y: box.y + 0.12,
      w: box.w - 0.24,
      h: box.h - 0.24,
    });
    slide.addImage({
      data: coverAsset.dataUri,
      ...rect,
    });
  }

  // Metadata footer strip
  const metaItems = [
    content.author ? { label: "SPEAKER", value: content.author } : null,
    content.event ? { label: "EVENT", value: content.event } : null,
    content.date ? { label: "DATE", value: content.date } : null,
  ].filter(Boolean) as Array<{ label: string; value: string }>;

  if (metaItems.length > 0) {
    const metaY = area.y + area.h - 0.85;
    slide.addShape(pptx.ShapeType.line, {
      x: area.x,
      y: metaY - 0.12,
      w: area.w,
      h: 0,
      line: { color: palette.borderSubtle, pt: 0.75 },
    });
    const colW = area.w / metaItems.length;
    metaItems.forEach((item, idx) => {
      slide.addText(
        [
          {
            text: `${item.label}\n`,
            options: { fontFace: fonts.mono, fontSize: 8.5, color: palette.textMuted },
          },
          {
            text: item.value,
            options: {
              fontFace: fonts.body,
              fontSize: 12,
              bold: idx === 0,
              color: palette.textPrimary,
            },
          },
        ],
        {
          x: area.x + idx * colW,
          y: metaY,
          w: colW - 0.15,
          h: 0.6,
          valign: "top",
          margin: 0,
        },
      );
    });
  }
}

export function renderStatementSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, metrics, scene } = ctx;
  const content = scene.content as StatementContent;

  const area = renderSlideChrome(ctx, {
    badgeLabel: content.sectionLabel ?? "STATEMENT",
    hideFooter: content.variant === "section-divider",
  });

  const isDivider = content.variant === "section-divider";
  const cardPadX = metrics.isPortrait ? 0.45 : 0.9;
  const cardH = Math.min(isDivider ? 3.2 : 4.2, area.h - 0.6);
  const cardY = area.y + (area.h - cardH) / 2;

  const stmtId = content.statement.id;
  slide.addShape(pptx.ShapeType.roundRect, {
    x: area.x + (metrics.isPortrait ? 0 : 0.4),
    y: cardY,
    w: area.w - (metrics.isPortrait ? 0 : 0.8),
    h: cardH,
    fill: { color: isDivider ? palette.bgCanvas : palette.bgSurface },
    line: isDivider
      ? { color: palette.accentPrimary, pt: 1.5 }
      : { color: palette.borderSubtle, pt: 1 },
    rectRadius: 0.14,
    objectName: makeElName(stmtId, "card"),
  });

  // Top accent bar inside statement card
  slide.addShape(pptx.ShapeType.rect, {
    x: area.x + (metrics.isPortrait ? 0.35 : 0.9),
    y: cardY + 0.02,
    w: 1.8,
    h: 0.07,
    fill: { color: palette.accentPrimary },
    line: { type: "none" },
    objectName: makeElName(stmtId, "accent"),
  });

  const innerX = area.x + (metrics.isPortrait ? 0.3 : 0.4 + cardPadX);
  const innerW = area.w - (metrics.isPortrait ? 0.6 : 0.8 + cardPadX * 2);
  let y = cardY + 0.55;

  if (content.eyebrow) {
    slide.addText(content.eyebrow.toUpperCase(), {
      x: innerX,
      y,
      w: innerW,
      h: 0.3,
      fontFace: fonts.mono,
      fontSize: 10.5,
      bold: true,
      color: palette.accentPrimary,
      align: "center",
      margin: 0,
      objectName: makeElName(stmtId, "eyebrow"),
    });
    y += 0.42;
  }

  const stmtPt = fitPptxFontSize(
    content.statement.text,
    metrics.isPortrait ? 30 : 34,
    30,
    20,
  );
  const runs = buildHighlightedTextRuns({
    text: content.statement.text,
    baseColor: palette.textHeading,
    accentText: content.statement.accentText,
    accentColor: palette.accentPrimaryLight,
    emphasisTarget: content.statement.emphasis?.targetText,
    emphasisColor: palette.strokeEmphasis,
    emphasisHighlight: palette.highlightFill,
    emphasisMark: content.statement.emphasis?.mark,
    bold: true,
  });

  slide.addText(
    runs.map((r) => ({
      text: r.text,
      options: { ...r.options, fontFace: fonts.display, fontSize: stmtPt },
    })),
    {
      x: innerX,
      y,
      w: innerW,
      h: content.detail ? cardH * 0.48 : cardH * 0.62,
      align: "center",
      valign: "middle",
      margin: 0,
      fit: "shrink",
      objectName: makeElName(stmtId, "text"),
    },
  );
  y += (content.detail ? cardH * 0.48 : cardH * 0.62) + 0.14;

  if (content.detail) {
    slide.addText(content.detail, {
      x: innerX + 0.3,
      y,
      w: innerW - 0.6,
      h: 0.78,
      fontFace: fonts.body,
      fontSize: fitPptxFontSize(content.detail, 14, 48, 11),
      color: palette.textSecondary,
      align: "center",
      valign: "top",
      margin: 0,
      fit: "shrink",
      objectName: makeElName(stmtId, "detail"),
    });
  }

  if (content.attribution) {
    slide.addText(`— ${content.attribution}`, {
      x: innerX,
      y: cardY + cardH - 0.5,
      w: innerW,
      h: 0.3,
      fontFace: fonts.mono,
      fontSize: 10.5,
      color: palette.textMuted,
      align: "center",
      margin: 0,
      objectName: makeElName(stmtId, "attr"),
    });
  }
}

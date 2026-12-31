import type { MediaContent, MediaPoint } from "../../../../shared/ir/types";
import { fitBoxRect, type Rect } from "../asset-resolver";
import {
  renderSlideChrome,
  renderSlideHeader,
  type NativeSlideContext,
} from "../chrome-builder";
import { fitPptxFontSize, makeElName } from "../theme-adapter";

function drawAssetFrame(
  ctx: NativeSlideContext,
  box: Rect,
  assetId: string | undefined,
  caption?: string,
  captionTag?: string,
): void {
  const { pptx, slide, palette, fonts, scene, assets } = ctx;
  const img = assetId ? assets.get(`${scene.id}:${assetId}`) : undefined;
  const req = assetId
    ? scene.assets?.find((a) => a.id === assetId)
    : undefined;
  const captionH = caption ? 0.34 : 0;

  slide.addShape(pptx.ShapeType.roundRect, {
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    fill: { color: palette.bgSurface },
    line: { color: palette.borderSubtle, pt: 1 },
    rectRadius: 0.1,
  });

  const inner: Rect = {
    x: box.x + 0.12,
    y: box.y + 0.12,
    w: box.w - 0.24,
    h: Math.max(0.5, box.h - 0.24 - captionH),
  };

  if (img) {
    const fitted = fitBoxRect(img.width, img.height, inner, req?.fit ?? "contain");
    slide.addImage({
      data: img.dataUri,
      ...fitted,
    });
  } else {
    const placeholderText =
      req?.fallbackText ||
      (req?.kind === "mermaid"
        ? `Mermaid Diagram\n${req.prompt.split("\n")[0] ?? ""}`
        : req?.kind === "local-upload"
          ? "Local Image Placeholder"
          : "Visual Asset");
    slide.addText(placeholderText, {
      x: inner.x + 0.2,
      y: inner.y + 0.2,
      w: inner.w - 0.4,
      h: inner.h - 0.4,
      fontFace: fonts.mono,
      fontSize: 12,
      color: palette.textMuted,
      align: "center",
      valign: "middle",
      margin: 0,
      fit: "shrink",
    });
  }

  if (caption) {
    const label = captionTag ? `[${captionTag}] ${caption}` : caption;
    slide.addText(label, {
      x: box.x + 0.16,
      y: box.y + box.h - captionH - 0.04,
      w: box.w - 0.32,
      h: captionH,
      fontFace: fonts.body,
      fontSize: 9.5,
      color: palette.textSecondary,
      align: "center",
      valign: "middle",
      margin: 0,
      fit: "shrink",
    });
  }
}

function drawPointsList(
  ctx: NativeSlideContext,
  area: Rect,
  points: MediaPoint[],
  horizontal = false,
): void {
  const { pptx, slide, palette, fonts } = ctx;
  if (points.length === 0) return;

  if (horizontal) {
    const n = points.length;
    const gap = 0.18;
    const w = (area.w - gap * (n - 1)) / n;
    points.forEach((pt, idx) => {
      const px = area.x + idx * (w + gap);
      const badge = pt.badge || String.fromCharCode(65 + idx);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: px,
        y: area.y,
        w,
        h: area.h,
        fill: { color: palette.bgSurface },
        line: { color: palette.borderSubtle, pt: 0.75 },
        rectRadius: 0.08,
        objectName: makeElName(pt.id, "card"),
      });
      slide.addText(
        [
          {
            text: `${badge}${pt.title ? ` · ${pt.title}` : ""}`,
            options: {
              fontFace: fonts.display,
              fontSize: 11.5,
              bold: true,
              color: palette.accentPrimaryLight,
            },
          },
          {
            text: `\n${pt.text}`,
            options: {
              fontFace: fonts.body,
              fontSize: 10.5,
              color: palette.textSecondary,
            },
          },
        ],
        {
          x: px + 0.14,
          y: area.y + 0.06,
          w: w - 0.28,
          h: area.h - 0.12,
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(pt.id, "text"),
        },
      );
    });
  } else {
    const n = points.length;
    const gap = 0.14;
    const rowH = Math.min(1.05, (area.h - gap * (n - 1)) / n);
    points.forEach((pt, idx) => {
      const py = area.y + idx * (rowH + gap);
      const badge = pt.badge || String.fromCharCode(65 + idx);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: area.x,
        y: py,
        w: area.w,
        h: rowH,
        fill: { color: palette.bgSurface },
        line: { color: palette.borderSubtle, pt: 0.75 },
        rectRadius: 0.08,
        objectName: makeElName(pt.id, "card"),
      });
      slide.addShape(pptx.ShapeType.roundRect, {
        x: area.x + 0.16,
        y: py + (rowH - 0.36) / 2,
        w: 0.38,
        h: 0.36,
        fill: { color: palette.bgElevated },
        line: { color: palette.borderStrong, pt: 0.75 },
        rectRadius: 0.06,
        objectName: makeElName(pt.id, "badge_bg"),
      });
      slide.addText(badge, {
        x: area.x + 0.16,
        y: py + (rowH - 0.36) / 2,
        w: 0.38,
        h: 0.36,
        fontFace: fonts.mono,
        fontSize: 10.5,
        bold: true,
        color: palette.accentPrimaryLight,
        align: "center",
        valign: "middle",
        margin: 0,
        objectName: makeElName(pt.id, "badge"),
      });
      slide.addText(
        [
          ...(pt.title
            ? [
                {
                  text: `${pt.title}${pt.regionZoom ? " [特写]" : ""}\n`,
                  options: {
                    fontFace: fonts.display,
                    fontSize: fitPptxFontSize(pt.title, 13, 18, 10.5),
                    bold: true,
                    color: palette.textHeading,
                  },
                },
              ]
            : []),
          {
            text: pt.text,
            options: {
              fontFace: fonts.body,
              fontSize: fitPptxFontSize(pt.text, 11.5, 26, 9.5),
              color: palette.textSecondary,
            },
          },
        ],
        {
          x: area.x + 0.68,
          y: py + 0.06,
          w: area.w - 0.84,
          h: rowH - 0.12,
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(pt.id, "text"),
        },
      );
    });
  }
}

export function renderMediaSlide(ctx: NativeSlideContext): void {
  const { metrics, scene } = ctx;
  const content = scene.content as MediaContent;

  const fullTitle = content.titleAccent
    ? `${content.title} ${content.titleAccent}`
    : content.title;

  const area = renderSlideChrome(ctx, { badgeLabel: content.badge ?? "MEDIA" });
  const body = renderSlideHeader(ctx, area, {
    title: fullTitle,
    subtitle: content.subtitle,
  });

  const points = content.points ?? [];

  if (content.layout === "dual-media") {
    const ptsReserve = points.length > 0 ? 1.05 : 0;
    const imgH = body.h - ptsReserve - (ptsReserve > 0 ? 0.18 : 0);
    const gap = 0.28;
    const halfW = metrics.isPortrait ? body.w : (body.w - gap) / 2;
    const halfH = metrics.isPortrait ? (imgH - gap) / 2 : imgH;

    drawAssetFrame(
      ctx,
      { x: body.x, y: body.y, w: halfW, h: halfH },
      content.assetId,
      content.caption,
      content.captionTag,
    );
    drawAssetFrame(
      ctx,
      {
        x: metrics.isPortrait ? body.x : body.x + halfW + gap,
        y: metrics.isPortrait ? body.y + halfH + gap : body.y,
        w: halfW,
        h: halfH,
      },
      content.secondaryAssetId,
      content.secondaryCaption,
      content.secondaryCaptionTag,
    );

    if (points.length > 0) {
      drawPointsList(
        ctx,
        { x: body.x, y: body.y + imgH + 0.18, w: body.w, h: ptsReserve },
        points,
        !metrics.isPortrait,
      );
    }
    return;
  }

  if (content.layout === "hero-media" || points.length === 0) {
    const ptsReserve = points.length > 0 ? 1.1 : 0;
    const imgH = body.h - ptsReserve - (ptsReserve > 0 ? 0.18 : 0);
    drawAssetFrame(
      ctx,
      { x: body.x, y: body.y, w: body.w, h: imgH },
      content.assetId,
      content.caption,
      content.captionTag,
    );
    if (points.length > 0) {
      drawPointsList(
        ctx,
        { x: body.x, y: body.y + imgH + 0.18, w: body.w, h: ptsReserve },
        points,
        !metrics.isPortrait && points.length <= 4,
      );
    }
    return;
  }

  if (metrics.isPortrait) {
    const imgH = body.h * 0.52;
    drawAssetFrame(
      ctx,
      { x: body.x, y: body.y, w: body.w, h: imgH },
      content.assetId,
      content.caption,
      content.captionTag,
    );
    drawPointsList(
      ctx,
      {
        x: body.x,
        y: body.y + imgH + 0.2,
        w: body.w,
        h: body.h - imgH - 0.2,
      },
      points,
      false,
    );
    return;
  }

  const gap = 0.3;
  const textW = body.w * 0.4;
  const mediaW = body.w - textW - gap;
  const textOnLeft = content.layout === "split-left-text";

  const textBox: Rect = {
    x: textOnLeft ? body.x : body.x + mediaW + gap,
    y: body.y,
    w: textW,
    h: body.h,
  };
  const mediaBox: Rect = {
    x: textOnLeft ? body.x + textW + gap : body.x,
    y: body.y,
    w: mediaW,
    h: body.h,
  };

  drawAssetFrame(ctx, mediaBox, content.assetId, content.caption, content.captionTag);
  drawPointsList(ctx, textBox, points, false);
}

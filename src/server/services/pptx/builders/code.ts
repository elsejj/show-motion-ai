import { highlightCodeLines } from "../../../../remotion/shiki-highlighter";
import type { CodeContent } from "../../../../shared/ir/types";
import {
  renderSlideChrome,
  renderSlideHeader,
  type NativeSlideContext,
} from "../chrome-builder";
import {
  fitPptxFontSize,
  makeElName,
  toHex6,
} from "../theme-adapter";

export function renderCodeSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, metrics, scene } = ctx;
  const content = scene.content as CodeContent;

  const area = renderSlideChrome(ctx, { badgeLabel: content.badge ?? "CODE" });
  const body = renderSlideHeader(ctx, area, {
    title: content.title,
    subtitle: content.subtitle,
  });

  const codePoints = content.points ?? [];
  const hasCallouts = content.highlights.length > 0 || codePoints.length > 0;
  const footerReserve = content.footerNote ? 0.56 : 0;
  const mainH = body.h - footerReserve;

  const codeRect = !metrics.isPortrait && hasCallouts
    ? { x: body.x, y: body.y, w: body.w * 0.62, h: mainH }
    : metrics.isPortrait && hasCallouts
      ? { x: body.x, y: body.y, w: body.w, h: mainH * 0.58 }
      : { x: body.x, y: body.y, w: body.w, h: mainH };

  const sideRect = !metrics.isPortrait && hasCallouts
    ? {
        x: body.x + codeRect.w + 0.28,
        y: body.y,
        w: body.w - codeRect.w - 0.28,
        h: mainH,
      }
    : metrics.isPortrait && hasCallouts
      ? {
          x: body.x,
          y: body.y + codeRect.h + 0.22,
          w: body.w,
          h: mainH - codeRect.h - 0.22,
        }
      : null;

  // Code window container
  slide.addShape(pptx.ShapeType.roundRect, {
    x: codeRect.x,
    y: codeRect.y,
    w: codeRect.w,
    h: codeRect.h,
    fill: { color: palette.bgCode },
    line: { color: palette.borderSubtle, pt: 1 },
    rectRadius: 0.1,
  });

  // Top chrome bar of code window
  const titleBarH = 0.36;
  slide.addShape(pptx.ShapeType.roundRect, {
    x: codeRect.x,
    y: codeRect.y,
    w: codeRect.w,
    h: titleBarH,
    fill: { color: palette.bgElevated },
    line: { color: palette.borderSubtle, pt: 0.5 },
    rectRadius: 0.08,
  });

  // Traffic light dots
  ["FF5F56", "FFBD2E", "27C93F"].forEach((dotHex, i) => {
    slide.addShape(pptx.ShapeType.ellipse, {
      x: codeRect.x + 0.16 + i * 0.18,
      y: codeRect.y + 0.13,
      w: 0.1,
      h: 0.1,
      fill: { color: dotHex },
      line: { type: "none" },
    });
  });

  const fileLabel = content.filename || content.language;
  slide.addText(fileLabel, {
    x: codeRect.x + 0.78,
    y: codeRect.y,
    w: codeRect.w - 1.7,
    h: titleBarH,
    fontFace: fonts.mono,
    fontSize: 9.5,
    color: palette.textSecondary,
    valign: "middle",
    margin: 0,
  });
  slide.addText(content.language.toUpperCase(), {
    x: codeRect.x + codeRect.w - 1.1,
    y: codeRect.y,
    w: 0.94,
    h: titleBarH,
    fontFace: fonts.mono,
    fontSize: 8.5,
    color: palette.textMuted,
    align: "right",
    valign: "middle",
    margin: 0,
  });

  // Highlighted line set for subtle line-number emphasis
  const highlightedLines = new Set<number>();
  for (const hl of content.highlights) {
    for (let ln = hl.lines[0]; ln <= hl.lines[1]; ln++) {
      highlightedLines.add(ln);
    }
  }

  // Shiki syntax highlighting directly to editable PPTX rich-text runs!
  const shiki = highlightCodeLines(
    content.code,
    content.language,
    palette.codeTheme,
  );
  const lineCount = Math.max(1, shiki.lines.length);
  const maxChars = shiki.lines.reduce(
    (max, toks) => Math.max(max, toks.reduce((s, t) => s + t.content.length, 0)),
    0,
  );
  const codePt =
    lineCount > 13 || maxChars > 56
      ? 9.5
      : lineCount > 10 || maxChars > 46
        ? 10.5
        : 11.5;
  const fallbackFg = toHex6(shiki.fg, palette.textPrimary);

  const runs: Array<{
    text: string;
    options: { fontFace: string; fontSize: number; color: string; bold?: boolean };
  }> = [];

  shiki.lines.forEach((lineTokens, lineIdx) => {
    const lineNo = lineIdx + 1;
    const isHl = highlightedLines.has(lineNo);
    const prefix = `${String(lineNo).padStart(2, " ")} │ `;
    runs.push({
      text: prefix,
      options: {
        fontFace: fonts.mono,
        fontSize: codePt,
        color: isHl ? palette.accentPrimary : palette.textMuted,
        bold: isHl,
      },
    });
    for (const tok of lineTokens) {
      runs.push({
        text: tok.content,
        options: {
          fontFace: fonts.mono,
          fontSize: codePt,
          color: toHex6(tok.color, fallbackFg),
        },
      });
    }
    if (lineIdx < shiki.lines.length - 1) {
      runs.push({
        text: "\n",
        options: {
          fontFace: fonts.mono,
          fontSize: codePt,
          color: fallbackFg,
        },
      });
    }
  });

  slide.addText(runs, {
    x: codeRect.x + 0.16,
    y: codeRect.y + titleBarH + 0.12,
    w: codeRect.w - 0.32,
    h: codeRect.h - titleBarH - 0.24,
    valign: "top",
    margin: 0,
    lineSpacingMultiple: 1.25,
    fit: "shrink",
  });

  // Side callouts: highlights + points
  if (sideRect) {
    const items: Array<{
      id: string;
      badge: string;
      title: string;
      desc?: string;
      metric?: string;
    }> = [];

    for (const hl of content.highlights) {
      items.push({
        id: hl.id,
        badge: `L${hl.lines[0]}-${hl.lines[1]}`,
        title: hl.label || hl.tag || "重点代码段",
        desc: hl.description,
        metric: hl.metric,
      });
    }
    codePoints.forEach((pt, idx) => {
      items.push({
        id: pt.id,
        badge: pt.badge || String.fromCharCode(65 + idx),
        title: pt.title || "关键要点",
        desc: pt.text,
      });
    });

    const n = Math.min(5, items.length);
    const gap = 0.14;
    const itemH = Math.min(1.25, (sideRect.h - gap * Math.max(0, n - 1)) / Math.max(1, n));

    items.slice(0, n).forEach((item, idx) => {
      const iy = sideRect.y + idx * (itemH + gap);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: sideRect.x,
        y: iy,
        w: sideRect.w,
        h: itemH,
        fill: { color: palette.bgSurface },
        line: { color: palette.borderStrong, pt: 0.9 },
        rectRadius: 0.08,
        objectName: makeElName(item.id, "card"),
      });

      slide.addText(
        [
          {
            text: `${item.badge}`,
            options: {
              fontFace: fonts.mono,
              fontSize: 9,
              bold: true,
              color: palette.accentPrimary,
            },
          },
          ...(item.metric
            ? [
                {
                  text: `  ·  ${item.metric}`,
                  options: {
                    fontFace: fonts.mono,
                    fontSize: 9,
                    bold: true,
                    color: palette.accentPositive,
                  },
                },
              ]
            : []),
          {
            text: `\n${item.title}`,
            options: {
              fontFace: fonts.display,
              fontSize: fitPptxFontSize(item.title, 13.5, 20, 10.5),
              bold: true,
              color: palette.textHeading,
            },
          },
          ...(item.desc
            ? [
                {
                  text: `\n${item.desc}`,
                  options: {
                    fontFace: fonts.body,
                    fontSize: 10.5,
                    color: palette.textSecondary,
                  },
                },
              ]
            : []),
        ],
        {
          x: sideRect.x + 0.16,
          y: iy + 0.08,
          w: sideRect.w - 0.32,
          h: itemH - 0.16,
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(item.id, "text"),
        },
      );
    });
  }

  if (content.footerNote) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: body.x,
      y: body.y + body.h - 0.44,
      w: body.w,
      h: 0.4,
      fill: { color: palette.bgElevated },
      line: { color: palette.borderSubtle, pt: 0.75 },
      rectRadius: 0.06,
    });
    slide.addText(
      [
        {
          text: `${content.footerNote.label}  `,
          options: { fontFace: fonts.mono, fontSize: 9.5, color: palette.textMuted },
        },
        {
          text: content.footerNote.value,
          options: {
            fontFace: fonts.mono,
            fontSize: 10.5,
            bold: true,
            color: palette.accentPrimaryLight,
          },
        },
      ],
      {
        x: body.x + 0.18,
        y: body.y + body.h - 0.44,
        w: body.w - 0.36,
        h: 0.4,
        valign: "middle",
        margin: 0,
      },
    );
  }
}

import type {
  CardsContent,
  CompareContent,
  MetricsContent,
  StepsContent,
  TimelineContent,
} from "../../../../shared/ir/types";
import {
  renderSlideChrome,
  renderSlideHeader,
  type NativeSlideContext,
} from "../chrome-builder";
import {
  buildHighlightedTextRuns,
  fitPptxFontSize,
  makeElName,
  resolveToneColor,
} from "../theme-adapter";

export function renderStepsSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, metrics, scene } = ctx;
  const content = scene.content as StepsContent;

  const area = renderSlideChrome(ctx, { badgeLabel: content.badge ?? "STEPS" });
  const body = renderSlideHeader(ctx, area, {
    title: content.title,
    subtitle: content.subtitle,
    rightPill: content.summary,
  });

  const steps = content.steps;
  if (steps.length === 0) return;

  const useHorizontal =
    !metrics.isPortrait &&
    (content.layout === "horizontal" ||
      (content.layout !== "vertical" && steps.length <= 4));

  if (useHorizontal) {
    const n = steps.length;
    const gap = 0.28;
    const cardW = (body.w - gap * (n - 1)) / n;
    const cardH = Math.min(3.8, body.h - 0.2);
    const cardY = body.y + (body.h - cardH) / 2;

    steps.forEach((step, idx) => {
      const cx = body.x + idx * (cardW + gap);
      const isHl = Boolean(step.highlighted);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx,
        y: cardY,
        w: cardW,
        h: cardH,
        fill: { color: isHl ? palette.bgElevated : palette.bgSurface },
        line: {
          color: isHl ? palette.accentPrimary : palette.borderSubtle,
          pt: isHl ? 1.5 : 0.85,
        },
        rectRadius: 0.1,
        objectName: makeElName(step.id, "card"),
      });

      // Top accent line
      slide.addShape(pptx.ShapeType.rect, {
        x: cx + 0.2,
        y: cardY + 0.02,
        w: cardW - 0.4,
        h: 0.06,
        fill: { color: isHl ? palette.accentPrimary : palette.borderStrong },
        line: { type: "none" },
        objectName: makeElName(step.id, "bar"),
      });

      // Step number badge
      const labelText = step.label || String(idx + 1).padStart(2, "0");
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx + 0.2,
        y: cardY + 0.26,
        w: 0.56,
        h: 0.36,
        fill: { color: isHl ? palette.accentPrimary : palette.bgBadge },
        line: { type: "none" },
        rectRadius: 0.06,
        objectName: makeElName(step.id, "num_bg"),
      });
      slide.addText(labelText, {
        x: cx + 0.2,
        y: cardY + 0.26,
        w: 0.56,
        h: 0.36,
        fontFace: fonts.mono,
        fontSize: 12,
        bold: true,
        color: isHl ? palette.bgCanvas : palette.textHeading,
        align: "center",
        valign: "middle",
        margin: 0,
        objectName: makeElName(step.id, "num"),
      });

      if (step.tag) {
        slide.addText(step.tag.toUpperCase(), {
          x: cx + 0.84,
          y: cardY + 0.3,
          w: cardW - 1.04,
          h: 0.28,
          fontFace: fonts.mono,
          fontSize: 9,
          color: palette.accentPrimaryLight,
          align: "right",
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(step.id, "tag"),
        });
      }

      const titleRuns = buildHighlightedTextRuns({
        text: step.title,
        baseColor: palette.textHeading,
        emphasisTarget: step.emphasis?.targetText,
        emphasisColor: palette.strokeEmphasis,
        emphasisHighlight: palette.highlightFill,
        emphasisMark: step.emphasis?.mark,
        bold: true,
      });
      slide.addText(
        titleRuns.map((r) => ({
          text: r.text,
          options: {
            ...r.options,
            fontFace: fonts.display,
            fontSize: fitPptxFontSize(step.title, 17, 14, 13),
          },
        })),
        {
          x: cx + 0.2,
          y: cardY + 0.82,
          w: cardW - 0.4,
          h: 0.65,
          valign: "top",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(step.id, "title"),
        },
      );

      if (step.description) {
        const descRuns = buildHighlightedTextRuns({
          text: step.description,
          baseColor: palette.textSecondary,
          emphasisTarget: step.emphasis?.targetText,
          emphasisColor: palette.accentPrimaryLight,
          emphasisHighlight: palette.highlightFill,
          emphasisMark: step.emphasis?.mark,
        });
        slide.addText(
          descRuns.map((r) => ({
            text: r.text,
            options: {
              ...r.options,
              fontFace: fonts.body,
              fontSize: fitPptxFontSize(step.description!, 12.5, 28, 10),
            },
          })),
          {
            x: cx + 0.2,
            y: cardY + 1.54,
            w: cardW - 0.4,
            h: 1.25,
            valign: "top",
            margin: 0,
            fit: "shrink",
            objectName: makeElName(step.id, "desc"),
          },
        );
      }

      if (step.metricLabel || step.metricValue) {
        slide.addShape(pptx.ShapeType.line, {
          x: cx + 0.2,
          y: cardY + cardH - 0.78,
          w: cardW - 0.4,
          h: 0,
          line: { color: palette.borderSubtle, pt: 0.75 },
          objectName: makeElName(step.id, "div"),
        });
        slide.addText(
          [
            ...(step.metricLabel
              ? [
                  {
                    text: `${step.metricLabel.toUpperCase()}\n`,
                    options: {
                      fontFace: fonts.mono,
                      fontSize: 8,
                      color: palette.textMuted,
                    },
                  },
                ]
              : []),
            ...(step.metricValue
              ? [
                  {
                    text: step.metricValue,
                    options: {
                      fontFace: fonts.mono,
                      fontSize: 13,
                      bold: true,
                      color: palette.accentPrimaryLight,
                    },
                  },
                ]
              : []),
          ],
          {
            x: cx + 0.2,
            y: cardY + cardH - 0.7,
            w: cardW - 0.4,
            h: 0.56,
            valign: "middle",
            margin: 0,
            objectName: makeElName(step.id, "metric"),
          },
        );
      }

      // Connector arrow between cards
      if (idx < n - 1) {
        slide.addText("→", {
          x: cx + cardW,
          y: cardY + cardH / 2 - 0.2,
          w: gap,
          h: 0.4,
          fontFace: fonts.display,
          fontSize: 16,
          bold: true,
          color: palette.accentPrimary,
          align: "center",
          valign: "middle",
          margin: 0,
        });
      }
    });
  } else {
    const n = steps.length;
    const gap = 0.16;
    const rowH = Math.min(1.15, (body.h - gap * (n - 1)) / n);
    steps.forEach((step, idx) => {
      const ry = body.y + idx * (rowH + gap);
      const isHl = Boolean(step.highlighted);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: body.x,
        y: ry,
        w: body.w,
        h: rowH,
        fill: { color: isHl ? palette.bgElevated : palette.bgSurface },
        line: {
          color: isHl ? palette.accentPrimary : palette.borderSubtle,
          pt: isHl ? 1.4 : 0.75,
        },
        rectRadius: 0.08,
        objectName: makeElName(step.id, "card"),
      });

      const numLabel = step.label || String(idx + 1).padStart(2, "0");
      slide.addShape(pptx.ShapeType.roundRect, {
        x: body.x + 0.18,
        y: ry + (rowH - 0.46) / 2,
        w: 0.6,
        h: 0.46,
        fill: { color: isHl ? palette.accentPrimary : palette.bgBadge },
        line: { type: "none" },
        rectRadius: 0.06,
        objectName: makeElName(step.id, "num_bg"),
      });
      slide.addText(numLabel, {
        x: body.x + 0.18,
        y: ry + (rowH - 0.46) / 2,
        w: 0.6,
        h: 0.46,
        fontFace: fonts.mono,
        fontSize: 13,
        bold: true,
        color: isHl ? palette.bgCanvas : palette.textHeading,
        align: "center",
        valign: "middle",
        margin: 0,
        objectName: makeElName(step.id, "num"),
      });

      const metricW = step.metricValue ? 1.85 : 0;
      const textW = body.w - 1.15 - (metricW > 0 ? metricW + 0.2 : 0);
      slide.addText(
        [
          {
            text: `${step.title}${step.tag ? `  [${step.tag}]` : ""}`,
            options: {
              fontFace: fonts.display,
              fontSize: 15,
              bold: true,
              color: palette.textHeading,
            },
          },
          ...(step.description
            ? [
                {
                  text: `\n${step.description}`,
                  options: {
                    fontFace: fonts.body,
                    fontSize: 11.5,
                    color: palette.textSecondary,
                  },
                },
              ]
            : []),
        ],
        {
          x: body.x + 0.96,
          y: ry + 0.1,
          w: textW,
          h: rowH - 0.2,
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(step.id, "text"),
        },
      );

      if (step.metricValue) {
        slide.addText(
          [
            ...(step.metricLabel
              ? [
                  {
                    text: `${step.metricLabel}\n`,
                    options: {
                      fontFace: fonts.mono,
                      fontSize: 8,
                      color: palette.textMuted,
                    },
                  },
                ]
              : []),
            {
              text: step.metricValue,
              options: {
                fontFace: fonts.mono,
                fontSize: 13,
                bold: true,
                color: palette.accentPrimaryLight,
              },
            },
          ],
          {
            x: body.x + body.w - metricW - 0.2,
            y: ry + 0.12,
            w: metricW,
            h: rowH - 0.24,
            align: "right",
            valign: "middle",
            margin: 0,
            objectName: makeElName(step.id, "metric"),
          },
        );
      }
    });
  }
}

export function renderCompareSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, metrics, scene } = ctx;
  const content = scene.content as CompareContent;

  const area = renderSlideChrome(ctx, { badgeLabel: content.badge ?? "COMPARE" });
  const body = renderSlideHeader(ctx, area, {
    title: content.title,
    subtitle: content.subtitle,
  });

  const cols = [content.slots.left, content.slots.right];
  const gap = metrics.isPortrait ? 0.26 : 0.4;
  const colW = metrics.isPortrait ? body.w : (body.w - gap) / 2;
  const colH = metrics.isPortrait ? (body.h - gap) / 2 : body.h - 0.08;

  cols.forEach((col, cIdx) => {
    const cx = metrics.isPortrait ? body.x : body.x + cIdx * (colW + gap);
    const cy = metrics.isPortrait ? body.y + cIdx * (colH + gap) : body.y;
    const toneColor = resolveToneColor(
      col.tone ?? (cIdx === 0 ? "neutral" : "primary"),
      palette,
    );

    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: cy,
      w: colW,
      h: colH,
      fill: { color: palette.bgSurface },
      line: {
        color: col.tone === "positive" || col.tone === "negative" ? toneColor : palette.borderSubtle,
        pt: col.tone === "positive" || col.tone === "negative" ? 1.4 : 0.9,
      },
      rectRadius: 0.12,
      objectName: makeElName(col.id, "card"),
    });

    slide.addShape(pptx.ShapeType.rect, {
      x: cx + 0.24,
      y: cy + 0.02,
      w: colW - 0.48,
      h: 0.07,
      fill: { color: toneColor },
      line: { type: "none" },
      objectName: makeElName(col.id, "bar"),
    });

    let y = cy + 0.24;
    if (col.eyebrow) {
      slide.addText(col.eyebrow.toUpperCase(), {
        x: cx + 0.28,
        y,
        w: colW - 1.6,
        h: 0.22,
        fontFace: fonts.mono,
        fontSize: 8.5,
        bold: true,
        color: toneColor,
        margin: 0,
        objectName: makeElName(col.id, "eyebrow"),
      });
      y += 0.22;
    }

    slide.addText(col.title, {
      x: cx + 0.28,
      y,
      w: colW - 1.7,
      h: 0.44,
      fontFace: fonts.display,
      fontSize: fitPptxFontSize(col.title, 22, 14, 15),
      bold: true,
      color: palette.textHeading,
      valign: "middle",
      margin: 0,
      fit: "shrink",
      objectName: makeElName(col.id, "title"),
    });

    if (col.badge) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx + colW - 1.55,
        y: cy + 0.26,
        w: 1.27,
        h: 0.3,
        fill: { color: palette.bgElevated },
        line: { color: toneColor, pt: 0.75 },
        rectRadius: 0.06,
        objectName: makeElName(col.id, "badge_bg"),
      });
      slide.addText(col.badge, {
        x: cx + colW - 1.52,
        y: cy + 0.26,
        w: 1.21,
        h: 0.3,
        fontFace: fonts.mono,
        fontSize: 9,
        bold: true,
        color: toneColor,
        align: "center",
        valign: "middle",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(col.id, "badge"),
      });
    }

    y += 0.56;
    slide.addShape(pptx.ShapeType.line, {
      x: cx + 0.28,
      y,
      w: colW - 0.56,
      h: 0,
      line: { color: palette.borderSubtle, pt: 0.75 },
      objectName: makeElName(col.id, "div"),
    });
    y += 0.16;

    const summaryReserve = col.summary ? 0.68 : 0.2;
    const availH = Math.max(0.5, cy + colH - summaryReserve - y);
    const itemCount = Math.max(1, col.items.length);
    const itemGap = 0.12;
    const itemH = Math.min(0.86, (availH - itemGap * (itemCount - 1)) / itemCount);

    col.items.forEach((item, iIdx) => {
      const iy = y + iIdx * (itemH + itemGap);
      const itemTargetId = item.id ?? col.id;
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx + 0.28,
        y: iy,
        w: colW - 0.56,
        h: itemH,
        fill: { color: palette.bgElevated },
        line: { type: "none" },
        rectRadius: 0.06,
        objectName: makeElName(itemTargetId, `itbg_${iIdx}`),
      });

      const valW = item.value ? 1.5 : 0;
      const runs = buildHighlightedTextRuns({
        text: item.text,
        baseColor: palette.textPrimary,
        emphasisTarget: item.emphasis?.targetText,
        emphasisColor: palette.strokeEmphasis,
        emphasisHighlight: palette.highlightFill,
        emphasisMark: item.emphasis?.mark,
      });
      slide.addText(
        runs.map((r) => ({
          text: r.text,
          options: {
            ...r.options,
            fontFace: fonts.body,
            fontSize: fitPptxFontSize(item.text, 13, 24, 10),
          },
        })),
        {
          x: cx + 0.44,
          y: iy + 0.04,
          w: colW - 0.88 - valW,
          h: itemH - 0.08,
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(itemTargetId, `it_${iIdx}`),
        },
      );

      if (item.value) {
        slide.addText(
          [
            {
              text: item.value,
              options: {
                fontFace: fonts.mono,
                fontSize: 13,
                bold: true,
                color: toneColor,
              },
            },
            ...(item.valueNote
              ? [
                  {
                    text: `\n${item.valueNote}`,
                    options: {
                      fontFace: fonts.mono,
                      fontSize: 8.5,
                      color: palette.textMuted,
                    },
                  },
                ]
              : []),
          ],
          {
            x: cx + colW - 0.44 - valW,
            y: iy + 0.04,
            w: valW,
            h: itemH - 0.08,
            align: "right",
            valign: "middle",
            margin: 0,
            objectName: makeElName(itemTargetId, `iv_${iIdx}`),
          },
        );
      }
    });

    if (col.summary) {
      slide.addText(col.summary, {
        x: cx + 0.28,
        y: cy + colH - 0.56,
        w: colW - 0.56,
        h: 0.4,
        fontFace: fonts.body,
        fontSize: 11,
        italic: true,
        color: palette.textSecondary,
        valign: "middle",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(col.id, "summary"),
      });
    }
  });
}

export function renderMetricsSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, metrics, scene } = ctx;
  const content = scene.content as MetricsContent;

  const area = renderSlideChrome(ctx, { badgeLabel: content.badge ?? "METRICS" });
  const body = renderSlideHeader(ctx, area, {
    title: content.title,
    subtitle: content.subtitle,
  });

  const cards = content.cards;
  if (cards.length === 0) return;

  const ctxItems = content.contextItems ?? [];
  const ctxReserve = ctxItems.length > 0 ? 0.92 : 0;
  const cardsAreaH = body.h - ctxReserve;

  const cols = metrics.isPortrait ? Math.min(2, cards.length) : cards.length;
  const rows = Math.ceil(cards.length / cols);
  const gapX = 0.28;
  const gapY = 0.24;
  const cardW = (body.w - gapX * (cols - 1)) / cols;
  const cardH = Math.min(3.5, (cardsAreaH - gapY * (rows - 1)) / rows);
  const startY = body.y + (cardsAreaH - (cardH * rows + gapY * (rows - 1))) / 2;

  cards.forEach((card, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = body.x + col * (cardW + gapX);
    const cy = startY + row * (cardH + gapY);
    const accentColor = resolveToneColor(card.accent ?? "primary", palette);

    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: cy,
      w: cardW,
      h: cardH,
      fill: { color: card.highlighted ? palette.bgElevated : palette.bgSurface },
      line: {
        color: card.highlighted ? accentColor : palette.borderSubtle,
        pt: card.highlighted ? 1.5 : 0.9,
      },
      rectRadius: 0.12,
      objectName: makeElName(card.id, "card"),
    });

    slide.addShape(pptx.ShapeType.rect, {
      x: cx + 0.22,
      y: cy + 0.02,
      w: 0.9,
      h: 0.06,
      fill: { color: accentColor },
      line: { type: "none" },
      objectName: makeElName(card.id, "bar"),
    });

    let y = cy + 0.28;
    if (card.eyebrow) {
      slide.addText(card.eyebrow.toUpperCase(), {
        x: cx + 0.24,
        y,
        w: cardW - 0.48,
        h: 0.22,
        fontFace: fonts.mono,
        fontSize: 8.5,
        color: palette.textMuted,
        margin: 0,
        objectName: makeElName(card.id, "eyebrow"),
      });
      y += 0.24;
    }

    slide.addText(card.label, {
      x: cx + 0.24,
      y,
      w: cardW - 0.48,
      h: 0.34,
      fontFace: fonts.body,
      fontSize: 13.5,
      bold: true,
      color: palette.textSecondary,
      margin: 0,
      fit: "shrink",
      objectName: makeElName(card.id, "label"),
    });
    y += 0.44;

    const valPt = fitPptxFontSize(
      card.value,
      cols >= 4 ? 32 : 40,
      8,
      20,
    );
    slide.addText(
      [
        {
          text: card.value,
          options: {
            fontFace: fonts.display,
            fontSize: valPt,
            bold: true,
            color: accentColor,
          },
        },
        ...(card.unit
          ? [
              {
                text: ` ${card.unit}`,
                options: {
                  fontFace: fonts.mono,
                  fontSize: 14,
                  color: palette.textSecondary,
                },
              },
            ]
          : []),
      ],
      {
        x: cx + 0.24,
        y,
        w: cardW - 0.48,
        h: 0.95,
        valign: "middle",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(card.id, "value"),
      },
    );
    y += 1.0;

    if (card.delta) {
      const arrow =
        card.trend === "up" ? "▲ " : card.trend === "down" ? "▼ " : card.trend === "flat" ? "→ " : "";
      const deltaColor =
        card.trend === "up"
          ? palette.accentPositive
          : card.trend === "down"
            ? palette.accentNegative
            : palette.textSecondary;
      slide.addText(`${arrow}${card.delta}`, {
        x: cx + 0.24,
        y,
        w: cardW - 0.48,
        h: 0.3,
        fontFace: fonts.mono,
        fontSize: 11.5,
        bold: true,
        color: deltaColor,
        margin: 0,
        objectName: makeElName(card.id, "delta"),
      });
      y += 0.36;
    }

    if (card.caption) {
      slide.addText(card.caption, {
        x: cx + 0.24,
        y: Math.min(y, cy + cardH - 0.62),
        w: cardW - 0.48,
        h: 0.46,
        fontFace: fonts.body,
        fontSize: 10.5,
        color: palette.textMuted,
        valign: "top",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(card.id, "caption"),
      });
    }
  });

  if (ctxItems.length > 0) {
    const barY = body.y + body.h - 0.72;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: body.x,
      y: barY,
      w: body.w,
      h: 0.64,
      fill: { color: palette.bgSurface },
      line: { color: palette.borderSubtle, pt: 0.75 },
      rectRadius: 0.08,
    });
    const itemW = body.w / ctxItems.length;
    ctxItems.forEach((item, idx) => {
      slide.addText(
        [
          {
            text: `${item.label.toUpperCase()}\n`,
            options: { fontFace: fonts.mono, fontSize: 8, color: palette.textMuted },
          },
          {
            text: item.value,
            options: {
              fontFace: fonts.body,
              fontSize: 11.5,
              bold: true,
              color: palette.textPrimary,
            },
          },
        ],
        {
          x: body.x + idx * itemW + 0.2,
          y: barY + 0.08,
          w: itemW - 0.4,
          h: 0.48,
          valign: "middle",
          margin: 0,
          fit: "shrink",
        },
      );
    });
  }
}

export function renderCardsSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, metrics, scene } = ctx;
  const content = scene.content as CardsContent;

  const area = renderSlideChrome(ctx, { badgeLabel: content.badge ?? "CARDS" });
  const body = renderSlideHeader(ctx, area, {
    title: content.title,
    subtitle: content.subtitle,
  });

  const cards = content.cards;
  if (cards.length === 0) return;

  const footerReserve = content.footerNote ? 0.62 : 0;
  const gridH = body.h - footerReserve;

  const cols = metrics.isPortrait
    ? Math.min(2, cards.length)
    : content.columns ?? (cards.length <= 2 ? 2 : cards.length === 4 ? 2 : 3);
  const rows = Math.ceil(cards.length / cols);
  const gapX = 0.26;
  const gapY = 0.22;
  const cardW = (body.w - gapX * (cols - 1)) / cols;
  const cardH = Math.min(rows === 1 ? 3.4 : 2.35, (gridH - gapY * (rows - 1)) / rows);
  const startY = body.y + (gridH - (cardH * rows + gapY * (rows - 1))) / 2;

  cards.forEach((card, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = body.x + col * (cardW + gapX);
    const cy = startY + row * (cardH + gapY);
    const toneColor = resolveToneColor(card.tone ?? "primary", palette);

    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: cy,
      w: cardW,
      h: cardH,
      fill: { color: card.highlighted ? palette.bgElevated : palette.bgSurface },
      line: {
        color: card.highlighted ? toneColor : palette.borderSubtle,
        pt: card.highlighted ? 1.4 : 0.85,
      },
      rectRadius: 0.1,
      objectName: makeElName(card.id, "card"),
    });

    slide.addShape(pptx.ShapeType.rect, {
      x: cx + 0.18,
      y: cy + 0.02,
      w: 0.8,
      h: 0.06,
      fill: { color: toneColor },
      line: { type: "none" },
      objectName: makeElName(card.id, "bar"),
    });

    const badgeText = card.badge || String(idx + 1).padStart(2, "0");
    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx + 0.2,
      y: cy + 0.2,
      w: 0.5,
      h: 0.3,
      fill: { color: palette.bgBadge },
      line: { type: "none" },
      rectRadius: 0.05,
      objectName: makeElName(card.id, "badge_bg"),
    });
    slide.addText(badgeText, {
      x: cx + 0.2,
      y: cy + 0.2,
      w: 0.5,
      h: 0.3,
      fontFace: fonts.mono,
      fontSize: 10,
      bold: true,
      color: toneColor,
      align: "center",
      valign: "middle",
      margin: 0,
      objectName: makeElName(card.id, "badge"),
    });

    if (card.tag) {
      slide.addText(card.tag.toUpperCase(), {
        x: cx + 0.8,
        y: cy + 0.22,
        w: cardW - 1.0,
        h: 0.26,
        fontFace: fonts.mono,
        fontSize: 8.5,
        color: palette.textMuted,
        align: "right",
        valign: "middle",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(card.id, "tag"),
      });
    }

    const titleRuns = buildHighlightedTextRuns({
      text: card.title,
      baseColor: palette.textHeading,
      emphasisTarget: card.emphasis?.targetText,
      emphasisColor: palette.strokeEmphasis,
      emphasisHighlight: palette.highlightFill,
      emphasisMark: card.emphasis?.mark,
      bold: true,
    });
    slide.addText(
      titleRuns.map((r) => ({
        text: r.text,
        options: {
          ...r.options,
          fontFace: fonts.display,
          fontSize: fitPptxFontSize(card.title, 16, 16, 12),
        },
      })),
      {
        x: cx + 0.2,
        y: cy + 0.62,
        w: cardW - 0.4,
        h: 0.4,
        valign: "middle",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(card.id, "title"),
      },
    );

    const descBottom = card.metric ? 0.52 : 0.16;
    const descRuns = buildHighlightedTextRuns({
      text: card.description,
      baseColor: palette.textSecondary,
      emphasisTarget: card.emphasis?.targetText,
      emphasisColor: palette.accentPrimaryLight,
      emphasisHighlight: palette.highlightFill,
      emphasisMark: card.emphasis?.mark,
    });
    slide.addText(
      descRuns.map((r) => ({
        text: r.text,
        options: {
          ...r.options,
          fontFace: fonts.body,
          fontSize: fitPptxFontSize(card.description, 12, 34, 9.5),
        },
      })),
      {
        x: cx + 0.2,
        y: cy + 1.06,
        w: cardW - 0.4,
        h: Math.max(0.4, cardH - 1.06 - descBottom),
        valign: "top",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(card.id, "desc"),
      },
    );

    if (card.metric) {
      slide.addText(card.metric, {
        x: cx + 0.2,
        y: cy + cardH - 0.44,
        w: cardW - 0.4,
        h: 0.3,
        fontFace: fonts.mono,
        fontSize: 11,
        bold: true,
        color: toneColor,
        valign: "middle",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(card.id, "metric"),
      });
    }
  });

  if (content.footerNote) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: body.x,
      y: body.y + body.h - 0.48,
      w: body.w,
      h: 0.44,
      fill: { color: palette.bgElevated },
      line: { color: palette.borderSubtle, pt: 0.75 },
      rectRadius: 0.06,
    });
    slide.addText(
      [
        {
          text: `${content.footerNote.label}  `,
          options: { fontFace: fonts.mono, fontSize: 10, color: palette.textMuted },
        },
        {
          text: content.footerNote.value,
          options: {
            fontFace: fonts.body,
            fontSize: 11,
            bold: true,
            color: palette.accentPrimaryLight,
          },
        },
      ],
      {
        x: body.x + 0.2,
        y: body.y + body.h - 0.48,
        w: body.w - 0.4,
        h: 0.44,
        valign: "middle",
        margin: 0,
      },
    );
  }
}

export function renderTimelineSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, metrics, scene } = ctx;
  const content = scene.content as TimelineContent;

  const area = renderSlideChrome(ctx, { badgeLabel: content.badge ?? "TIMELINE" });
  const body = renderSlideHeader(ctx, area, {
    title: content.title,
    subtitle: content.subtitle,
    rightPill: content.summary,
  });

  const milestones = content.milestones;
  if (milestones.length === 0) return;

  const isHorizontal =
    !metrics.isPortrait && content.orientation !== "vertical";

  if (isHorizontal) {
    const n = milestones.length;
    const axisY = body.y + 0.95;
    slide.addShape(pptx.ShapeType.line, {
      x: body.x + 0.3,
      y: axisY,
      w: body.w - 0.6,
      h: 0,
      line: { color: palette.borderStrong, pt: 2 },
    });

    const gap = 0.2;
    const cardW = (body.w - gap * (n - 1)) / n;
    const cardY = axisY + 0.42;
    const cardH = Math.min(3.1, body.y + body.h - cardY - 0.12);

    milestones.forEach((ms, idx) => {
      const cx = body.x + idx * (cardW + gap);
      const centerX = cx + cardW / 2;
      const isDone = ms.status === "done";
      const isActive = ms.status === "active" || Boolean(ms.highlighted);
      const dotColor = isActive
        ? palette.accentPrimary
        : isDone
          ? palette.accentPositive
          : palette.textMuted;

      slide.addText(ms.timeLabel, {
        x: cx,
        y: axisY - 0.56,
        w: cardW,
        h: 0.32,
        fontFace: fonts.mono,
        fontSize: 11.5,
        bold: true,
        color: isActive ? palette.accentPrimaryLight : palette.textSecondary,
        align: "center",
        valign: "bottom",
        margin: 0,
        objectName: makeElName(ms.id, "time"),
      });

      const dotSize = isActive ? 0.28 : 0.22;
      slide.addShape(pptx.ShapeType.ellipse, {
        x: centerX - dotSize / 2,
        y: axisY - dotSize / 2,
        w: dotSize,
        h: dotSize,
        fill: { color: dotColor },
        line: { color: palette.bgCanvas, pt: 2 },
        objectName: makeElName(ms.id, "dot"),
      });

      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx,
        y: cardY,
        w: cardW,
        h: cardH,
        fill: { color: isActive ? palette.bgElevated : palette.bgSurface },
        line: {
          color: isActive ? palette.accentPrimary : palette.borderSubtle,
          pt: isActive ? 1.5 : 0.85,
        },
        rectRadius: 0.1,
        objectName: makeElName(ms.id, "card"),
      });

      let ty = cardY + 0.2;
      if (ms.tag) {
        slide.addText(ms.tag.toUpperCase(), {
          x: cx + 0.16,
          y: ty,
          w: cardW - 0.32,
          h: 0.22,
          fontFace: fonts.mono,
          fontSize: 8.5,
          color: dotColor,
          margin: 0,
          objectName: makeElName(ms.id, "tag"),
        });
        ty += 0.26;
      }

      slide.addText(ms.title, {
        x: cx + 0.16,
        y: ty,
        w: cardW - 0.32,
        h: 0.56,
        fontFace: fonts.display,
        fontSize: fitPptxFontSize(ms.title, 15.5, 14, 12),
        bold: true,
        color: palette.textHeading,
        valign: "top",
        margin: 0,
        fit: "shrink",
        objectName: makeElName(ms.id, "title"),
      });
      ty += 0.62;

      if (ms.description) {
        slide.addText(ms.description, {
          x: cx + 0.16,
          y: ty,
          w: cardW - 0.32,
          h: Math.max(0.4, cardY + cardH - ty - 0.16),
          fontFace: fonts.body,
          fontSize: fitPptxFontSize(ms.description, 11.5, 28, 9.5),
          color: palette.textSecondary,
          valign: "top",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(ms.id, "desc"),
        });
      }
    });
  } else {
    const n = milestones.length;
    const axisX = body.x + 1.55;
    slide.addShape(pptx.ShapeType.line, {
      x: axisX,
      y: body.y + 0.3,
      w: 0,
      h: body.h - 0.6,
      line: { color: palette.borderStrong, pt: 2 },
    });

    const gap = 0.16;
    const rowH = Math.min(1.2, (body.h - gap * (n - 1)) / n);
    milestones.forEach((ms, idx) => {
      const ry = body.y + idx * (rowH + gap);
      const isDone = ms.status === "done";
      const isActive = ms.status === "active" || Boolean(ms.highlighted);
      const dotColor = isActive
        ? palette.accentPrimary
        : isDone
          ? palette.accentPositive
          : palette.textMuted;

      slide.addText(ms.timeLabel, {
        x: body.x,
        y: ry,
        w: 1.32,
        h: rowH,
        fontFace: fonts.mono,
        fontSize: 11,
        bold: true,
        color: isActive ? palette.accentPrimaryLight : palette.textSecondary,
        align: "right",
        valign: "middle",
        margin: 0,
        objectName: makeElName(ms.id, "time"),
      });

      const dotSize = isActive ? 0.24 : 0.18;
      slide.addShape(pptx.ShapeType.ellipse, {
        x: axisX - dotSize / 2,
        y: ry + (rowH - dotSize) / 2,
        w: dotSize,
        h: dotSize,
        fill: { color: dotColor },
        line: { color: palette.bgCanvas, pt: 2 },
        objectName: makeElName(ms.id, "dot"),
      });

      const cardX = axisX + 0.3;
      const cardW = body.x + body.w - cardX;
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cardX,
        y: ry,
        w: cardW,
        h: rowH,
        fill: { color: isActive ? palette.bgElevated : palette.bgSurface },
        line: {
          color: isActive ? palette.accentPrimary : palette.borderSubtle,
          pt: isActive ? 1.4 : 0.75,
        },
        rectRadius: 0.08,
        objectName: makeElName(ms.id, "card"),
      });

      slide.addText(
        [
          {
            text: `${ms.title}${ms.tag ? `  [${ms.tag}]` : ""}`,
            options: {
              fontFace: fonts.display,
              fontSize: 14,
              bold: true,
              color: palette.textHeading,
            },
          },
          ...(ms.description
            ? [
                {
                  text: `\n${ms.description}`,
                  options: {
                    fontFace: fonts.body,
                    fontSize: 11,
                    color: palette.textSecondary,
                  },
                },
              ]
            : []),
        ],
        {
          x: cardX + 0.2,
          y: ry + 0.08,
          w: cardW - 0.4,
          h: rowH - 0.16,
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(ms.id, "text"),
        },
      );
    });
  }
}

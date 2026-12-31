import type PptxGenJS from "pptxgenjs";
import type { TableContent } from "../../../../shared/ir/types";
import {
  renderSlideChrome,
  renderSlideHeader,
  type NativeSlideContext,
} from "../chrome-builder";
import { blendHex, makeElName, resolveToneColor } from "../theme-adapter";

export function renderTableSlide(ctx: NativeSlideContext): void {
  const { pptx, slide, palette, fonts, scene } = ctx;
  const content = scene.content as TableContent;

  const area = renderSlideChrome(ctx, {
    badgeLabel: content.badge ?? "TABLE",
    footerTag: content.sourceNote ?? "",
  });
  const body = renderSlideHeader(ctx, area, {
    title: content.title,
    subtitle: content.subtitle,
  });

  if (content.columns.length === 0 || content.rows.length === 0) return;

  const hasHighlights = content.highlights.length > 0;
  const hlReserve = hasHighlights ? 0.92 : 0;
  const tableH = Math.min(body.h - hlReserve, Math.max(1.8, (content.rows.length + 1) * 0.56));
  const highlightFirstCol = content.highlightFirstColumn !== false;

  // Build highlight lookup per cell
  const cellTint = new Map<string, string>();
  for (const hl of content.highlights) {
    const toneColor = resolveToneColor(hl.tone ?? "primary", palette);
    const tinted = blendHex(toneColor, palette.bgSurface, palette.isDark ? 0.22 : 0.14);
    for (const row of content.rows) {
      for (const col of content.columns) {
        const hit =
          (hl.scope === "cell" && hl.rowId === row.id && hl.colId === col.id) ||
          (hl.scope === "row" && hl.rowId === row.id) ||
          (hl.scope === "column" && hl.colId === col.id);
        if (hit) {
          cellTint.set(`${row.id}:${col.id}`, tinted);
        }
      }
    }
  }

  const headerRow: PptxGenJS.TableCell[] = content.columns.map((col) => ({
    text: col.label,
    options: {
      fontFace: fonts.display,
      fontSize: 12,
      bold: true,
      color: palette.textHeading,
      fill: { color: palette.bgElevated },
      align: col.align ?? "left",
      valign: "middle",
      margin: [6, 10, 6, 10],
      border: [
        { type: "solid", color: palette.borderStrong, pt: 1 },
        { type: "solid", color: palette.borderSubtle, pt: 0.5 },
        { type: "solid", color: palette.accentPrimary, pt: 1.25 },
        { type: "solid", color: palette.borderSubtle, pt: 0.5 },
      ],
    },
  }));

  const dataRows: PptxGenJS.TableCell[][] = content.rows.map((row, rIdx) => {
    const zebraFill = rIdx % 2 === 0 ? palette.bgSurface : blendHex(palette.bgElevated, palette.bgSurface, 0.45);
    return content.columns.map((col, cIdx) => {
      const val = row.cells[cIdx] ?? "";
      const tint = cellTint.get(`${row.id}:${col.id}`);
      const isFirstCol = cIdx === 0 && highlightFirstCol;
      return {
        text: val,
        options: {
          fontFace: fonts.body,
          fontSize: 11.5,
          bold: isFirstCol || Boolean(tint),
          color: isFirstCol ? palette.textHeading : palette.textPrimary,
          fill: { color: tint ?? zebraFill },
          align: col.align ?? "left",
          valign: "middle",
          margin: [5, 10, 5, 10],
          border: {
            type: "solid",
            color: palette.borderSubtle,
            pt: 0.5,
          },
        },
      };
    });
  });

  const colW = Array(content.columns.length).fill(body.w / content.columns.length);
  slide.addTable([headerRow, ...dataRows], {
    x: body.x,
    y: body.y,
    w: body.w,
    h: tableH,
    colW,
    autoPage: false,
    rowH: tableH / (content.rows.length + 1),
  });

  // Highlight callout chips below table (bound to beat markIds!)
  if (hasHighlights) {
    const chips = content.highlights.slice(0, 3);
    const gap = 0.2;
    const chipW = (body.w - gap * (chips.length - 1)) / chips.length;
    const chipY = body.y + tableH + 0.18;
    const chipH = Math.min(0.7, body.y + body.h - chipY);

    chips.forEach((hl) => {
      const idx = chips.indexOf(hl);
      const cx = body.x + idx * (chipW + gap);
      const toneColor = resolveToneColor(hl.tone ?? "primary", palette);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx,
        y: chipY,
        w: chipW,
        h: chipH,
        fill: { color: palette.bgElevated },
        line: { color: toneColor, pt: 1.1 },
        rectRadius: 0.08,
        objectName: makeElName(hl.id, "hl_bg"),
      });
      const label = [hl.tag, hl.label].filter(Boolean).join(" · ") || "重点高亮";
      slide.addText(
        [
          {
            text: `${label}`,
            options: { fontFace: fonts.mono, fontSize: 10, bold: true, color: toneColor },
          },
          ...(hl.note
            ? [
                {
                  text: `\n${hl.note}`,
                  options: {
                    fontFace: fonts.body,
                    fontSize: 9.5,
                    color: palette.textSecondary,
                  },
                },
              ]
            : []),
        ],
        {
          x: cx + 0.14,
          y: chipY + 0.04,
          w: chipW - 0.28,
          h: chipH - 0.08,
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(hl.id, "hl_txt"),
        },
      );
    });
  }
}

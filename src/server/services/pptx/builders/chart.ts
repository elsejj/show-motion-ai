import type PptxGenJS from "pptxgenjs";
import type { ChartContent } from "../../../../shared/ir/types";
import type { PptxChartMode } from "../../../../shared/ir/publish";
import {
  renderSlideChrome,
  renderSlideHeader,
  type NativeSlideContext,
} from "../chrome-builder";
import type { Rect } from "../asset-resolver";
import { makeElName, resolveToneColor } from "../theme-adapter";

function drawFunnelNative(ctx: NativeSlideContext, box: Rect, content: ChartContent): void {
  const { pptx, slide, palette, fonts } = ctx;
  const items = content.data;
  if (items.length === 0) return;

  const maxVal = Math.max(
    1,
    ...items.map((d) => Math.abs(d.values[0] ?? 0)),
  );
  const n = items.length;
  const gap = 0.14;
  const rowH = Math.min(0.85, (box.h - 0.3 - gap * (n - 1)) / n);
  const startY = box.y + (box.h - (rowH * n + gap * (n - 1))) / 2;
  const barMaxW = box.w - 0.6;

  items.forEach((item, idx) => {
    const val = item.values[0] ?? 0;
    const ratio = Math.max(0.24, Math.abs(val) / maxVal);
    const barW = barMaxW * ratio;
    const bx = box.x + (box.w - barW) / 2;
    const by = startY + idx * (rowH + gap);
    const color =
      idx === 0
        ? palette.accentPrimary
        : idx === n - 1
          ? palette.accentPositive
          : palette.accentSecondary;

    slide.addShape(pptx.ShapeType.roundRect, {
      x: bx,
      y: by,
      w: barW,
      h: rowH,
      fill: { color, transparency: 12 },
      line: { color, pt: 1 },
      rectRadius: 0.08,
    });

    const pct = idx > 0 && (items[0]!.values[0] ?? 0) > 0
      ? ` (${Math.round((val / items[0]!.values[0]!) * 100)}%)`
      : "";
    const unit = content.unit ? ` ${content.unit}` : "";
    slide.addText(
      [
        {
          text: `${item.label}  `,
          options: { fontFace: fonts.display, fontSize: 13, bold: true, color: "FFFFFF" },
        },
        {
          text: `${val}${unit}${pct}`,
          options: { fontFace: fonts.mono, fontSize: 12, color: "FFFFFF" },
        },
      ],
      {
        x: bx + 0.12,
        y: by,
        w: barW - 0.24,
        h: rowH,
        align: "center",
        valign: "middle",
        margin: 0,
        fit: "shrink",
      },
    );
  });
}

function drawDivergingBarNative(
  ctx: NativeSlideContext,
  box: Rect,
  content: ChartContent,
): void {
  const { pptx, slide, palette, fonts } = ctx;
  const items = content.data;
  if (items.length === 0) return;

  const vals = items.map((d) => d.values[0] ?? 0);
  const maxAbs = Math.max(1e-6, ...vals.map((v) => Math.abs(v)));
  const labelW = Math.min(2.1, box.w * 0.24);
  const chartLeft = box.x + labelW + 0.2;
  const chartW = Math.max(1.5, box.w - labelW - 0.9);
  const zeroX = chartLeft + chartW / 2;
  const halfW = chartW / 2 - 0.35;

  slide.addShape(pptx.ShapeType.line, {
    x: zeroX,
    y: box.y + 0.2,
    w: 0,
    h: box.h - 0.4,
    line: { color: palette.borderStrong, pt: 1.25 },
  });

  const n = items.length;
  const gap = 0.08;
  const rowH = Math.min(0.46, (box.h - 0.4 - gap * (n - 1)) / n);
  const startY = box.y + (box.h - (rowH * n + gap * (n - 1))) / 2;

  items.forEach((item, idx) => {
    const val = item.values[0] ?? 0;
    const ry = startY + idx * (rowH + gap);
    const barW = Math.max(0.06, (Math.abs(val) / maxAbs) * halfW);
    const isPos = val >= 0;
    const color = isPos ? palette.accentPositive : palette.accentNegative;

    slide.addText(item.label, {
      x: box.x + 0.1,
      y: ry,
      w: labelW,
      h: rowH,
      fontFace: fonts.body,
      fontSize: 10.5,
      color: palette.textPrimary,
      align: "right",
      valign: "middle",
      margin: 0,
      fit: "shrink",
    });

    slide.addShape(pptx.ShapeType.roundRect, {
      x: isPos ? zeroX : zeroX - barW,
      y: ry + rowH * 0.16,
      w: barW,
      h: rowH * 0.68,
      fill: { color },
      line: { type: "none" },
      rectRadius: 0.03,
    });

    const valStr = `${isPos && val > 0 ? "+" : ""}${val}${content.unit ?? ""}`;
    slide.addText(valStr, {
      x: isPos ? zeroX + barW + 0.06 : zeroX - barW - 0.78,
      y: ry,
      w: 0.72,
      h: rowH,
      fontFace: fonts.mono,
      fontSize: 9.5,
      bold: true,
      color,
      align: isPos ? "left" : "right",
      valign: "middle",
      margin: 0,
    });
  });
}

export function renderChartSlide(
  ctx: NativeSlideContext,
  _chartMode: PptxChartMode = "auto",
): void {
  const { pptx, slide, palette, fonts, metrics, scene } = ctx;
  const content = scene.content as ChartContent;

  const unitPill =
    content.chartType === "combo" && content.secondaryUnit
      ? {
          label: content.unit
            ? `${content.unit} / ${content.secondaryUnit}`
            : content.secondaryUnit,
        }
      : content.unit
        ? { label: `UNIT: ${content.unit}` }
        : undefined;

  const area = renderSlideChrome(ctx, {
    badgeLabel: content.badge ?? "CHART",
    footerTag: content.sourceNote ?? "",
  });
  const body = renderSlideHeader(ctx, area, {
    title: content.title,
    subtitle: content.subtitle,
    rightPill: unitPill,
  });

  if (content.series.length === 0 || content.data.length === 0) return;

  const insights = content.insights ?? [];
  const events = content.events ?? [];
  const hasSidePanel = insights.length > 0 || events.length > 0;

  const chartBox: Rect =
    !metrics.isPortrait && hasSidePanel
      ? { x: body.x, y: body.y, w: body.w * 0.74, h: body.h }
      : metrics.isPortrait && hasSidePanel
        ? { x: body.x, y: body.y, w: body.w, h: body.h * 0.68 }
        : body;

  const sideBox: Rect | null =
    !metrics.isPortrait && hasSidePanel
      ? {
          x: body.x + chartBox.w + 0.24,
          y: body.y,
          w: body.w - chartBox.w - 0.24,
          h: body.h,
        }
      : metrics.isPortrait && hasSidePanel
        ? {
            x: body.x,
            y: body.y + chartBox.h + 0.2,
            w: body.w,
            h: body.h - chartBox.h - 0.2,
          }
        : null;

  // Chart card background container
  slide.addShape(pptx.ShapeType.roundRect, {
    x: chartBox.x,
    y: chartBox.y,
    w: chartBox.w,
    h: chartBox.h,
    fill: { color: palette.bgSurface },
    line: { color: palette.borderSubtle, pt: 0.9 },
    rectRadius: 0.12,
  });

  const innerChart: Rect = {
    x: chartBox.x + 0.22,
    y: chartBox.y + 0.22,
    w: chartBox.w - 0.44,
    h: chartBox.h - 0.44,
  };

  if (content.referenceLine) {
    const refLabel = `基准线: ${content.referenceLine.value}${content.referenceLine.label ? ` (${content.referenceLine.label})` : ""}`;
    slide.addText(refLabel, {
      x: innerChart.x,
      y: chartBox.y + 0.08,
      w: innerChart.w,
      h: 0.22,
      fontFace: fonts.mono,
      fontSize: 8.5,
      color: resolveToneColor(content.referenceLine.tone ?? "secondary", palette),
      align: "right",
      margin: 0,
    });
  }

  if (content.chartType === "funnel") {
    drawFunnelNative(ctx, innerChart, content);
  } else if (content.chartType === "diverging-bar") {
    drawDivergingBarNative(ctx, innerChart, content);
  } else {
    const labels = content.data.map((d) => d.label);
    const chartColors = content.series.map((s, idx) =>
      resolveToneColor(
        s.tone ?? (idx === 0 ? "primary" : idx === 1 ? "secondary" : "positive"),
        palette,
      ),
    );
    const showDataLabels = content.data.length <= 10;
    const baseOpts: PptxGenJS.IChartOpts = {
      ...innerChart,
      showLegend: content.series.length > 1 || content.chartType === "pie",
      legendPos: "t",
      legendColor: palette.textSecondary,
      legendFontFace: fonts.body,
      legendFontSize: 10,
      chartColors,
      showValue: showDataLabels,
      dataLabelColor: palette.textPrimary,
      dataLabelFontFace: fonts.mono,
      dataLabelFontSize: 9,
      catAxisLabelColor: palette.textSecondary,
      catAxisLabelFontFace: fonts.body,
      catAxisLabelFontSize: 9.5,
      valAxisLabelColor: palette.textSecondary,
      valAxisLabelFontFace: fonts.mono,
      valAxisLabelFontSize: 9,
      valGridLine: { color: palette.borderSubtle, style: "dash", size: 0.5 },
      catGridLine: { style: "none" },
      catAxisLineColor: palette.borderSubtle,
      valAxisLineColor: palette.borderSubtle,
    };

    if (content.chartType === "combo" && content.series.length >= 2) {
      const comboSeries: PptxGenJS.IChartMulti[] = content.series.map((s, idx) => {
        const renderAs = s.renderAs ?? (idx === 0 ? "bar" : "line");
        return {
          type: renderAs === "line" ? "line" : "bar",
          data: [
            {
              name: s.name,
              labels,
              values: content.data.map((d) => d.values[idx] ?? 0),
            },
          ],
          options: {
            chartColors: [chartColors[idx]!],
            ...(s.yAxis === "right" ? { secondaryValAxis: true } : {}),
            ...(renderAs === "line" ? { lineSize: 2.5, lineSmooth: true } : {}),
          },
        };
      });
      (
        slide as unknown as {
          addChart: (
            types: PptxGenJS.IChartMulti[],
            opts: PptxGenJS.IChartOpts,
          ) => void;
        }
      ).addChart(comboSeries, baseOpts);
    } else if (content.chartType === "pie") {
      const series = content.series[0]!;
      slide.addChart(
        pptx.ChartType.pie,
        [
          {
            name: series.name,
            labels,
            values: content.data.map((d) => Math.max(0, d.values[0] ?? 0)),
          },
        ],
        {
          ...innerChart,
          showLegend: true,
          legendPos: "r",
          legendColor: palette.textPrimary,
          legendFontFace: fonts.body,
          legendFontSize: 10.5,
          showPercent: true,
          showValue: false,
          dataLabelColor: "FFFFFF",
          dataLabelFontFace: fonts.mono,
          dataLabelFontSize: 10,
          chartColors: [
            palette.accentPrimary,
            palette.accentSecondary,
            palette.accentPositive,
            palette.strokeEmphasis,
            palette.accentNegative,
            palette.textMuted,
          ],
        },
      );
    } else {
      const chartType =
        content.chartType === "line" ? pptx.ChartType.line : pptx.ChartType.bar;
      const chartData = content.series.map((s, idx) => ({
        name: s.name,
        labels,
        values: content.data.map((d) => d.values[idx] ?? 0),
      }));
      slide.addChart(chartType, chartData, {
        ...baseOpts,
        ...(chartType === pptx.ChartType.line
          ? { lineSize: 2.5, lineSmooth: false }
          : { barGapWidthPct: 60 }),
      });
    }
  }

  // Insights & events side panel (animated as Beat 1 in progressive mode!)
  if (sideBox) {
    const cards: Array<{
      id: string;
      eyebrow: string;
      title: string;
      value?: string;
      tone: string;
    }> = [];
    for (const ins of insights) {
      cards.push({
        id: ins.id,
        eyebrow: "KEY INSIGHT",
        title: ins.label,
        value: ins.value,
        tone: palette.accentPrimary,
      });
    }
    for (const ev of events.slice(0, 4)) {
      const pointLabel = content.data[ev.index]?.label ?? `#${ev.index}`;
      cards.push({
        id: ev.id,
        eyebrow: `EVENT · ${pointLabel}`,
        title: ev.label,
        tone: resolveToneColor(ev.tone ?? "secondary", palette),
      });
    }

    const n = cards.length;
    const gap = 0.14;
    const ch = Math.min(1.35, (sideBox.h - gap * Math.max(0, n - 1)) / Math.max(1, n));
    cards.forEach((c, idx) => {
      const cy = sideBox.y + idx * (ch + gap);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: sideBox.x,
        y: cy,
        w: sideBox.w,
        h: ch,
        fill: { color: palette.bgElevated },
        line: { color: c.tone, pt: 1.0 },
        rectRadius: 0.08,
        objectName: makeElName(c.id, "card"),
      });
      slide.addText(
        [
          {
            text: `${c.eyebrow}\n`,
            options: { fontFace: fonts.mono, fontSize: 8.5, bold: true, color: c.tone },
          },
          {
            text: c.value ? `${c.title}\n` : c.title,
            options: {
              fontFace: fonts.body,
              fontSize: c.value ? 11.5 : 12,
              bold: !c.value,
              color: palette.textSecondary,
            },
          },
          ...(c.value
            ? [
                {
                  text: c.value,
                  options: {
                    fontFace: fonts.display,
                    fontSize: 20,
                    bold: true,
                    color: palette.textHeading,
                  },
                },
              ]
            : []),
        ],
        {
          x: sideBox.x + 0.16,
          y: cy + 0.08,
          w: sideBox.w - 0.32,
          h: ch - 0.16,
          valign: "middle",
          margin: 0,
          fit: "shrink",
          objectName: makeElName(c.id, "text"),
        },
      );
    });
  }
}

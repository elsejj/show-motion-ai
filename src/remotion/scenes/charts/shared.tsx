import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type {
  ChartAxisSide,
  ChartContent,
  ChartDataItem,
  ChartEvent,
  ChartReferenceLineTone,
  ChartScaleType,
  ChartSeries,
  ChartSeriesRenderAs,
  ChartValueFormat,
  VisualCue,
} from "../../../shared/ir/types";
import type { ThemeTokens } from "../../../shared/theme/tokens";

export function getCueFrame(
  cues: VisualCue[],
  action: "show" | "mark",
  targetId: string,
): number | null {
  const frames = cues
    .filter((c) => c.action === action && c.targetId === targetId)
    .map((c) => c.frame);
  return frames.length > 0 ? Math.min(...frames) : null;
}

export function computeSpringAt(
  frame: number,
  fps: number,
  triggerFrame: number,
  config = { damping: 16, stiffness: 140 },
): number {
  if (frame < triggerFrame) return 0;
  return spring({
    frame: frame - triggerFrame,
    fps,
    config,
  });
}

export function computeSeriesDrawProgress(
  frame: number,
  fps: number,
  triggerFrame: number,
  dataLen: number,
  drawDurationMs?: number,
): number {
  if (frame < triggerFrame) return 0;
  if (drawDurationMs !== undefined || dataLen > 12) {
    const durMs =
      drawDurationMs ?? Math.min(3600, Math.max(1200, dataLen * 25));
    const durFrames = Math.max(1, Math.round((durMs / 1000) * fps));
    return interpolate(frame - triggerFrame, [0, durFrames], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.cubic),
    });
  }
  return computeSpringAt(frame, fps, triggerFrame, {
    damping: 18,
    stiffness: 130,
  });
}

export function resolveComboSeriesRole(
  series: ChartSeries,
  index: number,
): { renderAs: ChartSeriesRenderAs; yAxis: ChartAxisSide } {
  return {
    renderAs: series.renderAs ?? (index === 0 ? "bar" : "line"),
    yAxis: series.yAxis ?? (index === 0 ? "left" : "right"),
  };
}

export function computeVisibleXTickIndices(
  count: number,
  maxTicks: number,
  priorityIndices?: Iterable<number>,
): Set<number> {
  const result = new Set<number>();
  if (count <= 0) return result;
  if (count <= maxTicks) {
    for (let i = 0; i < count; i++) result.add(i);
    return result;
  }

  const safeMax = Math.max(2, maxTicks);
  const minGap = Math.max(1, Math.floor((count / safeMax) * 0.45));

  const tryAdd = (idx: number, ignoreGap = false): boolean => {
    if (idx < 0 || idx >= count || result.has(idx)) return false;
    if (!ignoreGap) {
      for (const existing of result) {
        if (Math.abs(existing - idx) < minGap) return false;
      }
    }
    result.add(idx);
    return true;
  };

  // Always preserve start and end endpoints
  result.add(0);
  result.add(count - 1);

  // Add priority indices (events, highlighted/marked points) first
  if (priorityIndices) {
    for (const raw of priorityIndices) {
      if (result.size >= safeMax) break;
      const idx = Math.round(raw);
      tryAdd(idx, false);
    }
  }

  // Fill evenly spaced interior ticks respecting minGap
  const desiredInterior = safeMax - 2;
  for (let i = 1; i <= desiredInterior; i++) {
    if (result.size >= safeMax) break;
    const idx = Math.round((i / (desiredInterior + 1)) * (count - 1));
    tryAdd(idx, false);
  }

  return result;
}

export function resolveSeriesColor(
  series: ChartSeries,
  index: number,
  theme: ThemeTokens,
): string {
  if (series.tone === "primary") return theme.accentPrimary;
  if (series.tone === "secondary") return theme.accentSecondary;
  if (series.tone === "positive") return theme.accentPositive;
  if (series.tone === "negative") return theme.accentNegative;
  const fallback = [theme.accentPrimary, theme.accentSecondary, theme.accentPositive];
  return fallback[index % fallback.length]!;
}

export function getSlicePalette(theme: ThemeTokens): string[] {
  return [
    theme.accentPrimary,
    theme.accentSecondary,
    theme.accentPositive,
    theme.accentPrimaryLight,
    theme.accentSecondaryLight,
    theme.strokeEmphasis,
  ];
}

function formatTrimmed(val: number, decimals = 1): string {
  const rounded = Number(val.toFixed(decimals));
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function formatNumber(
  n: number,
  compact = false,
  valueFormat: ChartValueFormat = "auto",
): string {
  if (!Number.isFinite(n)) return "0";
  const abs = Math.abs(n);

  if (valueFormat === "percent") {
    const numStr = Number.isInteger(n)
      ? n.toLocaleString("en-US")
      : Number(n.toFixed(2)).toLocaleString("en-US", { maximumFractionDigits: 2 });
    return `${numStr}%`;
  }

  if (valueFormat === "wan") {
    if (abs >= 10_000) {
      return `${formatTrimmed(n / 10_000, 2)}万`;
    }
  } else if (valueFormat === "yi") {
    if (abs >= 100_000_000) {
      return `${formatTrimmed(n / 100_000_000, 2)}亿`;
    }
    if (abs >= 10_000) {
      return `${formatTrimmed(n / 10_000, 1)}万`;
    }
  } else if (valueFormat === "compact" || (valueFormat === "auto" && compact)) {
    if (valueFormat === "compact" && abs >= 1_000_000_000) {
      return `${formatTrimmed(n / 1_000_000_000, 1)}B`;
    }
    if (abs >= 1_000_000) {
      return `${formatTrimmed(n / 1_000_000, 1)}M`;
    }
    if (abs >= (valueFormat === "compact" ? 1_000 : 10_000)) {
      return `${formatTrimmed(n / 1_000, 1)}K`;
    }
  }

  if (Number.isInteger(n)) return n.toLocaleString("en-US");
  const rounded = Number(n.toFixed(2));
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function formatValueWithUnit(
  n: number,
  content: Pick<ChartContent, "unit" | "valueFormat">,
  compact = false,
): string {
  const fmt = content.valueFormat ?? "auto";
  const base = formatNumber(n, compact, fmt);
  if (!content.unit) return base;
  if (fmt === "percent" && content.unit.trim() === "%") return base;
  return `${base}${content.unit}`;
}

export function resolveReferenceLineColor(
  tone: ChartReferenceLineTone | undefined,
  theme: ThemeTokens,
): string {
  if (tone === "secondary") return theme.accentSecondary;
  if (tone === "positive") return theme.accentPositive;
  if (tone === "negative") return theme.accentNegative;
  return theme.accentPrimary;
}

export interface NiceScale {
  min: number;
  max: number;
  ticks: number[];
  isLog: boolean;
  valToRatio: (v: number) => number;
}

export function computeChartScale(
  values: number[],
  scaleType: ChartScaleType = "linear",
  targetTickCount = 5,
  forceIncludeZero = true,
): NiceScale {
  if (scaleType === "log") {
    const positives = values.filter((v) => Number.isFinite(v) && v > 0);
    const minVal = positives.length > 0 ? Math.min(...positives) : 1;
    const maxVal = positives.length > 0 ? Math.max(...positives) : 10;
    const minExp = Math.floor(Math.log10(minVal));
    let maxExp = Math.ceil(Math.log10(maxVal));
    if (maxExp <= minExp) {
      maxExp = minExp + 1;
    }
    const ticks: number[] = [];
    const spanExp = maxExp - minExp;
    for (let e = minExp; e <= maxExp; e++) {
      ticks.push(Number(Math.pow(10, e).toPrecision(10)));
      if (spanExp <= 2 && e < maxExp) {
        const mid = Number((2 * Math.pow(10, e)).toPrecision(10));
        const high = Number((5 * Math.pow(10, e)).toPrecision(10));
        ticks.push(mid, high);
      }
    }
    const min = Math.pow(10, minExp);
    const max = Math.pow(10, maxExp);
    return {
      min,
      max,
      ticks,
      isLog: true,
      valToRatio: (v: number) => {
        const clamped = Math.max(min, v);
        return (Math.log10(clamped) - minExp) / Math.max(1e-6, maxExp - minExp);
      },
    };
  }

  const finiteVals = values.filter((v) => Number.isFinite(v));
  let rawMin = forceIncludeZero
    ? Math.min(0, ...finiteVals)
    : finiteVals.length > 0
      ? Math.min(...finiteVals)
      : 0;
  let rawMax = forceIncludeZero
    ? Math.max(0, ...finiteVals)
    : finiteVals.length > 0
      ? Math.max(...finiteVals)
      : 10;
  if (rawMin === rawMax) {
    rawMax = rawMin === 0 ? 10 : rawMin + Math.abs(rawMin) * 0.2;
  }

  const range = rawMax - rawMin;
  const roughStep = range / Math.max(2, targetTickCount - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;

  const min = Math.floor(rawMin / step) * step;
  const max = Math.ceil(rawMax / step) * step;

  const ticks: number[] = [];
  const count = Math.min(8, Math.round((max - min) / step));
  for (let i = 0; i <= count; i++) {
    const val = Number((min + i * step).toFixed(6));
    ticks.push(val);
  }
  const span = Math.max(1e-6, max - min);
  return {
    min,
    max,
    ticks,
    isLog: false,
    valToRatio: (v: number) => (v - min) / span,
  };
}

export function describeDonutSlice(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  if (sweep <= 0.0005) return "";

  if (sweep >= Math.PI * 2 - 0.001) {
    const mid = startAngle + Math.PI;
    return [
      describeDonutSlice(cx, cy, innerR, outerR, startAngle, mid),
      describeDonutSlice(cx, cy, innerR, outerR, mid, startAngle + Math.PI * 2 - 0.001),
    ].join(" ");
  }

  const largeArc = sweep > Math.PI ? 1 : 0;
  const x1 = cx + outerR * Math.cos(startAngle);
  const y1 = cy + outerR * Math.sin(startAngle);
  const x2 = cx + outerR * Math.cos(endAngle);
  const y2 = cy + outerR * Math.sin(endAngle);

  const x3 = cx + innerR * Math.cos(endAngle);
  const y3 = cy + innerR * Math.sin(endAngle);
  const x4 = cx + innerR * Math.cos(startAngle);
  const y4 = cy + innerR * Math.sin(startAngle);

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR.toFixed(2)} ${outerR.toFixed(2)} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR.toFixed(2)} ${innerR.toFixed(2)} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export interface ItemAnimState {
  item: ChartDataItem;
  index: number;
  showProgress: number;
  markProgress: number;
  isEmphasized: boolean;
}

export interface CartesianRendererProps {
  content: ChartContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  isPortrait: boolean;
  hasInsights: boolean;
  seriesProgress: number[];
  items: ItemAnimState[];
  uid: string;
}

export function useChartAnimations(
  content: ChartContent,
  cues: VisualCue[],
): {
  seriesProgress: number[];
  items: ItemAnimState[];
} {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const hasAnySeriesShow = content.series.some(
    (s) => getCueFrame(cues, "show", s.id) !== null,
  );
  const nData = content.data.length;

  const seriesProgress = content.series.map((s, sIdx) => {
    const cueFrame = getCueFrame(cues, "show", s.id);
    const trigger =
      cueFrame !== null ? cueFrame : hasAnySeriesShow ? 4 : 4 + sIdx * 6;
    const isLineSeries =
      content.chartType === "line" ||
      (content.chartType === "combo" &&
        resolveComboSeriesRole(s, sIdx).renderAs === "line");
    if (isLineSeries) {
      return computeSeriesDrawProgress(
        frame,
        fps,
        trigger,
        nData,
        content.drawDurationMs,
      );
    }
    return computeSpringAt(frame, fps, trigger, { damping: 18, stiffness: 130 });
  });

  const isDense = nData > 20;
  const hasAnyDataShow = content.data.some(
    (d) => getCueFrame(cues, "show", d.id) !== null,
  );

  const items: ItemAnimState[] = content.data.map((item, index) => {
    const showCue = getCueFrame(cues, "show", item.id);
    let showProgress = 1;
    if (showCue !== null) {
      showProgress = computeSpringAt(frame, fps, showCue, {
        damping: 16,
        stiffness: 145,
      });
    } else if (!isDense) {
      const trigger = hasAnyDataShow ? 4 + index * 3 : 6 + index * 5;
      showProgress = computeSpringAt(frame, fps, trigger, {
        damping: 16,
        stiffness: 145,
      });
    }

    const markCue = item.emphasis
      ? getCueFrame(cues, "mark", item.emphasis.id)
      : null;
    const markProgress =
      markCue !== null
        ? computeSpringAt(frame, fps, markCue, { damping: 14, stiffness: 160 })
        : 0;

    return {
      item,
      index,
      showProgress,
      markProgress,
      isEmphasized: Boolean(item.highlighted) || markProgress > 0.05,
    };
  });

  return { seriesProgress, items };
}

export interface EventLinesOverlayProps {
  events: ChartEvent[] | undefined;
  cues: VisualCue[];
  nData: number;
  xForIndex: (idx: number) => number;
  padL: number;
  padR: number;
  vw: number;
  padT: number;
  plotH: number;
  lineProgress: number;
  theme: ThemeTokens;
}

export const EventLinesOverlay: React.FC<EventLinesOverlayProps> = ({
  events,
  cues,
  nData,
  xForIndex,
  padL,
  padR,
  vw,
  padT,
  plotH,
  lineProgress,
  theme,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (!events || events.length === 0) return null;

  const sorted = [...events]
    .filter((ev) => ev.index >= 0 && ev.index < nData)
    .sort((a, b) => a.index - b.index);

  let prevX = Number.NEGATIVE_INFINITY;
  let prevLane = 0;

  return (
    <g data-chart-events="true">
      {sorted.map((ev) => {
        const x = xForIndex(ev.index);
        const markCue = getCueFrame(cues, "mark", ev.id);
        let prog: number;
        if (markCue !== null) {
          prog = computeSpringAt(frame, fps, markCue, {
            damping: 14,
            stiffness: 160,
          });
        } else {
          const t = nData > 1 ? ev.index / (nData - 1) : 1;
          prog = interpolate(
            lineProgress,
            [Math.max(0, t - 0.04), Math.min(1, t + 0.04)],
            [0, 1],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          );
        }
        if (prog <= 0.02) return null;

        const color = resolveReferenceLineColor(ev.tone, theme);
        const lane = Math.abs(x - prevX) < 140 ? (prevLane === 0 ? 1 : 0) : 0;
        prevX = x;
        prevLane = lane;

        const approxCharW = Array.from(ev.label).reduce(
          (sum, ch) => sum + ((ch.codePointAt(0) ?? 0) <= 0x7f ? 7.2 : 12.2),
          0,
        );
        const pillW = Math.min(200, Math.max(54, Math.ceil(approxCharW + 18)));
        const pillH = 22;
        const clampedCx = Math.max(
          padL + pillW / 2,
          Math.min(vw - padR - pillW / 2, x),
        );
        const pillY = Math.max(6, padT - (lane === 0 ? 28 : 52));

        return (
          <g key={`ev-${ev.id}`} opacity={Math.min(1, prog)}>
            <line
              x1={x}
              y1={padT}
              x2={x}
              y2={padT + plotH}
              stroke={color}
              strokeWidth={markCue !== null ? 2 : 1.6}
              strokeDasharray="5 4"
              opacity={markCue !== null ? 0.92 : 0.72}
            />
            <rect
              x={clampedCx - pillW / 2}
              y={pillY}
              width={pillW}
              height={pillH}
              rx={11}
              fill={theme.bgElevated}
              stroke={color}
              strokeWidth={1.3}
            />
            <text
              x={clampedCx}
              y={pillY + 15}
              textAnchor="middle"
              fill={color}
              fontFamily={theme.fontMono}
              fontSize={11.5}
              fontWeight={700}
            >
              {ev.label}
            </text>
          </g>
        );
      })}
    </g>
  );
};

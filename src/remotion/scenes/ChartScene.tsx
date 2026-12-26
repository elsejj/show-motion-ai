import React, { useId } from "react";
import { evolvePath } from "@remotion/paths";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type {
  BrandKitConfig,
  ChartContent,
  ChartDataItem,
  ChartReferenceLineTone,
  ChartScaleType,
  ChartSeries,
  ChartValueFormat,
  VisualCue,
} from "../../shared/ir/types";
import { createSceneMetrics } from "../../shared/theme/scene-theme";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer, SceneHeader } from "./SceneContainer";

export interface ChartSceneProps {
  content: ChartContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
  brandKit?: BrandKitConfig;
}

function getCueFrame(
  cues: VisualCue[],
  action: "show" | "mark",
  targetId: string,
): number | null {
  const frames = cues
    .filter((c) => c.action === action && c.targetId === targetId)
    .map((c) => c.frame);
  return frames.length > 0 ? Math.min(...frames) : null;
}

function computeSpringAt(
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

function resolveSeriesColor(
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

function getSlicePalette(theme: ThemeTokens): string[] {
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

function formatNumber(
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

function formatValueWithUnit(
  n: number,
  content: ChartContent,
  compact = false,
): string {
  const fmt = content.valueFormat ?? "auto";
  const base = formatNumber(n, compact, fmt);
  if (!content.unit) return base;
  if (fmt === "percent" && content.unit.trim() === "%") return base;
  return `${base}${content.unit}`;
}

function resolveReferenceLineColor(
  tone: ChartReferenceLineTone | undefined,
  theme: ThemeTokens,
): string {
  if (tone === "secondary") return theme.accentSecondary;
  if (tone === "positive") return theme.accentPositive;
  if (tone === "negative") return theme.accentNegative;
  return theme.accentPrimary;
}

interface NiceScale {
  min: number;
  max: number;
  ticks: number[];
  isLog: boolean;
  valToRatio: (v: number) => number;
}

function computeChartScale(
  values: number[],
  scaleType: ChartScaleType = "linear",
  targetTickCount = 5,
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

  let rawMin = Math.min(0, ...values);
  let rawMax = Math.max(0, ...values);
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

function describeDonutSlice(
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

interface ItemAnimState {
  item: ChartDataItem;
  index: number;
  showProgress: number;
  markProgress: number;
  isEmphasized: boolean;
}

function useChartAnimations(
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
  const seriesProgress = content.series.map((s, sIdx) => {
    const cueFrame = getCueFrame(cues, "show", s.id);
    const trigger =
      cueFrame !== null ? cueFrame : hasAnySeriesShow ? 4 : 4 + sIdx * 6;
    return computeSpringAt(frame, fps, trigger, { damping: 18, stiffness: 130 });
  });

  const hasAnyDataShow = content.data.some(
    (d) => getCueFrame(cues, "show", d.id) !== null,
  );
  const items: ItemAnimState[] = content.data.map((item, index) => {
    const showCue = getCueFrame(cues, "show", item.id);
    const trigger =
      showCue !== null
        ? showCue
        : hasAnyDataShow
          ? 4 + index * 3
          : 6 + index * 5;
    const showProgress = computeSpringAt(frame, fps, trigger, {
      damping: 16,
      stiffness: 145,
    });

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

interface CartesianRendererProps {
  content: ChartContent;
  theme: ThemeTokens;
  isPortrait: boolean;
  hasInsights: boolean;
  seriesProgress: number[];
  items: ItemAnimState[];
  uid: string;
}

const BarChartSvg: React.FC<CartesianRendererProps> = ({
  content,
  theme,
  isPortrait,
  hasInsights,
  seriesProgress,
  items,
}) => {
  const vw = isPortrait ? 680 : hasInsights ? 760 : 1020;
  const vh = isPortrait ? (hasInsights ? 680 : 780) : 470;
  const rotateLabels = isPortrait || content.data.length > 5;

  const padL = 82;
  const padR = 28;
  const padT = 44;
  const padB = rotateLabels ? 104 : 62;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const allValues = [
    ...content.data.flatMap((d) => d.values),
    ...(content.referenceLine ? [content.referenceLine.value] : []),
  ];
  const scale = computeChartScale(allValues, content.scaleType ?? "linear", 5);
  const valToY = (v: number) => padT + (1 - scale.valToRatio(v)) * plotH;
  const zeroY = scale.isLog ? padT + plotH : valToY(0);
  const valueFmt = content.valueFormat ?? "auto";

  const nData = content.data.length;
  const nSeries = content.series.length;
  const catW = plotW / Math.max(1, nData);
  const barGap = nSeries > 1 ? 6 : 0;
  const maxGroupW = Math.min(catW * 0.72, nSeries * 72 + (nSeries - 1) * barGap);
  const barW = Math.max(12, (maxGroupW - (nSeries - 1) * barGap) / nSeries);
  const actualGroupW = barW * nSeries + (nSeries - 1) * barGap;
  const showAllBarValues = barW >= 24 || (nData <= 5 && nSeries <= 2);

  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block" }}
    >
      {/* Horizontal Grid Lines & Y-Axis Labels */}
      {scale.ticks.map((tick) => {
        const y = valToY(tick);
        const isZero = Math.abs(tick) < 1e-6;
        return (
          <g key={`y-${tick}`}>
            <line
              x1={padL}
              y1={y}
              x2={vw - padR}
              y2={y}
              stroke={isZero ? theme.borderStrong : theme.borderSubtle}
              strokeWidth={isZero ? 1.5 : 1}
              strokeDasharray={isZero ? undefined : "4 5"}
            />
            <text
              x={padL - 12}
              y={y + 5}
              textAnchor="end"
              fill={theme.textMuted}
              fontFamily={theme.fontMono}
              fontSize={14}
            >
              {formatNumber(tick, valueFmt === "auto", valueFmt)}
            </text>
          </g>
        );
      })}

      {/* Bars per Category */}
      {items.map(({ item, index, showProgress, markProgress, isEmphasized }) => {
        const cx = padL + catW * (index + 0.5);
        const groupStart = cx - actualGroupW / 2;
        const labelY = padT + plotH + (rotateLabels ? 20 : 28);

        return (
          <g key={item.id}>
            {/* Subtle highlight column on emphasized/marked category */}
            {(item.highlighted || markProgress > 0) && (
              <rect
                x={cx - actualGroupW / 2 - 10}
                y={padT - 8}
                width={actualGroupW + 20}
                height={plotH + 16}
                rx={10}
                fill={theme.highlightFill}
                opacity={item.highlighted ? 0.35 + 0.45 * markProgress : 0.75 * markProgress}
              />
            )}

            {content.series.map((s, sIdx) => {
              const rawVal = item.values[sIdx] ?? 0;
              const prog = Math.min(seriesProgress[sIdx] ?? 1, showProgress);
              const targetY = valToY(rawVal);
              const fullH = Math.abs(targetY - zeroY);
              const curH = fullH * prog;
              const barY = rawVal >= 0 ? zeroY - curH : zeroY;
              const bx = groupStart + sIdx * (barW + barGap);
              const color =
                content.colorBySign && content.series.length === 1
                  ? rawVal >= 0
                    ? theme.accentPositive
                    : theme.accentNegative
                  : resolveSeriesColor(s, sIdx, theme);
              const scalePop = markProgress > 0 ? 1 + 0.04 * markProgress : 1;
              const showValueLabel =
                prog > 0.25 && (showAllBarValues || isEmphasized);

              return (
                <g
                  key={`${item.id}-${s.id}`}
                  transform={
                    scalePop !== 1
                      ? `translate(${bx + barW / 2}, ${zeroY}) scale(${scalePop}) translate(${-(bx + barW / 2)}, ${-zeroY})`
                      : undefined
                  }
                >
                  <rect
                    x={bx}
                    y={barY}
                    width={barW}
                    height={Math.max(0, curH)}
                    rx={Math.min(6, barW / 4)}
                    fill={color}
                    fillOpacity={isEmphasized ? 1 : 0.88}
                    stroke={markProgress > 0.1 ? theme.textHeading : "none"}
                    strokeWidth={markProgress > 0.1 ? 2 * markProgress : 0}
                  />
                  {showValueLabel && (
                    <text
                      x={bx + barW / 2}
                      y={rawVal >= 0 ? barY - 8 : barY + curH + 18}
                      textAnchor="middle"
                      fill={isEmphasized ? theme.textHeading : theme.textPrimary}
                      fontFamily={theme.fontMono}
                      fontSize={nSeries > 1 ? 12 : 14}
                      fontWeight={isEmphasized ? 700 : 600}
                      opacity={interpolate(prog, [0.25, 0.85], [0, 1], {
                        extrapolateLeft: "clamp",
                        extrapolateRight: "clamp",
                      })}
                    >
                      {nSeries === 1
                        ? formatValueWithUnit(rawVal, content, false)
                        : formatNumber(rawVal, true, valueFmt)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Category Annotation Pill when marked or highlighted */}
            {item.annotation && (item.highlighted || markProgress > 0.2) && (
              <g
                opacity={item.highlighted ? 1 : markProgress}
                transform={`translate(${cx}, ${padT - 14})`}
              >
                <rect
                  x={-Math.min(90, item.annotation.length * 7 + 16)}
                  y={-18}
                  width={Math.min(180, item.annotation.length * 14 + 32)}
                  height={24}
                  rx={12}
                  fill={theme.bgElevated}
                  stroke={theme.accentPrimary}
                  strokeWidth={1.2}
                />
                <text
                  x={0}
                  y={-2}
                  textAnchor="middle"
                  fill={theme.accentPrimaryLight}
                  fontFamily={theme.fontMono}
                  fontSize={12}
                  fontWeight={600}
                >
                  {item.annotation}
                </text>
              </g>
            )}

            {/* X-Axis Category Label */}
            <text
              x={cx}
              y={labelY}
              textAnchor={rotateLabels ? "end" : "middle"}
              transform={
                rotateLabels ? `rotate(-24 ${cx} ${labelY})` : undefined
              }
              fill={isEmphasized ? theme.textHeading : theme.textSecondary}
              fontFamily={theme.fontBody}
              fontSize={rotateLabels ? 14 : 15}
              fontWeight={isEmphasized ? 700 : 500}
            >
              {item.label}
            </text>
          </g>
        );
      })}

      {/* Reference / Baseline Line */}
      {content.referenceLine && (() => {
        const ref = content.referenceLine;
        const refY = valToY(ref.value);
        const refColor = resolveReferenceLineColor(ref.tone, theme);
        const labelText = ref.label
          ? `${ref.label} (${formatValueWithUnit(ref.value, content, false)})`
          : formatValueWithUnit(ref.value, content, false);
        const pillW = Math.min(240, labelText.length * 10 + 20);
        return (
          <g>
            <line
              x1={padL}
              y1={refY}
              x2={vw - padR}
              y2={refY}
              stroke={refColor}
              strokeWidth={2}
              strokeDasharray="7 5"
            />
            <rect
              x={vw - padR - pillW - 6}
              y={Math.max(padT + 2, refY - 24)}
              width={pillW}
              height={20}
              rx={10}
              fill={theme.bgElevated}
              stroke={refColor}
              strokeWidth={1.2}
            />
            <text
              x={vw - padR - pillW / 2 - 6}
              y={Math.max(padT + 16, refY - 10)}
              textAnchor="middle"
              fill={refColor}
              fontFamily={theme.fontMono}
              fontSize={11.5}
              fontWeight={700}
            >
              {labelText}
            </text>
          </g>
        );
      })()}
    </svg>
  );
};

const LineChartSvg: React.FC<CartesianRendererProps> = ({
  content,
  theme,
  isPortrait,
  hasInsights,
  seriesProgress,
  items,
  uid,
}) => {
  const vw = isPortrait ? 680 : hasInsights ? 760 : 1020;
  const vh = isPortrait ? (hasInsights ? 680 : 780) : 470;
  const rotateLabels = isPortrait || content.data.length > 5;

  const padL = 82;
  const padR = 36;
  const padT = 48;
  const padB = rotateLabels ? 104 : 62;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const allValues = [
    ...content.data.flatMap((d) => d.values),
    ...(content.referenceLine ? [content.referenceLine.value] : []),
  ];
  const scale = computeChartScale(allValues, content.scaleType ?? "linear", 5);
  const valToY = (v: number) => padT + (1 - scale.valToRatio(v)) * plotH;
  const baselineY = scale.isLog
    ? padT + plotH
    : valToY(Math.max(scale.min, Math.min(scale.max, 0)));
  const valueFmt = content.valueFormat ?? "auto";

  const nData = content.data.length;
  const xForIndex = (idx: number) =>
    nData <= 1 ? padL + plotW / 2 : padL + (idx / (nData - 1)) * plotW;

  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block" }}
    >
      <defs>
        {content.series.map((s, sIdx) => {
          const color = resolveSeriesColor(s, sIdx, theme);
          const prog = seriesProgress[sIdx] ?? 1;
          return (
            <React.Fragment key={`defs-${s.id}`}>
              <linearGradient
                id={`${uid}-area-${sIdx}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={color} stopOpacity={0.01} />
              </linearGradient>
              <clipPath id={`${uid}-clip-${sIdx}`}>
                <rect
                  x={padL - 8}
                  y={0}
                  width={(plotW + 16) * prog}
                  height={vh}
                />
              </clipPath>
            </React.Fragment>
          );
        })}
      </defs>

      {/* Horizontal Grid Lines & Y-Axis Labels */}
      {scale.ticks.map((tick) => {
        const y = valToY(tick);
        const isZero = Math.abs(tick) < 1e-6;
        return (
          <g key={`y-${tick}`}>
            <line
              x1={padL}
              y1={y}
              x2={vw - padR}
              y2={y}
              stroke={isZero ? theme.borderStrong : theme.borderSubtle}
              strokeWidth={isZero ? 1.5 : 1}
              strokeDasharray={isZero ? undefined : "4 5"}
            />
            <text
              x={padL - 12}
              y={y + 5}
              textAnchor="end"
              fill={theme.textMuted}
              fontFamily={theme.fontMono}
              fontSize={14}
            >
              {formatNumber(tick, valueFmt === "auto", valueFmt)}
            </text>
          </g>
        );
      })}

      {/* Vertical guide lines & X-axis labels */}
      {items.map(({ item, index, markProgress, isEmphasized }) => {
        const x = xForIndex(index);
        const labelY = padT + plotH + (rotateLabels ? 20 : 28);
        return (
          <g key={`x-${item.id}`}>
            {(item.highlighted || markProgress > 0) && (
              <line
                x1={x}
                y1={padT}
                x2={x}
                y2={padT + plotH}
                stroke={theme.accentPrimary}
                strokeWidth={1.5}
                strokeDasharray="4 4"
                opacity={item.highlighted ? 0.45 + 0.4 * markProgress : 0.8 * markProgress}
              />
            )}
            <text
              x={x}
              y={labelY}
              textAnchor={rotateLabels ? "end" : "middle"}
              transform={
                rotateLabels ? `rotate(-24 ${x} ${labelY})` : undefined
              }
              fill={isEmphasized ? theme.textHeading : theme.textSecondary}
              fontFamily={theme.fontBody}
              fontSize={rotateLabels ? 14 : 15}
              fontWeight={isEmphasized ? 700 : 500}
            >
              {item.label}
            </text>
          </g>
        );
      })}

      {/* Reference / Baseline Line */}
      {content.referenceLine && (() => {
        const ref = content.referenceLine;
        const refY = valToY(ref.value);
        const refColor = resolveReferenceLineColor(ref.tone, theme);
        const labelText = ref.label
          ? `${ref.label} (${formatValueWithUnit(ref.value, content, false)})`
          : formatValueWithUnit(ref.value, content, false);
        const pillW = Math.min(240, labelText.length * 10 + 20);
        return (
          <g>
            <line
              x1={padL}
              y1={refY}
              x2={vw - padR}
              y2={refY}
              stroke={refColor}
              strokeWidth={2}
              strokeDasharray="7 5"
            />
            <rect
              x={vw - padR - pillW - 6}
              y={Math.max(padT + 2, refY - 24)}
              width={pillW}
              height={20}
              rx={10}
              fill={theme.bgElevated}
              stroke={refColor}
              strokeWidth={1.2}
            />
            <text
              x={vw - padR - pillW / 2 - 6}
              y={Math.max(padT + 16, refY - 10)}
              textAnchor="middle"
              fill={refColor}
              fontFamily={theme.fontMono}
              fontSize={11.5}
              fontWeight={700}
            >
              {labelText}
            </text>
          </g>
        );
      })()}

      {/* Series Paths & Points */}
      {content.series.map((s, sIdx) => {
        const color = resolveSeriesColor(s, sIdx, theme);
        const prog = seriesProgress[sIdx] ?? 1;
        const pts = items.map(({ item, index, showProgress, markProgress, isEmphasized }) => ({
          x: xForIndex(index),
          y: valToY(item.values[sIdx] ?? 0),
          val: item.values[sIdx] ?? 0,
          item,
          index,
          showProgress,
          markProgress,
          isEmphasized,
        }));

        const pathD = pts
          .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
          .join(" ");
        const evolved = evolvePath(Math.max(0.0001, Math.min(1, prog)), pathD);
        const areaD =
          pts.length >= 2
            ? `${pathD} L ${pts[pts.length - 1]!.x.toFixed(2)} ${baselineY.toFixed(2)} L ${pts[0]!.x.toFixed(2)} ${baselineY.toFixed(2)} Z`
            : "";

        return (
          <g key={`series-${s.id}`}>
            {areaD && content.series.length <= 2 && (
              <path
                d={areaD}
                fill={`url(#${uid}-area-${sIdx})`}
                clipPath={`url(#${uid}-clip-${sIdx})`}
                opacity={prog}
              />
            )}
            {prog > 0.01 && (
              <path
                d={pathD}
                fill="none"
                stroke={color}
                strokeWidth={3.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={evolved.strokeDasharray}
                strokeDashoffset={evolved.strokeDashoffset}
              />
            )}

            {/* Data Points */}
            {pts.map((p) => {
              const t = nData > 1 ? p.index / (nData - 1) : 1;
              const lineReached = interpolate(
                prog,
                [Math.max(0, t - 0.08), Math.min(1, t + 0.05)],
                [0, 1],
                { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
              );
              const dotProg = Math.min(p.showProgress, lineReached);
              if (dotProg <= 0.02) return null;

              const baseR = p.isEmphasized ? 7 : 5.5;
              const pulseR = baseR + 10 * p.markProgress;

              return (
                <g key={`pt-${s.id}-${p.item.id}`}>
                  {p.markProgress > 0 && (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={pulseR}
                      fill={color}
                      opacity={0.28 * p.markProgress}
                    />
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={baseR * dotProg}
                    fill={theme.bgSurface}
                    stroke={color}
                    strokeWidth={3}
                  />
                  {(content.series.length === 1 || p.isEmphasized) && (
                    <text
                      x={p.x}
                      y={p.y - 14}
                      textAnchor="middle"
                      fill={p.isEmphasized ? theme.textHeading : theme.textPrimary}
                      fontFamily={theme.fontMono}
                      fontSize={13}
                      fontWeight={p.isEmphasized ? 700 : 600}
                      opacity={dotProg}
                    >
                      {content.series.length === 1
                        ? formatValueWithUnit(p.val, content, false)
                        : formatNumber(p.val, true, valueFmt)}
                    </text>
                  )}
                  {sIdx === 0 &&
                    p.item.annotation &&
                    (p.item.highlighted || p.markProgress > 0.2) && (
                      <g
                        opacity={p.item.highlighted ? 1 : p.markProgress}
                        transform={`translate(${p.x}, ${Math.max(padT + 10, p.y - 38)})`}
                      >
                        <rect
                          x={-Math.min(86, p.item.annotation.length * 7 + 14)}
                          y={-18}
                          width={Math.min(172, p.item.annotation.length * 14 + 28)}
                          height={22}
                          rx={11}
                          fill={theme.bgElevated}
                          stroke={color}
                          strokeWidth={1.2}
                        />
                        <text
                          x={0}
                          y={-3}
                          textAnchor="middle"
                          fill={theme.textHeading}
                          fontFamily={theme.fontMono}
                          fontSize={11.5}
                          fontWeight={600}
                        >
                          {p.item.annotation}
                        </text>
                      </g>
                    )}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
};

const PieChartView: React.FC<{
  content: ChartContent;
  theme: ThemeTokens;
  isPortrait: boolean;
  scale: number;
  seriesProgress: number[];
  items: ItemAnimState[];
}> = ({ content, theme, isPortrait, scale, seriesProgress, items }) => {
  const s = (v: number) => Math.round(v * scale);
  const palette = getSlicePalette(theme);
  const sweepProg = seriesProgress[0] ?? 1;

  const rawValues = items.map((st) => Math.max(0, st.item.values[0] ?? 0));
  const total = rawValues.reduce((acc, v) => acc + v, 0);
  const safeTotal = total > 0 ? total : 1;

  let cursorAngle = -Math.PI / 2;
  const slices = items.map((st, idx) => {
    const val = rawValues[idx] ?? 0;
    const share = val / safeTotal;
    const angleSpan = share * Math.PI * 2;
    const startAngle = cursorAngle;
    const endAngle = cursorAngle + angleSpan;
    cursorAngle = endAngle;
    return {
      ...st,
      val,
      share,
      startAngle,
      endAngle,
      color: palette[idx % palette.length]!,
    };
  });

  const activeMarked =
    slices.find((sl) => sl.markProgress > 0.15) ??
    slices.find((sl) => sl.item.highlighted);

  const svgSize = 400;
  const cx = svgSize / 2;
  const cy = svgSize / 2;
  const outerR = 160;
  const innerR = 88;

  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: "grid",
        gridTemplateColumns: isPortrait ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1.05fr)",
        gridTemplateRows: isPortrait ? "minmax(0, 1fr) auto" : "minmax(0, 1fr)",
        alignItems: "center",
        gap: s(isPortrait ? 16 : 28),
      }}
    >
      {/* Donut SVG */}
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 0,
        }}
      >
        <svg
          viewBox={`0 0 ${svgSize} ${svgSize}`}
          style={{
            width: isPortrait ? "100%" : "100%",
            height: isPortrait ? "100%" : "100%",
            maxHeight: isPortrait ? s(620) : s(440),
            maxWidth: isPortrait ? s(620) : s(440),
            overflow: "visible",
          }}
        >
          {/* Subtle track ring */}
          <circle
            cx={cx}
            cy={cy}
            r={(outerR + innerR) / 2}
            fill="none"
            stroke={theme.bgElevated}
            strokeWidth={outerR - innerR}
          />

          {slices.map((sl) => {
            const maxVisibleAngle = -Math.PI / 2 + Math.PI * 2 * sweepProg;
            const visibleStart = sl.startAngle;
            const visibleEnd = Math.min(sl.endAngle, maxVisibleAngle);
            if (visibleEnd <= visibleStart + 0.002) return null;

            const midAngle = (sl.startAngle + sl.endAngle) / 2;
            const explode =
              (sl.item.highlighted ? 6 : 0) + 12 * sl.markProgress;
            const dx = Math.cos(midAngle) * explode;
            const dy = Math.sin(midAngle) * explode;
            const d = describeDonutSlice(
              cx,
              cy,
              innerR,
              outerR,
              visibleStart,
              visibleEnd,
            );

            return (
              <path
                key={sl.item.id}
                d={d}
                transform={`translate(${dx.toFixed(2)}, ${dy.toFixed(2)})`}
                fill={sl.color}
                fillOpacity={0.65 + 0.35 * sl.showProgress}
                stroke={sl.markProgress > 0.1 ? theme.textHeading : theme.bgSurface}
                strokeWidth={sl.markProgress > 0.1 ? 3 : 2}
              />
            );
          })}

          {/* Center Callout */}
          <text
            x={cx}
            y={cy - 14}
            textAnchor="middle"
            fill={theme.textMuted}
            fontFamily={theme.fontMono}
            fontSize={14}
            letterSpacing="0.08em"
          >
            {activeMarked ? activeMarked.item.label : "TOTAL"}
          </text>
          <text
            x={cx}
            y={cy + 20}
            textAnchor="middle"
            fill={theme.textHeading}
            fontFamily={theme.fontDisplay}
            fontSize={34}
            fontWeight={800}
          >
            {activeMarked
              ? `${(activeMarked.share * 100).toFixed(1)}%`
              : formatValueWithUnit(total, content)}
          </text>
          {activeMarked && (
            <text
              x={cx}
              y={cy + 44}
              textAnchor="middle"
              fill={theme.textSecondary}
              fontFamily={theme.fontMono}
              fontSize={14}
            >
              {formatValueWithUnit(activeMarked.val, content)}
            </text>
          )}
        </svg>
      </div>

      {/* Structured Legend Rows */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: isPortrait && slices.length >= 4 ? "1fr 1fr" : "1fr",
          gap: s(10),
          minWidth: 0,
        }}
      >
        {slices.map((sl) => {
          const highlighted = sl.isEmphasized;
          return (
            <div
              key={`legend-${sl.item.id}`}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: s(12),
                padding: `${s(10)}px ${s(14)}px`,
                borderRadius: s(10),
                backgroundColor: highlighted ? theme.bgElevated : "transparent",
                border: `1px solid ${highlighted ? sl.color : theme.borderSubtle}`,
                opacity: 0.3 + 0.7 * sl.showProgress,
                transform:
                  sl.markProgress > 0
                    ? `scale(${1 + 0.025 * sl.markProgress})`
                    : undefined,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: s(10), minWidth: 0 }}>
                <span
                  style={{
                    width: s(12),
                    height: s(12),
                    borderRadius: 4,
                    backgroundColor: sl.color,
                    flexShrink: 0,
                  }}
                />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: s(isPortrait ? 20 : 18),
                      fontWeight: highlighted ? 700 : 600,
                      color: theme.textPrimary,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {sl.item.label}
                  </div>
                  {sl.item.annotation && (
                    <div
                      style={{
                        fontSize: s(13),
                        color: theme.textMuted,
                        fontFamily: theme.fontMono,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {sl.item.annotation}
                    </div>
                  )}
                </div>
              </div>
              <div
                style={{
                  textAlign: "right",
                  fontFamily: theme.fontMono,
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    fontSize: s(isPortrait ? 20 : 18),
                    fontWeight: 700,
                    color: theme.textHeading,
                  }}
                >
                  {(sl.share * 100).toFixed(1)}%
                </div>
                <div style={{ fontSize: s(13), color: theme.textMuted }}>
                  {formatValueWithUnit(sl.val, content)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const FunnelChartSvg: React.FC<{
  content: ChartContent;
  theme: ThemeTokens;
  isPortrait: boolean;
  hasInsights: boolean;
  items: ItemAnimState[];
}> = ({ content, theme, isPortrait, hasInsights, items }) => {
  const vw = isPortrait ? 680 : hasInsights ? 760 : 980;
  const vh = isPortrait ? (hasInsights ? 680 : 780) : 470;
  const palette = getSlicePalette(theme);

  const n = items.length;
  const padT = 24;
  const padB = 24;
  const rowGap = isPortrait ? 14 : 10;
  const availH = vh - padT - padB - rowGap * Math.max(0, n - 1);
  const rowH = Math.max(46, Math.min(isPortrait ? 108 : 82, availH / Math.max(1, n)));
  const totalBlockH = rowH * n + rowGap * Math.max(0, n - 1);
  const startY = (vh - totalBlockH) / 2;

  const leftColW = isPortrait ? 145 : 195;
  const rightColW = isPortrait ? 155 : 210;
  const maxFunnelW = Math.max(180, vw - leftColW - rightColW - 36);
  const cx = leftColW + 18 + maxFunnelW / 2;

  const values = items.map((it) => Math.max(0, it.item.values[0] ?? 0));
  const topVal = Math.max(1e-6, values[0] ?? 1);
  const maxVal = Math.max(1e-6, ...values);

  const widthForVal = (val: number) => {
    const ratio = Math.max(0, Math.min(1, val / maxVal));
    return maxFunnelW * (0.28 + 0.72 * ratio);
  };

  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block" }}
    >
      {items.map(({ item, index, showProgress, markProgress, isEmphasized }) => {
        const val = values[index] ?? 0;
        const prevVal = index > 0 ? (values[index - 1] ?? 0) : val;
        const nextVal = index < n - 1 ? (values[index + 1] ?? val) : val * 0.82;

        const wTop = widthForVal(val) * Math.max(0.05, showProgress);
        const wBot =
          (index < n - 1
            ? (widthForVal(val) + widthForVal(nextVal)) / 2
            : widthForVal(val) * 0.86) * Math.max(0.05, showProgress);

        const y = startY + index * (rowH + rowGap);
        const color = palette[index % palette.length]!;
        const stepConv =
          index === 0
            ? "100%"
            : prevVal > 0
              ? `${((val / prevVal) * 100).toFixed(1)}% 转化`
              : "—";
        const overallConv =
          index === 0 ? "基准" : `总留存 ${((val / topVal) * 100).toFixed(1)}%`;

        const pts = [
          `${(cx - wTop / 2).toFixed(2)},${y.toFixed(2)}`,
          `${(cx + wTop / 2).toFixed(2)},${y.toFixed(2)}`,
          `${(cx + wBot / 2).toFixed(2)},${(y + rowH).toFixed(2)}`,
          `${(cx - wBot / 2).toFixed(2)},${(y + rowH).toFixed(2)}`,
        ].join(" ");

        return (
          <g key={item.id} opacity={showProgress}>
            {/* Left Stage Label */}
            <text
              x={leftColW}
              y={y + rowH / 2 + 5}
              textAnchor="end"
              fill={isEmphasized ? theme.textHeading : theme.textPrimary}
              fontFamily={theme.fontBody}
              fontSize={isPortrait ? 15 : 16}
              fontWeight={isEmphasized ? 700 : 600}
            >
              {item.label}
            </text>

            {/* Trapezoid Stage */}
            <polygon
              points={pts}
              fill={color}
              fillOpacity={isEmphasized ? 0.96 : 0.82}
              stroke={markProgress > 0.1 ? theme.textHeading : theme.bgSurface}
              strokeWidth={markProgress > 0.1 ? 3 : 1.5}
            />

            {/* Value Inside Stage */}
            <text
              x={cx}
              y={y + rowH / 2 + 6}
              textAnchor="middle"
              fill={theme.isDark ? "#031427" : "#FFFFFF"}
              fontFamily={theme.fontDisplay}
              fontSize={isPortrait ? 18 : 20}
              fontWeight={800}
            >
              {formatValueWithUnit(val, content)}
            </text>

            {/* Right Conversion Rate + Annotation */}
            <text
              x={cx + maxFunnelW / 2 + 20}
              y={y + rowH / 2 - (item.annotation || index > 0 ? 3 : -5)}
              textAnchor="start"
              fill={isEmphasized ? theme.accentPrimaryLight : theme.textHeading}
              fontFamily={theme.fontMono}
              fontSize={14}
              fontWeight={700}
            >
              {stepConv}
            </text>
            {(index > 0 || item.annotation) && (
              <text
                x={cx + maxFunnelW / 2 + 20}
                y={y + rowH / 2 + 16}
                textAnchor="start"
                fill={theme.textMuted}
                fontFamily={theme.fontMono}
                fontSize={12.5}
              >
                {item.annotation ? item.annotation : overallConv}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};

export const ChartScene: React.FC<ChartSceneProps> = ({
  content,
  cues,
  theme,
  width,
  height,
  burnCaptions,
  sceneIndex,
  totalScenes,
  deckTitle,
  brandKit,
}) => {
  const uid = useId().replace(/:/g, "_");
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const ct = theme.sceneTheme.ChartScene;
  const { seriesProgress, items } = useChartAnimations(content, cues);

  const insights = content.insights ?? [];
  const hasInsights = insights.length > 0;
  const showLegend =
    (content.chartType === "bar" || content.chartType === "line") &&
    content.series.length > 0;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge ?? "Data Chart"}
      templateTag=""
      footerTag={content.sourceNote ?? ""}
      bgPattern="grid"
      glowVariant="chart"
      brandKit={brandKit}
    >
      <SceneHeader
        title={content.title}
        subtitle={content.subtitle}
        theme={theme}
        scale={scale}
        isPortrait={isPortrait}
        rightSlot={
          content.unit ? (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: `${s(6)}px ${s(12)}px`,
                borderRadius: s(8),
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.borderSubtle}`,
                fontFamily: theme.fontMono,
                fontSize: s(isPortrait ? 18 : 16),
                color: theme.textSecondary,
              }}
            >
              UNIT: {content.unit}
            </div>
          ) : undefined
        }
      />

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "grid",
          gridTemplateColumns:
            !isPortrait && hasInsights
              ? `minmax(0, 1fr) ${s(ct.insightCard.width)}px`
              : "minmax(0, 1fr)",
          gridTemplateRows:
            isPortrait && hasInsights ? "minmax(0, 1fr) auto" : "minmax(0, 1fr)",
          gap: s(ct.card.gap),
        }}
      >
        {/* Main Chart Card */}
        <div
          style={{
            minHeight: 0,
            minWidth: 0,
            backgroundColor: theme.bgSurface,
            border: `1px solid ${theme.borderSubtle}`,
            borderRadius: s(ct.card.borderRadius),
            padding: s(ct.card.padding),
            boxShadow: ct.card.shadow,
            display: "flex",
            flexDirection: "column",
            gap: s(12),
          }}
        >
          {(showLegend || content.sourceNote) && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: s(12),
                flexWrap: "wrap",
                flexShrink: 0,
              }}
            >
              {showLegend ? (
                <div style={{ display: "flex", alignItems: "center", gap: s(16), flexWrap: "wrap" }}>
                  {content.series.map((ser, sIdx) => {
                    const useSignSwatches =
                      content.chartType === "bar" &&
                      Boolean(content.colorBySign) &&
                      content.series.length === 1;
                    const color = resolveSeriesColor(ser, sIdx, theme);
                    const prog = seriesProgress[sIdx] ?? 1;
                    return (
                      <div
                        key={ser.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: s(8),
                          opacity: 0.25 + 0.75 * prog,
                          fontSize: s(isPortrait ? 18 : 16),
                          fontWeight: 600,
                          color: theme.textPrimary,
                        }}
                      >
                        {useSignSwatches ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 2,
                              flexShrink: 0,
                            }}
                          >
                            <span
                              style={{
                                width: s(9),
                                height: s(11),
                                borderRadius: 2,
                                backgroundColor: theme.accentPositive,
                              }}
                            />
                            <span
                              style={{
                                width: s(9),
                                height: s(11),
                                borderRadius: 2,
                                backgroundColor: theme.accentNegative,
                              }}
                            />
                          </span>
                        ) : (
                          <span
                            style={{
                              width: s(11),
                              height: s(11),
                              borderRadius: 3,
                              backgroundColor: color,
                              flexShrink: 0,
                            }}
                          />
                        )}
                        <span>{ser.name}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <span />
              )}

              {content.sourceNote && (
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: s(isPortrait ? 16 : 14),
                    color: theme.textMuted,
                  }}
                >
                  {content.sourceNote}
                </span>
              )}
            </div>
          )}

          <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex" }}>
            {content.chartType === "bar" && (
              <BarChartSvg
                content={content}
                theme={theme}
                isPortrait={isPortrait}
                hasInsights={hasInsights}
                seriesProgress={seriesProgress}
                items={items}
                uid={uid}
              />
            )}
            {content.chartType === "line" && (
              <LineChartSvg
                content={content}
                theme={theme}
                isPortrait={isPortrait}
                hasInsights={hasInsights}
                seriesProgress={seriesProgress}
                items={items}
                uid={uid}
              />
            )}
            {content.chartType === "pie" && (
              <PieChartView
                content={content}
                theme={theme}
                isPortrait={isPortrait}
                scale={scale}
                seriesProgress={seriesProgress}
                items={items}
              />
            )}
            {content.chartType === "funnel" && (
              <FunnelChartSvg
                content={content}
                theme={theme}
                isPortrait={isPortrait}
                hasInsights={hasInsights}
                items={items}
              />
            )}
          </div>
        </div>

        {/* Optional Key Insights Strip/Sidebar */}
        {hasInsights && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: isPortrait
                ? `repeat(${insights.length}, minmax(0, 1fr))`
                : "1fr",
              gap: s(14),
              alignContent: isPortrait ? "stretch" : "center",
              minHeight: 0,
            }}
          >
            {insights.map((ins, idx) => (
              <RevealSlot key={ins.id} id={ins.id} cues={cues}>
                <EmphasisWrapper
                  emphasis={ins.emphasis}
                  cues={cues}
                  theme={theme}
                  style={{
                    height: "100%",
                    backgroundColor: theme.bgSurface,
                    border: `1px solid ${idx === 0 ? theme.borderStrong : theme.borderSubtle}`,
                    borderRadius: s(ct.insightCard.borderRadius),
                    padding: s(ct.insightCard.padding),
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    gap: s(8),
                  }}
                >
                  <span
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: s(ct.insightCard.labelFontSize),
                      color: idx === 0 ? theme.accentPrimaryLight : theme.textSecondary,
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                    }}
                  >
                    {ins.label}
                  </span>
                  <FitText
                    text={ins.value}
                    baseFontSize={s(ct.insightCard.valueFontSize)}
                    maxWeightedLength={16}
                    maxLines={2}
                    lineHeight={1.15}
                    fontWeight={800}
                    fontFamily={theme.fontDisplay}
                    color={theme.textHeading}
                    emphasis={ins.emphasis}
                    cues={cues}
                    theme={theme}
                  />
                </EmphasisWrapper>
              </RevealSlot>
            ))}
          </div>
        )}
      </div>
    </SceneContainer>
  );
};

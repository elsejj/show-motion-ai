import React from "react";
import { interpolate } from "remotion";
import {
  computeChartScale,
  formatNumber,
  formatValueWithUnit,
  resolveReferenceLineColor,
  resolveSeriesColor,
  type CartesianRendererProps,
} from "./shared";

export const DivergingBarChartSvg: React.FC<CartesianRendererProps> = ({
  content,
  theme,
  isPortrait,
  hasInsights,
  seriesProgress,
  items,
}) => {
  const vw = isPortrait ? 680 : hasInsights ? 760 : 1020;
  const vh = isPortrait ? (hasInsights ? 680 : 780) : 470;

  const padL = isPortrait ? 132 : 168;
  const padR = 64;
  const padT = 30;
  const padB = 46;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const allValues = [
    ...content.data.flatMap((d) => d.values),
    ...(content.referenceLine ? [content.referenceLine.value] : []),
  ];
  const maxAbs = Math.max(
    1e-6,
    ...allValues.map((v) => (Number.isFinite(v) ? Math.abs(v) : 0)),
  );
  // Symmetric range around zero for crisp mirror layout
  const scale = computeChartScale([-maxAbs, maxAbs], "linear", 5, true);
  const valToX = (v: number) => padL + scale.valToRatio(v) * plotW;
  const zeroX = valToX(0);
  const valueFmt = content.valueFormat ?? "auto";

  const nData = content.data.length;
  const nSeries = content.series.length;
  const rowH = plotH / Math.max(1, nData);
  const innerGap = nSeries > 1 ? 3 : 0;
  const maxRowBarSpan = Math.min(rowH * 0.72, nSeries === 1 ? 38 : 42);
  const barH = Math.max(
    6,
    (maxRowBarSpan - (nSeries - 1) * innerGap) / nSeries,
  );
  const actualGroupH = barH * nSeries + (nSeries - 1) * innerGap;

  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block" }}
    >
      {/* Vertical Grid Lines & X-Axis Labels */}
      {scale.ticks.map((tick) => {
        const x = valToX(tick);
        const isZero = Math.abs(tick) < 1e-6;
        return (
          <g key={`x-${tick}`}>
            <line
              x1={x}
              y1={padT}
              x2={x}
              y2={padT + plotH}
              stroke={isZero ? theme.borderStrong : theme.borderSubtle}
              strokeWidth={isZero ? 2 : 1}
              strokeDasharray={isZero ? undefined : "4 5"}
            />
            <text
              x={x}
              y={padT + plotH + 24}
              textAnchor="middle"
              fill={isZero ? theme.textPrimary : theme.textMuted}
              fontFamily={theme.fontMono}
              fontSize={13}
              fontWeight={isZero ? 700 : 400}
            >
              {formatNumber(tick, valueFmt === "auto", valueFmt)}
            </text>
          </g>
        );
      })}

      {/* Horizontal Mirror Bars */}
      {items.map(({ item, index, showProgress, markProgress, isEmphasized }) => {
        const cy = padT + rowH * (index + 0.5);
        const groupTop = cy - actualGroupH / 2;

        return (
          <g key={item.id}>
            {(item.highlighted || markProgress > 0) && (
              <rect
                x={8}
                y={cy - rowH * 0.44}
                width={vw - 16}
                height={rowH * 0.88}
                rx={8}
                fill={theme.highlightFill}
                opacity={
                  item.highlighted
                    ? 0.32 + 0.42 * markProgress
                    : 0.72 * markProgress
                }
              />
            )}

            {/* Category Label */}
            <text
              x={padL - 14}
              y={cy + 5}
              textAnchor="end"
              fill={isEmphasized ? theme.textHeading : theme.textPrimary}
              fontFamily={theme.fontBody}
              fontSize={nData > 10 ? 12.5 : 14.5}
              fontWeight={isEmphasized ? 700 : 500}
            >
              {item.label}
            </text>

            {/* Series Bars */}
            {content.series.map((s, sIdx) => {
              const rawVal = item.values[sIdx] ?? 0;
              const prog = Math.min(seriesProgress[sIdx] ?? 1, showProgress);
              const targetX = valToX(rawVal);
              const fullW = Math.abs(targetX - zeroX);
              const curW = fullW * prog;
              const bx = rawVal >= 0 ? zeroX : zeroX - curW;
              const by = groupTop + sIdx * (barH + innerGap);

              const useSignColor =
                content.colorBySign !== false && nSeries === 1
                  ? true
                  : Boolean(content.colorBySign);
              const color = useSignColor
                ? rawVal >= 0
                  ? theme.accentPositive
                  : theme.accentNegative
                : resolveSeriesColor(s, sIdx, theme);

              const labelRaw =
                nSeries === 1
                  ? `${rawVal > 0 ? "+" : ""}${formatValueWithUnit(rawVal, content, false)}`
                  : `${rawVal > 0 ? "+" : ""}${formatNumber(rawVal, true, valueFmt)}`;
              const labelX = rawVal >= 0 ? bx + curW + 8 : bx - 8;
              const clampedLabelX =
                rawVal >= 0
                  ? Math.min(vw - 8, labelX)
                  : Math.max(padL + 6, labelX);

              return (
                <g key={`${item.id}-${s.id}`}>
                  <rect
                    x={bx}
                    y={by}
                    width={Math.max(0, curW)}
                    height={barH}
                    rx={Math.min(5, barH / 3)}
                    fill={color}
                    fillOpacity={isEmphasized ? 1 : 0.9}
                    stroke={markProgress > 0.1 ? theme.textHeading : "none"}
                    strokeWidth={markProgress > 0.1 ? 1.8 * markProgress : 0}
                  />
                  {prog > 0.25 && (
                    <text
                      x={clampedLabelX}
                      y={by + barH / 2 + 4.5}
                      textAnchor={rawVal >= 0 ? "start" : "end"}
                      fill={isEmphasized ? theme.textHeading : theme.textSecondary}
                      fontFamily={theme.fontMono}
                      fontSize={nSeries > 1 || nData > 10 ? 10.5 : 12.5}
                      fontWeight={isEmphasized ? 700 : 600}
                      opacity={interpolate(prog, [0.25, 0.85], [0, 1], {
                        extrapolateLeft: "clamp",
                        extrapolateRight: "clamp",
                      })}
                    >
                      {labelRaw}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}

      {/* Optional vertical Reference Line */}
      {content.referenceLine &&
        (() => {
          const ref = content.referenceLine;
          const refX = valToX(ref.value);
          const refColor = resolveReferenceLineColor(ref.tone, theme);
          const labelText = ref.label
            ? `${ref.label} (${formatValueWithUnit(ref.value, content, false)})`
            : formatValueWithUnit(ref.value, content, false);
          const pillW = Math.min(200, labelText.length * 9 + 18);
          const pillCx = Math.max(
            padL + pillW / 2,
            Math.min(vw - padR - pillW / 2, refX),
          );
          return (
            <g>
              <line
                x1={refX}
                y1={padT}
                x2={refX}
                y2={padT + plotH}
                stroke={refColor}
                strokeWidth={2}
                strokeDasharray="6 4"
              />
              <rect
                x={pillCx - pillW / 2}
                y={Math.max(4, padT - 24)}
                width={pillW}
                height={20}
                rx={10}
                fill={theme.bgElevated}
                stroke={refColor}
                strokeWidth={1.2}
              />
              <text
                x={pillCx}
                y={Math.max(18, padT - 10)}
                textAnchor="middle"
                fill={refColor}
                fontFamily={theme.fontMono}
                fontSize={11}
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
